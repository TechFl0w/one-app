import "server-only";
import { staffHiddenFields, tableStaffAccess } from "@/engine/staffAccess";
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Blueprint } from "@/schema/blueprint";
import type { RecordRow } from "@/schema/records";
import { createAdminClient } from "@/lib/supabase/admin";
import { tenantDb } from "@/lib/supabase/tenant";
import { getCurrentBlueprint } from "./blueprints";
import { supabaseOwnerBackend } from "./ownerBackend";
import { createRecord, getRecord, updateRecord } from "./records";
import { createCheckout, getAccount } from "./payments";
import { ensureDocumentLink, documentUrl } from "./documents";
import { ensureEmailSettings, sendEmail } from "./email";
import { publicAllowed } from "./rateLimit";
import { signPhotos } from "./site";
import { loadPortal, portalPaymentRecord, portalPlan, requestRecord, type PortalPlan, type PortalView } from "@/engine/portal";
import { loadDocument, documentById } from "@/engine/documents";
import { withComputed } from "@/engine/computed";
import { supabaseStore } from "./store";
import { isoDate, localToday } from "@/engine/dates";
import { recordLabel } from "@/engine/blockData";

/**
 * The customer portal on the server: the private link (/c/<token>, one per customer record),
 * what the customer sees there and the four things they can do — approve or decline proposed
 * work, pay what they owe on a job, open a quote or invoice, and ask for service. Everything is
 * found by the link's token and locked to that business and that customer from then on.
 */

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
export const portalUrl = (token: string, base?: string) => `${(base ?? appUrl()).replace(/\/$/, "")}/c/${token}`;
const todayIn = (bp: Blueprint) => isoDate(localToday(new Date(), bp.business.timezone));
const TOKEN = /^[A-Za-z0-9_-]{24,64}$/;

/** The customer's link (made once, then reused). Server only: the caller checked access. */
export async function ensurePortalLink(admin: SupabaseClient, businessId: string, tableId: string, recordId: string): Promise<string> {
  const found = await admin.from("portal_links").select("token").eq("business_id", businessId).eq("table_id", tableId).eq("record_id", recordId).maybeSingle();
  if (found.data?.token) return found.data.token as string;
  const token = randomBytes(24).toString("base64url");
  const ins = await admin.from("portal_links").upsert({ token, business_id: businessId, table_id: tableId, record_id: recordId }, { onConflict: "business_id,table_id,record_id", ignoreDuplicates: true });
  if (ins.error) throw new Error(`Could not make the link: ${ins.error.message}`);
  const again = await admin.from("portal_links").select("token").eq("business_id", businessId).eq("table_id", tableId).eq("record_id", recordId).single();
  return again.data!.token as string;
}

/** A new link: the old one stops working (shared with the wrong person, or a customer who left). */
export async function replacePortalLink(admin: SupabaseClient, businessId: string, tableId: string, recordId: string): Promise<string> {
  await admin.from("portal_links").delete().eq("business_id", businessId).eq("table_id", tableId).eq("record_id", recordId);
  return ensurePortalLink(admin, businessId, tableId, recordId);
}

/** For the owner's record page: whether this record is a customer with a portal. */
export function portalFor(bp: Blueprint, tableId: string): PortalPlan | null {
  const plan = portalPlan(bp);
  return plan && plan.customers.table === tableId ? plan : null;
}

export interface PortalPage {
  view: PortalView;
  business: { name: string; currency: string; logo?: string; phone?: string; email?: string };
  units: { id: string; label: string }[];
  documents: { label: string; number?: string; state: string; total: number; url: string }[];
  canPay: boolean;
  plan: PortalPlan;
  theme: Blueprint["theme"];
  timezone: string;
}

interface Loaded {
  businessId: string;
  bp: Blueprint;
  plan: PortalPlan;
  customer: RecordRow;
  db: SupabaseClient;
}

async function load(token: string): Promise<Loaded | null> {
  if (!TOKEN.test(token)) return null;
  const admin = createAdminClient("public");
  const { data: link } = await admin.from("portal_links").select("business_id, table_id, record_id").eq("token", token).maybeSingle();
  if (!link) return null;
  const db = tenantDb(link.business_id, "public"); // found by the link's token; locked to it from here
  const bp = await getCurrentBlueprint(db, link.business_id);
  const plan = portalPlan(bp);
  if (!plan || plan.customers.table !== link.table_id) return null;
  const customer = await getRecord(db, link.business_id, link.table_id, link.record_id, bp).catch(() => null);
  if (!customer) return null;
  return { businessId: link.business_id, bp, plan, customer, db };
}

const listByFor = (db: SupabaseClient, businessId: string) => async (table: string, via: string, ids: string[]) => {
  const backend = supabaseOwnerBackend(db, businessId);
  const out: RecordRow[] = [];
  for (const id of ids.slice(0, 50)) {
    const r = await backend.query({ table, filters: [{ field: via, op: "eq", value: id }], sort: [{ field: "_created_at", dir: "desc" }], limit: 200 });
    out.push(...r.records);
  }
  return out;
};

/** Everything the portal page shows. Marks the link as viewed. */
export async function portalPage(token: string): Promise<PortalPage | null> {
  const l = await load(token);
  if (!l) return null;
  const { bp, plan, customer, db, businessId } = l;
  await db.from("portal_links").update({ last_viewed_at: new Date().toISOString() }).eq("token", token);
  const view = await loadPortal(bp, plan, customer, listByFor(db, businessId));
  const account = plan.pay ? await getAccount(db, businessId).catch(() => null) : null;

  // Quotes and invoices addressed to them (shops set up with documents).
  const documents: PortalPage["documents"] = [];
  if (plan.documents.length) {
    const store = withComputed(supabaseStore(db, businessId), bp);
    for (const docId of plan.documents) {
      const def = documentById(bp, docId);
      if (!def) continue;
      const rows = await listByFor(db, businessId)(def.table, def.customer, [customer.id]);
      for (const rec of rows.slice(0, 50)) {
        const v = await loadDocument(bp, def, rec, store, todayIn(bp));
        if (v.state === "draft") continue; // not sent yet: still the shop's
        const tok = await ensureDocumentLink(db, businessId, def.id, rec.id);
        documents.push({ label: v.label, ...(v.number ? { number: v.number } : {}), state: v.state, total: v.total, url: documentUrl(tok) });
      }
    }
  }
  const logoPath = bp.business.logo?.path;
  const logo = logoPath ? (await signPhotos(businessId, [logoPath]).catch(() => ({}) as Record<string, string>))[logoPath] : undefined;
  return {
    view,
    business: {
      name: bp.business.name,
      currency: bp.business.currency ?? process.env.DEFAULT_CURRENCY ?? "CAD",
      ...(logo ? { logo } : {}),
      ...(bp.business.phone ? { phone: bp.business.phone } : {}),
      ...(bp.business.email ? { email: bp.business.email } : {}),
    },
    units: (view.units?.items ?? []).map((u) => ({ id: u.id, label: u.title })),
    documents,
    canPay: !!plan.pay && !!account?.chargesEnabled,
    plan,
    theme: bp.theme,
    timezone: bp.business.timezone,
  };
}

async function notifyOwner(db: SupabaseClient, businessId: string, key: string, message: string, tableId: string, recordId: string) {
  await db.from("notifications").upsert({ business_id: businessId, key, message, link: { tableId, recordId } }, { onConflict: "business_id,key", ignoreDuplicates: true });
}

/** One of their jobs, or an error that reads well to the customer. */
async function theirWork(l: Loaded, workId: string): Promise<RecordRow> {
  const w = l.plan.work;
  if (!w) throw new Error("This shop doesn’t take that here.");
  const job = await getRecord(l.db, l.businessId, w.table, workId, l.bp).catch(() => null);
  if (!job) throw new Error("That job couldn’t be found.");
  const direct = w.viaCustomer && job.data[w.viaCustomer] === l.customer.id;
  let viaUnit = false;
  if (!direct && w.viaUnit && l.plan.units && typeof job.data[w.viaUnit] === "string") {
    const unit = await getRecord(l.db, l.businessId, l.plan.units.table, job.data[w.viaUnit] as string, l.bp).catch(() => null);
    viaUnit = !!unit && unit.data[l.plan.units.via] === l.customer.id;
  }
  if (!direct && !viaUnit) throw new Error("That job couldn’t be found.");
  return job;
}

/** The customer approves or declines proposed lines on one of their jobs. */
export async function decideLines(token: string, workId: string, decisions: Record<string, "approved" | "declined">): Promise<void> {
  const l = await load(token);
  if (!l) throw new Error("This link no longer works.");
  if (!(await publicAllowed(l.businessId, "portal-decide", { limit: 30, windowSeconds: 600 }))) throw new Error("Too many tries — please wait a few minutes.");
  const p = l.plan.lines;
  if (!p) throw new Error("There’s nothing to approve here.");
  const job = await theirWork(l, workId);
  const backend = supabaseOwnerBackend(l.db, l.businessId);
  const lines = (await backend.query({ table: p.table, filters: [{ field: p.via, op: "eq", value: job.id }], limit: 200 })).records;
  let approved = 0;
  let declined = 0;
  for (const [lineId, choice] of Object.entries(decisions).slice(0, 100)) {
    const line = lines.find((x) => x.id === lineId);
    // Only lines still waiting for an answer; what they or the shop already settled stays.
    if (!line || line.data[p.approval] === p.approved || line.data[p.approval] === p.declined) continue;
    await updateRecord(l.db, l.businessId, p.table, line.id, { [p.approval]: choice === "approved" ? p.approved : p.declined }, { confirmed: true });
    if (choice === "approved") approved++;
    else declined++;
  }
  if (!approved && !declined) return;
  const wt = l.bp.tables.find((t) => t.id === l.plan.work!.table)!;
  const who = recordLabel(l.bp.tables.find((t) => t.id === l.plan.customers.table)!, l.customer);
  const parts = [approved ? `approved ${approved}` : "", declined ? `declined ${declined}` : ""].filter(Boolean).join(" and ");
  await notifyOwner(l.db, l.businessId, `portal-decide:${job.id}:${Date.now()}`, `${who} ${parts} line${approved + declined === 1 ? "" : "s"} on ${recordLabel(wt, job)} in their customer portal.`, wt.id, job.id);
}

/** A Stripe payment page for what's owed on one of their jobs. */
export async function payWork(token: string, workId: string): Promise<string> {
  const l = await load(token);
  if (!l) throw new Error("This link no longer works.");
  if (!(await publicAllowed(l.businessId, "portal-pay", { limit: 10, windowSeconds: 600 }))) throw new Error("Too many tries — please wait a few minutes.");
  const w = l.plan.work;
  if (!w?.balance || !l.plan.pay) throw new Error("This shop doesn’t take payments here yet.");
  const job = await theirWork(l, workId);
  const owed = Number(job.data[w.balance]);
  if (!Number.isFinite(owed) || owed <= 0) throw new Error("Nothing is owed on this job — thank you!");
  const wt = l.bp.tables.find((t) => t.id === w.table)!;
  const email = l.plan.customers.email ? l.customer.data[l.plan.customers.email] : undefined;
  const { url } = await createCheckout(l.db, {
    kind: "payment",
    amount: Math.round(owed * 100) / 100,
    currency: l.bp.business.currency ?? process.env.DEFAULT_CURRENCY ?? "CAD",
    description: recordLabel(wt, job).slice(0, 200),
    businessId: l.businessId,
    tableId: w.table,
    recordId: job.id,
    successUrl: `${portalUrl(token)}?paid=1`,
    cancelUrl: portalUrl(token),
    ...(typeof email === "string" && email ? { customerEmail: email } : {}),
  });
  return url;
}

/** A paid portal payment shows up as a payment record on the job, so its balance updates. */
export async function recordPortalPayment(admin: SupabaseClient, bp: Blueprint, p: { business_id: string; table_id: string | null; record_id: string | null; amount: number | string }): Promise<boolean> {
  const plan = portalPlan(bp);
  if (!plan?.work || !plan.pay || p.table_id !== plan.work.table || !p.record_id) return false;
  await createRecord(admin, p.business_id, plan.pay.table, portalPaymentRecord(plan, p.record_id, Number(p.amount), todayIn(bp)));
  return true;
}

/** The customer asks for service: it becomes a job for the shop, and the owner hears about it. */
export async function requestService(token: string, input: { unit?: string; text: string }): Promise<void> {
  const l = await load(token);
  if (!l) throw new Error("This link no longer works.");
  if (!(await publicAllowed(l.businessId, "portal-request", { limit: 5, windowSeconds: 600 }, { limit: 100, windowSeconds: 3600 }))) throw new Error("Too many requests — please wait a few minutes or call the shop.");
  const text = String(input.text ?? "").trim().slice(0, 2000);
  if (text.length < 3) throw new Error("Tell the shop what you need.");
  const w = l.plan.work;
  if (!w?.viaCustomer) throw new Error("This shop doesn’t take requests here yet.");
  let unit: string | undefined;
  if (input.unit && l.plan.units) {
    const u = await getRecord(l.db, l.businessId, l.plan.units.table, input.unit, l.bp).catch(() => null);
    if (!u || u.data[l.plan.units.via] !== l.customer.id) throw new Error("Pick one of your own units.");
    unit = u.id;
  }
  const job = await createRecord(l.db, l.businessId, w.table, requestRecord(l.plan, l.customer.id, { ...(unit ? { unit } : {}), text }));
  const who = recordLabel(l.bp.tables.find((t) => t.id === l.plan.customers.table)!, l.customer);
  await notifyOwner(l.db, l.businessId, `portal-request:${job.id}`, `${who} asked for service in their customer portal: “${text.slice(0, 120)}${text.length > 120 ? "…" : ""}”`, w.table, job.id);
}

/** Said to staff where the portal would show them details kept from them. */
export const PORTAL_KEPT_FROM_STAFF = "The customer portal shows billing and other details kept from staff, so only an owner or admin can open or copy its link. You can still email it to the customer.";

/**
 * The portal shows a customer everything about their account (billing included), so a staff
 * member gets no link to it when the owner keeps anything from staff. They can still email it.
 */
async function portalKeptFromCaller(supabase: SupabaseClient, businessId: string): Promise<boolean> {
  const { data: role } = await supabase.rpc("my_role", { bid: businessId });
  if (role !== "staff") return false;
  const full = await getCurrentBlueprint(tenantDb(businessId), businessId);
  const hidden = staffHiddenFields(full);
  return full.tables.some((t) => tableStaffAccess(t) === "hidden" || tableStaffAccess(t) === "own" || (hidden.get(t.id)?.size ?? 0) > 0);
}

/** Emails the customer their link (the owner pressed Send). Returns the link either way. */
export async function sendPortalLink(supabase: SupabaseClient, businessId: string, tableId: string, recordId: string, opts: { base?: string; fresh?: boolean; emailOff?: boolean } = {}): Promise<{ link: string; emailed: boolean; reason?: string }> {
  const bp = await getCurrentBlueprint(supabase, businessId);
  const plan = portalFor(bp, tableId);
  if (!plan) throw new Error("This list has no customer portal.");
  const rec = await getRecord(supabase, businessId, tableId, recordId, bp); // the caller can see it (RLS)
  const admin = tenantDb(businessId);
  const token = opts.fresh ? await replacePortalLink(admin, businessId, tableId, recordId) : await ensurePortalLink(admin, businessId, tableId, recordId);
  const kept = await portalKeptFromCaller(supabase, businessId);
  if (kept && opts.emailOff) throw new Error(PORTAL_KEPT_FROM_STAFF);
  const link = kept ? "" : portalUrl(token, opts.base);
  if (opts.emailOff) return { link, emailed: false };
  const email = plan.customers.email ? rec.data[plan.customers.email] : undefined;
  if (typeof email !== "string" || !email) return { link, emailed: false, reason: kept ? "This customer has no email address. Ask an owner or admin to share the portal link." : "This customer has no email address — copy the link and send it another way." };
  const name = recordLabel(bp.tables.find((t) => t.id === tableId)!, rec);
  const settings = await ensureEmailSettings(admin, businessId, bp.business.name);
  const r = await sendEmail(admin, settings, {
    to: email,
    subject: `Your ${bp.business.name} customer portal`,
    text: `Hi ${name},\n\nHere is your private link to ${bp.business.name}. You can see your units and jobs, approve work, pay online and ask for service:\n\n${portalUrl(token, opts.base)}\n\nKeep this link to yourself: anyone with it can see your account.\n\n${bp.business.name}`,
    key: `portal:${recordId}:${new Date().toISOString().slice(0, 16)}`,
  });
  return r.sent ? { link, emailed: true } : { link, emailed: false, reason: r.reason };
}

/** The link for the owner's Copy button (made on first use). */
export async function portalLinkFor(supabase: SupabaseClient, businessId: string, tableId: string, recordId: string, base?: string): Promise<string> {
  const bp = await getCurrentBlueprint(supabase, businessId);
  if (!portalFor(bp, tableId)) throw new Error("This list has no customer portal.");
  await getRecord(supabase, businessId, tableId, recordId, bp); // the caller can see it (RLS)
  if (await portalKeptFromCaller(supabase, businessId)) throw new Error(PORTAL_KEPT_FROM_STAFF);
  return portalUrl(await ensurePortalLink(tenantDb(businessId), businessId, tableId, recordId), base);
}
