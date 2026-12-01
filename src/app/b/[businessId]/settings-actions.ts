"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { commitChangeSet, getCurrentBlueprint } from "@/server/blueprints";
import { aiModelInfo, isAiModel } from "@/agent/models";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getClaims } from "@/lib/auth";
import { creditCheckout } from "@/server/aiCredit";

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

/** Which assistant model this business uses (owners and admins; RLS enforces it). */
export async function saveAiModel(businessId: string, _prev: FormResult, form: FormData): Promise<FormResult> {
  try {
    const model = String(form.get("model") ?? "");
    if (!isAiModel(model)) return { ok: false, message: "Pick a model." };
    const supabase = await createClient();
    const { data, error } = await supabase.from("businesses").update({ ai_model: model }).eq("id", businessId).select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) return { ok: false, message: "Only owners and admins can change this." };
    revalidatePath(`/b/${businessId}/settings`);
    return { ok: true, message: `The assistant now uses ${aiModelInfo(model).label}.` };
  } catch (e) {
    return fail(e);
  }
}
