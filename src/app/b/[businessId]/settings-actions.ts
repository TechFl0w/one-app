"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { commitChangeSet, getCurrentBlueprint } from "@/server/blueprints";
import { aiModelInfo, isAiModel } from "@/agent/models";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getClaims } from "@/lib/auth";
import { creditCheckout } from "@/server/aiCredit";
import { tenantDb } from "@/lib/supabase/tenant";
import { requireRole } from "@/server/access";
import { finishDeletion, releaseOutside } from "@/server/deletion";
import { featuresToAdd } from "@/modules/features";

export type FormResult = { ok?: boolean; message?: string };
const fail = (e: unknown): FormResult => ({ ok: false, message: e instanceof Error ? e.message : "Couldn’t save." });

/** Business details: name, timezone, currency, review link (owners/admins; RLS checks). */
export async function saveBusiness(businessId: string, _prev: FormResult, form: FormData): Promise<FormResult> {
  try {
    const supabase = await createClient();
    const bp = await getCurrentBlueprint(supabase, businessId);
    const name = String(form.get("name") ?? "").trim().slice(0, 80);
    const timezone = String(form.get("timezone") ?? "");
    const currency = String(form.get("currency") ?? "").toUpperCase();
    const reviewUrl = String(form.get("reviewUrl") ?? "").trim();
    if (!name) return { ok: false, message: "Give the business a name." };
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone });
    } catch {
      return { ok: false, message: "Pick a timezone." };
    }
    if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, message: "Pick a currency." };
    if (reviewUrl && !/^https:\/\//.test(reviewUrl)) return { ok: false, message: "The review link should start with https://" };
    const business = { name, timezone, currency, ...(reviewUrl ? { reviewUrl } : {}) };
    await commitChangeSet(supabase, businessId, { baseVersion: bp.version, source: "ui", summary: "Update business details", ops: [{ op: "updateBusiness", business }] });
    if (name !== bp.business.name) await supabase.from("businesses").update({ name }).eq("id", businessId);
    revalidatePath(`/b/${businessId}`, "layout");
    return { ok: true, message: "Saved." };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Deletes the business and everything in it (owners only; RLS checks). The owner types the name
 * to confirm. Refused while something would keep charging afterwards: recurring charges still
 * running, or a WhatsApp/text number (stop those first).
 */
export async function deleteBusiness(businessId: string, _prev: FormResult, form: FormData): Promise<FormResult> {
  try {
    // Owners only, checked before the service role reads anything.
    const { supabase } = await requireRole(businessId, ["owner"], "Only the owner can delete the business.");
    const bp = await getCurrentBlueprint(supabase, businessId);
    if (String(form.get("confirm") ?? "").trim() !== bp.business.name.trim()) return { ok: false, message: `Type “${bp.business.name}” exactly to confirm.` };
    const admin = tenantDb(businessId, "public");
    const [subs, lines, twilio] = await Promise.all([
      admin.from("payments").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("kind", "subscription").is("parent_id", null).in("subscription_status", ["active", "past_due"]),
      admin.from("whatsapp_lines").select("business_id", { count: "exact", head: true }).eq("business_id", businessId),
      admin.from("twilio_subaccounts").select("business_id", { count: "exact", head: true }).eq("business_id", businessId),
    ]);
    if (subs.count) return { ok: false, message: "Stop its recurring charges first (Settings → Payments), so nobody keeps being charged." };
    if (lines.count || twilio.count) return { ok: false, message: "Remove its WhatsApp & texts number first (Settings → WhatsApp & texts), so it stops costing money." };
    // Our own plan is stopped first: a deleted business is never charged again.
    const { planCancelled } = await releaseOutside(businessId);
    const { data, error } = await supabase.from("businesses").delete().eq("id", businessId).select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) return { ok: false, message: "Only the owner can delete the business." };
    await finishDeletion(businessId, { planCancelled });
  } catch (e) {
    return fail(e);
  }
  redirect("/");
}

/** Buy more AI credit (owners and admins): off to Stripe Checkout, back to Settings when paid. */
export async function buyAiCredit(businessId: string, form: FormData): Promise<void> {
  const credit = Number(form.get("credit"));
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const { data: role } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", claims?.claims.sub ?? "").maybeSingle();
  if (!role || !["owner", "admin"].includes(role.role)) throw new Error("Only owners and admins can buy AI credit.");
  const h = await headers();
  const origin = (process.env.NEXT_PUBLIC_APP_URL ?? h.get("origin") ?? `https://${h.get("host")}`).replace(/\/$/, "");
  redirect(await creditCheckout(businessId, credit, origin));
}

/** Which assistant model this business uses: owners and admins (checked here, and RLS enforces it too). */
export async function saveAiModel(businessId: string, _prev: FormResult, form: FormData): Promise<FormResult> {
  try {
    const model = String(form.get("model") ?? "");
    if (!isAiModel(model)) return { ok: false, message: "Pick a model." };
    // The business's own setting: its owners and admins choose (whoever created it is its owner).
    const supabase = await createClient();
    const { data: claims } = await getClaims();
    const { data: role } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", claims?.claims.sub ?? "").maybeSingle();
    if (!role || !["owner", "admin"].includes(role.role)) return { ok: false, message: "Only owners and admins can change the model." };
    const { data, error } = await supabase.from("businesses").update({ ai_model: model }).eq("id", businessId).select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) return { ok: false, message: "Only owners and admins can change this." };
    revalidatePath(`/b/${businessId}/settings`);
    return { ok: true, message: `The assistant now uses ${aiModelInfo(model).label}.` };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Settings › Online booking › booking on another site (Jane App…): the main booking link and the
 * links of single services and team members (inputs named link:<record id>). An empty box takes
 * that link away. One undoable change (owners/admins; RLS checks).
 */
export async function saveBookingLinks(businessId: string, _prev: FormResult, form: FormData): Promise<FormResult> {
  try {
    const { cleanBookingUrl } = await import("@/engine/bookingLinks");
    const supabase = await createClient();
    const bp = await getCurrentBlueprint(supabase, businessId);
    const main = cleanBookingUrl(form.get("booking_url"));
    if ("error" in main) return { ok: false, message: main.error };
    const next: Record<string, string> = { ...(bp.business.bookingUrls ?? {}) };
    for (const [key, value] of form.entries()) {
      const id = key.startsWith("link:") ? key.slice(5) : "";
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) continue;
      const got = cleanBookingUrl(value);
      if ("error" in got) return { ok: false, message: `${String(form.get(`name:${id}`) ?? "One of the links").slice(0, 80)}: ${got.error}` };
      if (got.url) next[id] = got.url;
      else delete next[id];
    }
    const business: { bookingUrl?: string; bookingUrls?: Record<string, string> } = {};
    const clear: string[] = [];
    if ((main.url ?? undefined) !== bp.business.bookingUrl) {
      if (main.url) business.bookingUrl = main.url;
      else clear.push("bookingUrl");
    }
    const before = bp.business.bookingUrls ?? {};
    const same = Object.keys(next).length === Object.keys(before).length && Object.entries(next).every(([k, v]) => before[k] === v);
    if (!same) {
      if (Object.keys(next).length) business.bookingUrls = next;
      else clear.push("bookingUrls");
    }
    if (!Object.keys(business).length && !clear.length) return { ok: true, message: "Saved." };
    await commitChangeSet(supabase, businessId, { baseVersion: bp.version, source: "ui", summary: "Booking links", ops: [{ op: "updateBusiness", business, ...(clear.length ? { clear } : {}) }] });
    revalidatePath(`/b/${businessId}`, "layout");
    return { ok: true, message: main.url ? "Saved. Book buttons on your website open your booking site now." : "Saved." };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Settings › More for your shop: adds one of the module's features (check-in photos, the time
 * clock) to an app made before it, as one setup change that shows in Activity and can be undone.
 */
export async function addModuleFeature(businessId: string, featureId: string): Promise<FormResult> {
  try {
    await requireRole(businessId, ["owner", "admin"]);
    const supabase = await createClient();
    const bp = await getCurrentBlueprint(supabase, businessId);
    const wanted = featuresToAdd(bp).find((x) => x.feature.id === featureId);
    if (!wanted) return { ok: false, message: "That’s already in your app, or doesn’t fit it." };
    await commitChangeSet(supabase, businessId, { baseVersion: bp.version, source: "ui", summary: `Add ${wanted.feature.label.toLowerCase()}`, ops: wanted.ops }, { confirmed: true });
    revalidatePath(`/b/${businessId}`, "layout");
    return { ok: true, message: `Added ${wanted.feature.label.toLowerCase()}.` };
  } catch (e) {
    return fail(e);
  }
}
