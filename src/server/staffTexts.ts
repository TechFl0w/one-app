import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { tenantDb } from "@/lib/supabase/tenant";
import { createAdminClient } from "@/lib/supabase/admin";
import { log } from "@/lib/log";
import { company } from "@/legal/company";
import { toE164, type InboundWhatsApp } from "@/whatsapp/core";
import {
  batchOfKey,
  confirmText,
  helpText,
  isConfirmReply,
  reminderConfirmedText,
  reminderConsentLabel,
  reminderText,
  inviteText,
  parseStaffMessage,
  staffKey,
  staffKeyword,
  staffRecipients,
  staffText,
  staffTextIdeas,
  type StaffPhoneInput,
  type StaffPhoneStatus,
} from "@/engine/staffTexts";
import { requireRole } from "./access";
import { assertSuperAdmin } from "./superAdmin";
import { assertWritable } from "./billing";
import { allow, LIMITS } from "./rateLimit";
import { isTestBusiness } from "./testMode";
import { businessTwilio, twilioClient, whatsappConfigured } from "./whatsapp";

/**
 * Staff texts (server side). A shop's owner or admin keeps the mobile numbers of the people who work
 * there and texts them from Settings › Team. Texts go from the shop's own number when it has one,
 * otherwise from Tailor Waves' number (TWILIO_STAFF_FROM, in the platform's Twilio account) with the
 * shop's name in front, so every shop has staff texts without buying or registering a number.
 * Replies from a staff phone never reach the customer assistant (handleStaffInbound runs first).
 * Test shops keep texts in the log ("captured") and never send.
 */

const MANAGERS = ["owner", "admin"] as const;

/** Tailor Waves' own number for staff texts, if this server has one. */
export const platformStaffNumber = () => (whatsappConfigured() ? toE164(process.env.TWILIO_STAFF_FROM ?? "") : null);

export interface StaffPhone {
  id: string;
  name: string;
  phone: string;
  status: StaffPhoneStatus;
  invitedAt: string | null;
  userId: string | null;
}

export interface StaffSend {
  batch: string;
  body: string;
  at: string;
  sent: number;
  failed: number;
  captured: number;
}

export interface StaffTexts {
  phones: StaffPhone[];
  recent: StaffSend[];
  /** Where texts go out from: the shop's number, Tailor Waves' number, or nowhere yet. */
  sender: { kind: "shop" | "platform"; phone: string } | { kind: "none" };
  /** The shop's own number (local number add-on), registered for texts or still waiting. */
  ownNumber: { phone: string; registered: boolean } | null;
  /** Ideas for the "Text staff" box, for this kind of business. */
  ideas: string[];
  test: boolean;
}

type Row = { id: string; name: string; phone_e164: string; status: StaffPhoneStatus; invited_at: string | null; user_id: string | null };
const toPhone = (r: Row): StaffPhone => ({ id: r.id, name: r.name, phone: r.phone_e164, status: r.status, invitedAt: r.invited_at, userId: r.user_id });

/** The shop's own number (local number add-on) and whether carriers have registered it for texts. */
async function ownNumber(admin: SupabaseClient, businessId: string): Promise<{ phone: string; registered: boolean } | null> {
  if (!whatsappConfigured()) return null;
  const { data } = await admin.from("whatsapp_lines").select("phone_e164, texts_registered_at").eq("business_id", businessId).maybeSingle();
  return data?.phone_e164 ? { phone: data.phone_e164 as string, registered: !!data.texts_registered_at } : null;
}

/** The shop's own number once it's registered; until then (or without one) Tailor Waves' number. */
async function senderInfo(admin: SupabaseClient, businessId: string): Promise<StaffTexts["sender"]> {
  const own = await ownNumber(admin, businessId);
  if (own?.registered) return { kind: "shop", phone: own.phone };
  const platform = platformStaffNumber();
  return platform ? { kind: "platform", phone: platform } : { kind: "none" };
}

async function shopName(admin: SupabaseClient, businessId: string) {
  const { data } = await admin.from("businesses").select("name").eq("id", businessId).maybeSingle();
  return (data?.name as string | undefined) ?? "Your workplace";
}

/** Settings › Team › Staff texts, for the owner or an admin. */
export async function loadStaffTexts(businessId: string, moduleId?: string): Promise<StaffTexts> {
  await requireRole(businessId, MANAGERS);
  const admin = tenantDb(businessId);
  const [{ data: rows, error }, { data: sends }, sender, own, test] = await Promise.all([
    admin.from("staff_phones").select("id, name, phone_e164, status, invited_at, user_id").eq("business_id", businessId).order("name"),
    admin.from("outbound_messages").select("key, body_text, status, created_at").eq("business_id", businessId).like("key", "staff:%").order("created_at", { ascending: false }).limit(200),
    senderInfo(admin, businessId),
    ownNumber(admin, businessId),
    isTestBusiness(admin, businessId),
  ]);
  if (error) throw new Error(error.message);
  const byBatch = new Map<string, StaffSend>();
  for (const s of (sends ?? []) as { key: string; body_text: string; status: string; created_at: string }[]) {
    const batch = batchOfKey(s.key);
    if (!batch || batch === "invite") continue;
    const b = byBatch.get(batch) ?? { batch, body: s.body_text, at: s.created_at, sent: 0, failed: 0, captured: 0 };
    if (s.status === "sent") b.sent++;
    else if (s.status === "captured") b.captured++;
    else if (s.status === "failed") b.failed++;
    byBatch.set(batch, b);
  }
  return { phones: ((rows ?? []) as Row[]).map(toPhone), recent: [...byBatch.values()].slice(0, 10), sender, ownNumber: own, ideas: staffTextIdeas(moduleId), test };
}

/**
 * Sends one text to one phone and logs it once per key (a retry with the same key doesn't send
 * again). Test shops: logged as "captured", nothing sent. Returns the log status.
 */
async function deliver(admin: SupabaseClient, businessId: string, to: string, body: string, key: string): Promise<"sent" | "captured" | "failed" | "skipped"> {
  const test = await isTestBusiness(admin, businessId);
  const ins = await admin
    .from("outbound_messages")
    .upsert({ business_id: businessId, key, channel: "sms", to_address: to, body_text: body.slice(0, 2000), status: test ? "captured" : "queued" }, { onConflict: "business_id,key", ignoreDuplicates: true })
    .select("id");
  if (ins.error) throw new Error(ins.error.message);
  if (!ins.data?.length) return "skipped";
  if (test) return "captured";
  const mark = (patch: Record<string, unknown>) => admin.from("outbound_messages").update(patch).eq("business_id", businessId).eq("key", key);
  try {
    if (!(await allow(admin, businessId, "messages:day", LIMITS.messagesPerDay))) throw new Error(`This shop has sent its ${LIMITS.messagesPerDay.limit} texts for today.`);
    const sender = await senderInfo(admin, businessId);
    const msg =
      sender.kind === "shop"
        ? await (await businessTwilio(admin, businessId)).messages.create({ from: sender.phone, to, body })
        : sender.kind === "platform"
          ? await twilioClient().messages.create({ from: sender.phone, to, body })
          : null;
    if (!msg) throw new Error("Texts aren’t set up on this server yet");
    await mark({ status: "sent", provider_id: msg.sid, sent_at: new Date().toISOString(), error: null });
    return "sent";
  } catch (e) {
    const error = e instanceof Error ? e.message.slice(0, 300) : "Could not send";
    log.error("staff_text.send_failed", { businessId }, e);
    await mark({ status: "failed", error });
    return "failed";
  }
}

async function ready(admin: SupabaseClient, businessId: string) {
  await assertWritable(businessId);
  if (!(await isTestBusiness(admin, businessId)) && (await senderInfo(admin, businessId)).kind === "none") {
    throw new Error("Texts aren’t set up on this server yet, so nothing was sent.");
  }
}

export interface AddStaffPhonesResult {
  added: number;
  already: number;
  invited: number;
  failed: number;
}

/**
 * Adds people to Staff texts (many at once) and texts each new one the invite. A number that's
 * already there keeps its status; a person who stopped texts is never invited again from here.
 */
export async function addStaffPhones(businessId: string, people: StaffPhoneInput[]): Promise<AddStaffPhonesResult> {
  const { userId } = await requireRole(businessId, MANAGERS, "Only the owner or an admin can add staff phones.");
  const admin = tenantDb(businessId);
  await ready(admin, businessId);
  const list = people.slice(0, 100);
  const { data: existing } = await admin.from("staff_phones").select("phone_e164").eq("business_id", businessId).in("phone_e164", list.map((p) => p.phone));
  const have = new Set(((existing ?? []) as { phone_e164: string }[]).map((r) => r.phone_e164));
  const fresh = list.filter((p) => !have.has(p.phone));
  let invited = 0;
  let failed = 0;
  if (fresh.length) {
    const now = new Date().toISOString();
    const { data: rows, error } = await admin
      .from("staff_phones")
      .upsert(fresh.map((p) => ({ business_id: businessId, name: p.name, phone_e164: p.phone, status: "invited", invited_at: now, created_by: userId })), { onConflict: "business_id,phone_e164", ignoreDuplicates: true })
      .select("id, phone_e164");
    if (error) throw new Error(`Couldn’t save the phones: ${error.message}`);
    const shop = await shopName(admin, businessId);
    for (const r of (rows ?? []) as { id: string; phone_e164: string }[]) {
      const s = await deliver(admin, businessId, r.phone_e164, inviteText(shop), staffKey("invite", `${r.id}:${Date.now()}`));
      if (s === "failed") failed++;
      else invited++;
    }
  }
  return { added: fresh.length, already: list.length - fresh.length, invited, failed };
}

/** Texts the invite again to someone who hasn't replied YES yet. */
export async function resendStaffInvite(businessId: string, phoneId: string): Promise<void> {
  await requireRole(businessId, MANAGERS);
  const admin = tenantDb(businessId);
  await ready(admin, businessId);
  const { data } = await admin.from("staff_phones").select("id, phone_e164, status").eq("business_id", businessId).eq("id", phoneId).maybeSingle();
  if (!data) throw new Error("That phone isn’t on the list anymore.");
  if (data.status !== "invited") throw new Error(data.status === "active" ? "They already get texts." : "They texted STOP, so only they can turn texts back on (by texting START).");
  const s = await deliver(admin, businessId, data.phone_e164 as string, inviteText(await shopName(admin, businessId)), staffKey("invite", `${data.id}:${Date.now()}`));
  if (s === "failed") throw new Error("The invite text didn’t go out. Check the number and try again.");
  await admin.from("staff_phones").update({ invited_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("business_id", businessId).eq("id", phoneId);
}

/** Takes a phone off Staff texts (they get no more texts from this shop). */
export async function removeStaffPhone(businessId: string, phoneId: string): Promise<void> {
  await requireRole(businessId, MANAGERS);
  const { error } = await tenantDb(businessId).from("staff_phones").delete().eq("business_id", businessId).eq("id", phoneId);
  if (error) throw new Error(error.message);
}

export interface StaffSendResult {
  sent: number;
  failed: number;
  captured: number;
  waiting: number;
  stopped: number;
}

/** "Text staff": one message to everyone picked who has agreed (YES). */
export async function sendStaffText(businessId: string, input: { to: "all" | string[]; body: string }): Promise<StaffSendResult> {
  await requireRole(businessId, MANAGERS, "Only the owner or an admin can text staff.");
  const parsed = parseStaffMessage(input.body);
  if (!parsed.ok) throw new Error(parsed.error);
  const admin = tenantDb(businessId);
  await ready(admin, businessId);
  const { data } = await admin.from("staff_phones").select("id, name, phone_e164, status, invited_at, user_id").eq("business_id", businessId);
  const { send, waiting, stopped } = staffRecipients(((data ?? []) as Row[]).map(toPhone), input.to);
  if (!send.length) throw new Error(waiting ? "Nobody you picked has replied YES yet, so nothing was sent." : "Pick at least one person who gets texts.");
  const text = staffText(await shopName(admin, businessId), parsed.body);
  const batch = randomUUID().slice(0, 12);
  const out: StaffSendResult = { sent: 0, failed: 0, captured: 0, waiting, stopped };
  for (const p of send) {
    const s = await deliver(admin, businessId, p.phone, text, staffKey(batch, p.id));
    if (s === "sent") out.sent++;
    else if (s === "captured") out.captured++;
    else if (s === "failed") out.failed++;
  }
  await admin.from("audit_log").insert({ business_id: businessId, source: "ui", action: "staff.text_sent", summary: `Texted ${send.length} staff`, details: { batch, recipients: send.length } }).then(
    () => undefined,
    () => undefined,
  );
  return out;
}

// ---------- replies ----------

type Hit = { id: string; business_id: string; name: string; status: StaffPhoneStatus; invited_at: string | null };

/**
 * A text from someone on a shop's Staff texts list: YES/STOP/START change their status, anything
 * else is passed to the shop as a notification. Returns false when the sender isn't staff (then
 * it's a customer and the normal Inbox / assistant flow runs). Runs before any model sees the text.
 */
export async function handleStaffInbound(admin: SupabaseClient, msg: InboundWhatsApp): Promise<boolean> {
  if (msg.channel !== "sms") return false;
  const platform = platformStaffNumber();
  let hits: Hit[];
  if (platform && msg.to === platform) {
    // Tailor Waves' number: any shop that texts from it.
    const { data } = await admin.from("staff_phones").select("id, business_id, name, status, invited_at").eq("phone_e164", msg.from);
    hits = (data ?? []) as Hit[];
  } else {
    const { data: line } = await admin.from("whatsapp_lines").select("business_id").eq("phone_e164", msg.to).maybeSingle();
    if (!line) return false;
    const { data } = await admin.from("staff_phones").select("id, business_id, name, status, invited_at").eq("business_id", line.business_id).eq("phone_e164", msg.from);
    hits = (data ?? []) as Hit[];
  }
  if (!hits.length) return false;

  const now = new Date().toISOString();
  const set = (ids: string[], patch: Record<string, unknown>) => (ids.length ? admin.from("staff_phones").update({ ...patch, updated_at: now }).in("id", ids) : Promise.resolve());
  const keyword = staffKeyword(msg.body);

  if (keyword === "stop") {
    await set(hits.map((h) => h.id), { status: "opted_out", opted_out_at: now });
    return true; // Twilio / the carrier send the "you're unsubscribed" reply.
  }
  if (keyword === "start") {
    await set(hits.filter((h) => h.status === "opted_out").map((h) => h.id), { status: "active", opted_out_at: null, confirmed_at: now });
    return true;
  }
  if (keyword === "help") {
    const h = hits[0];
    await deliver(tenantDb(h.business_id), h.business_id, msg.from, helpText(company().supportEmail), staffKey("invite", `${h.id}:help:${msg.messageSid}`));
    return true;
  }
  if (keyword === "yes") {
    // The most recent invite is the one they're answering.
    const invite = hits.filter((h) => h.status === "invited").sort((a, b) => (b.invited_at ?? "").localeCompare(a.invited_at ?? ""))[0];
    if (invite) {
      await set([invite.id], { status: "active", confirmed_at: now });
      await deliver(tenantDb(invite.business_id), invite.business_id, msg.from, confirmText(await shopName(admin, invite.business_id)), staffKey("invite", `${invite.id}:yes:${msg.messageSid}`));
      return true;
    }
  }

  // A reply: to the shop that texted them last (or the only one).
  let businessId = hits[0].business_id;
  if (hits.length > 1) {
    const { data: last } = await admin
      .from("outbound_messages")
      .select("business_id")
      .eq("to_address", msg.from)
      .like("key", "staff:%")
      .in("business_id", hits.map((h) => h.business_id))
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (last?.business_id) businessId = last.business_id as string;
  }
  const who = hits.find((h) => h.business_id === businessId)?.name ?? msg.from;
  await tenantDb(businessId)
    .from("notifications")
    .upsert({ business_id: businessId, key: `staff-reply:${msg.messageSid}`, message: `Text from ${who} (staff): ${msg.body.slice(0, 300) || "[picture]"}`, link: { page: "team" } }, { onConflict: "business_id,key", ignoreDuplicates: true });
  return true;
}

// ---------- Control center: shops' own numbers ----------

export interface OwnNumberRow {
  businessId: string;
  shop: string;
  phone: string;
  registeredAt: string | null;
}

/** Shops with their own number, for super admins to mark registered once the carriers approve it. */
export async function listOwnNumbers(): Promise<OwnNumberRow[]> {
  await assertSuperAdmin();
  const admin = createAdminClient("automation");
  const { data } = await admin.from("whatsapp_lines").select("business_id, phone_e164, texts_registered_at").not("phone_e164", "is", null);
  const rows = (data ?? []) as { business_id: string; phone_e164: string; texts_registered_at: string | null }[];
  if (!rows.length) return [];
  const { data: shops } = await admin.from("businesses").select("id, name").in("id", rows.map((r) => r.business_id));
  const names = new Map(((shops ?? []) as { id: string; name: string }[]).map((b) => [b.id, b.name]));
  return rows
    .map((r) => ({ businessId: r.business_id, shop: names.get(r.business_id) ?? "Shop", phone: r.phone_e164, registeredAt: r.texts_registered_at }))
    .sort((a, b) => Number(!!a.registeredAt) - Number(!!b.registeredAt) || a.shop.localeCompare(b.shop));
}

/** A super admin marks a shop's own number registered (staff texts move to it) or not (back to Tailor Waves' number). */
export async function setOwnNumberRegistered(businessId: string, registered: boolean): Promise<void> {
  await assertSuperAdmin();
  const now = new Date().toISOString();
  const { error } = await tenantDb(businessId).from("whatsapp_lines").update({ texts_registered_at: registered ? now : null, updated_at: now }).eq("business_id", businessId);
  if (error) throw new Error(error.message);
}

// ---------- appointment reminders to customers ----------

/** The booking form's reminder box, when this business can text (else null: no box). */
export async function reminderConsentFor(businessId: string, shop: string): Promise<string | null> {
  const db = tenantDb(businessId, "public");
  const ok = (await isTestBusiness(db, businessId)) || (await senderInfo(db, businessId)).kind !== "none";
  return ok ? reminderConsentLabel(shop) : null;
}

/** A customer ticked the reminder box when booking (public booking page). */
export async function recordReminderConsent(businessId: string, rawPhone: string): Promise<void> {
  const phone = toE164(rawPhone);
  if (!phone) return;
  const now = new Date().toISOString();
  const { error } = await tenantDb(businessId, "public")
    .from("text_consents")
    .upsert({ business_id: businessId, phone_e164: phone, status: "active", source: "booking", consented_at: now, opted_out_at: null, updated_at: now }, { onConflict: "business_id,phone_e164" });
  if (error) log.error("text_consent.save_failed", { businessId }, error);
}

/**
 * The day-before reminder by text, when the customer agreed (booking box) and the business can text.
 * Returns why not, or null when it went (or was kept, for a test business).
 */
export async function sendReminderText(db: SupabaseClient, businessId: string, rawPhone: string, when: string | undefined, key: string): Promise<string | null> {
  const phone = toE164(rawPhone);
  if (!phone) return "No mobile number for this booking";
  const { data } = await db.from("text_consents").select("status").eq("business_id", businessId).eq("phone_e164", phone).maybeSingle();
  if (data?.status !== "active") return data ? "They replied STOP to reminder texts" : "They didn’t tick the reminder texts box";
  if (!(await isTestBusiness(db, businessId)) && (await senderInfo(db, businessId)).kind === "none") return "Texts aren’t set up on this server";
  const s = await deliver(db, businessId, phone, reminderText(await shopName(db, businessId), when ?? "soon"), `remind:${key}`);
  return s === "failed" ? "The reminder text didn’t go out" : null;
}

/**
 * Replies from customers who get reminder texts: C confirms, STOP/START/HELP as usual. On Tailor
 * Waves' number anything else goes to the business as a notification; on a shop's own number it
 * goes on to the normal Inbox flow (returns false).
 */
export async function handleReminderInbound(admin: SupabaseClient, msg: InboundWhatsApp): Promise<boolean> {
  if (msg.channel !== "sms") return false;
  const platform = platformStaffNumber();
  const onPlatform = !!platform && msg.to === platform;
  let rows: { business_id: string; status: string }[];
  if (onPlatform) {
    const { data } = await admin.from("text_consents").select("business_id, status").eq("phone_e164", msg.from);
    rows = data ?? [];
  } else {
    const { data: line } = await admin.from("whatsapp_lines").select("business_id").eq("phone_e164", msg.to).maybeSingle();
    if (!line) return false;
    const { data } = await admin.from("text_consents").select("business_id, status").eq("business_id", line.business_id).eq("phone_e164", msg.from);
    rows = data ?? [];
  }
  if (!rows.length) return false;
  const now = new Date().toISOString();
  const ids = rows.map((r) => r.business_id);
  const keyword = staffKeyword(msg.body);
  if (keyword === "stop" || keyword === "start") {
    await admin
      .from("text_consents")
      .update(keyword === "stop" ? { status: "opted_out", opted_out_at: now, updated_at: now } : { status: "active", opted_out_at: null, updated_at: now })
      .eq("phone_e164", msg.from)
      .in("business_id", ids);
    return true;
  }
  // The business that reminded them most recently.
  const { data: last } = await admin
    .from("outbound_messages")
    .select("business_id, created_at")
    .eq("to_address", msg.from)
    .like("key", "remind:%")
    .in("business_id", ids)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const businessId = (last?.business_id as string | undefined) ?? (onPlatform ? ids[0] : null);
  if (!businessId) return false;
  if (keyword === "help") {
    await deliver(tenantDb(businessId), businessId, msg.from, helpText(company().supportEmail), `remind:help:${msg.messageSid}`);
    return true;
  }
  const recent = !!last && Date.now() - Date.parse(last.created_at as string) < 3 * 86_400_000;
  if (recent && isConfirmReply(msg.body)) {
    const db = tenantDb(businessId);
    await deliver(db, businessId, msg.from, reminderConfirmedText(await shopName(db, businessId)), `remind:ok:${msg.messageSid}`);
    await db.from("notifications").upsert({ business_id: businessId, key: `remind-ok:${msg.messageSid}`, message: `${msg.from} confirmed their appointment by text.`, link: null }, { onConflict: "business_id,key", ignoreDuplicates: true });
    return true;
  }
  if (!onPlatform) return false; // their own number: the Inbox and assistant handle it as usual
  await tenantDb(businessId)
    .from("notifications")
    .upsert({ business_id: businessId, key: `remind-reply:${msg.messageSid}`, message: `Text from ${msg.from} (reply to a reminder): ${msg.body.slice(0, 300) || "[picture]"}`, link: null }, { onConflict: "business_id,key", ignoreDuplicates: true });
  return true;
}
