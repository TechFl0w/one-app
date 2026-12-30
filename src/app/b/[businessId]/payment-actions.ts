"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { tenantDb } from "@/lib/supabase/tenant";
import { commitChangeSet, getCurrentBlueprint } from "@/server/blueprints";
import { cancelSubscription, createCheckout, ensureAccount, onboardingSession, refreshAccount, refundPayment } from "@/server/payments";
import { getClaims } from "@/lib/auth";
import { stripeProfile } from "@/server/webPresence";
import { onboardingProblem } from "@/payments/core";
import { isSuperAdmin } from "@/server/superAdmin";
import { log } from "@/lib/log";
import { reportError } from "@/lib/errorReport";

/** Owners/admins only — checked as the user before the service role touches Stripe state. */
async function requireManager(businessId: string) {
  const supabase = await createClient();
  const { data: claims } = await getClaims({ email: true });
  const uid = claims?.claims.sub as string | undefined;
  const email = claims?.claims.email as string | undefined;
  const { data } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", uid ?? "").maybeSingle();
  if (!data || !["owner", "admin"].includes(data.role)) throw new Error("Only owners and admins can set up payments");
  return { supabase, email };
}

export type OnboardingSecretResult = { ok: true; secret: string } | { ok: false; error: string };

/**
 * Client secret for Stripe's embedded onboarding (creates the connected account on first use).
 * Returns the problem instead of throwing: in production a thrown server-action error reaches the
 * owner only as "Minified React error #441", with the real reason hidden.
 */
export async function paymentsOnboardingSecret(businessId: string): Promise<OnboardingSecretResult> {
  try {
    const { supabase, email } = await requireManager(businessId);
    const admin = tenantDb(businessId);
    const bp = await getCurrentBlueprint(supabase, businessId);
    const profile = await stripeProfile(supabase, bp, businessId).catch(() => undefined);
    const acct = await ensureAccount(admin, businessId, { email, country: process.env.STRIPE_DEFAULT_COUNTRY, profile });
    return { ok: true, secret: await onboardingSession(acct.accountId) };
  } catch (e) {
    return { ok: false, error: await explainPaymentsError(e, businessId, "payments.onboarding_failed") };
  }
}

/** Logs the real error and returns what the person sees (Stripe's own words too for super admins). */
async function explainPaymentsError(e: unknown, businessId: string, event: string): Promise<string> {
  const p = onboardingProblem(e);
  const err = (e ?? {}) as { type?: string; code?: string; requestId?: string };
  log.error(event, { businessId, ours: p.ours, stripeType: err.type ?? null, stripeCode: err.code ?? null, stripeRequest: err.requestId ?? null }, e);
  if (p.ours) await reportError(e, { businessId, routePath: "/b/[businessId]/settings/payments", routeType: "action" });
  const admin = p.detail && p.ours ? await isSuperAdmin().catch(() => false) : false;
  return admin ? `${p.message} Stripe says: ${p.detail}` : p.message;
}

export async function refreshPaymentsStatus(businessId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await requireManager(businessId);
    await refreshAccount(tenantDb(businessId), businessId);
  } catch (e) {
    return { ok: false, error: await explainPaymentsError(e, businessId, "payments.refresh_failed") };
  }
  revalidatePath(`/b/${businessId}/settings/payments`);
  revalidatePath(`/b/${businessId}/welcome`);
  return { ok: true };
}

export async function saveDepositRule(businessId: string, _prev: { message?: string; ok?: boolean }, form: FormData): Promise<{ message?: string; ok?: boolean }> {
  try {
    const { supabase } = await requireManager(businessId);
    const bp = await getCurrentBlueprint(supabase, businessId);
    if (!bp.scheduling) return { ok: false, message: "Set up bookings first." };
    const kind = String(form.get("kind") ?? "none");
    const value = Number(form.get("value"));
    const deposit = kind === "percent" || kind === "fixed" ? { kind, value } : undefined;
    if (deposit && !(value > 0)) return { ok: false, message: "Enter an amount above zero." };
    const { deposit: _old, ...rest } = bp.scheduling;
    void _old;
    const scheduling = deposit ? { ...rest, deposit } : rest;
    // Saving this form is the owner's explicit confirmation of the (risky) price-related change.
    await commitChangeSet(supabase, businessId, { baseVersion: bp.version, source: "ui", summary: deposit ? "Ask for a deposit on online bookings" : "Stop asking for deposits", ops: [{ op: "setScheduling", scheduling }] }, { confirmed: true });
    revalidatePath(`/b/${businessId}`, "layout");
    return { ok: true, message: "Saved." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn’t save." };
  }
}

type ActionResult = { ok: true; url?: string } | { ok: false; error: string };
const failed = (e: unknown): ActionResult => ({ ok: false, error: e instanceof Error ? e.message : "Something went wrong" });
const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");

/** "+ New payment link": one-off or weekly/monthly, in the business's currency. Returns the link to share. */
export async function createPaymentLink(
  businessId: string,
  input: { amount: number; description: string; repeat: "once" | "week" | "month"; email?: string },
): Promise<ActionResult> {
  try {
    const { supabase } = await requireManager(businessId);
    const description = input.description.trim().slice(0, 200);
    if (!description) return { ok: false, error: "Say what the payment is for." };
    if (!(input.amount > 0) || input.amount > 100_000) return { ok: false, error: "Enter an amount between 1 and 100,000." };
    const email = input.email?.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "That email address doesn’t look right." };
    const bp = await getCurrentBlueprint(supabase, businessId);
    const { url } = await createCheckout(tenantDb(businessId), {
      businessId,
      kind: input.repeat === "once" ? "payment" : "subscription",
      ...(input.repeat === "once" ? {} : { interval: input.repeat }),
      amount: Math.round(input.amount * 100) / 100,
      currency: (bp.business.currency ?? process.env.DEFAULT_CURRENCY ?? "CAD").toUpperCase(),
      description,
      successUrl: `${appUrl()}/paid`,
      cancelUrl: `${appUrl()}/paid?cancelled=1`,
      ...(email ? { customerEmail: email } : {}),
    });
    revalidatePath(`/b/${businessId}/settings/payments`);
    return { ok: true, url };
  } catch (e) {
    return failed(e);
  }
}

/** Full refund. The owner confirmed it on the Payments screen. */
export async function refundPaymentAction(businessId: string, paymentId: string): Promise<ActionResult> {
  try {
    await requireManager(businessId);
    await refundPayment(tenantDb(businessId), businessId, paymentId);
    revalidatePath(`/b/${businessId}/settings/payments`);
    return { ok: true };
  } catch (e) {
    return failed(e);
  }
}

/** Stops a weekly/monthly charge. The owner confirmed it on the Payments screen. */
export async function stopRecurringAction(businessId: string, paymentId: string): Promise<ActionResult> {
  try {
    await requireManager(businessId);
    await cancelSubscription(tenantDb(businessId), businessId, paymentId);
    revalidatePath(`/b/${businessId}/settings/payments`);
    return { ok: true };
  } catch (e) {
    return failed(e);
  }
}
