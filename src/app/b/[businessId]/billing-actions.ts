"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireRole } from "@/server/access";
import { verifiedEmail } from "@/lib/auth";
import { getCurrentBlueprint } from "@/server/blueprints";
import { isPlanId } from "@/billing/plans";
import { planCheckout, portalSession } from "@/server/billingStripe";

/** Billing is the owner's: only they start, change or cancel the plan. */
const OWNER_ONLY = "Only the owner can change the plan.";

async function origin() {
  const h = await headers();
  return (process.env.NEXT_PUBLIC_APP_URL ?? h.get("origin") ?? `https://${h.get("host")}`).replace(/\/$/, "");
}

/** Off to Stripe Checkout for the chosen plan (or the portal, when there's already a subscription). */
export async function choosePlan(businessId: string, form: FormData): Promise<void> {
  const { supabase } = await requireRole(businessId, ["owner"], OWNER_ONLY);
  const plan = form.get("plan");
  if (!isPlanId(plan)) throw new Error("Pick a plan.");
  const bp = await getCurrentBlueprint(supabase, businessId);
  redirect(await planCheckout(businessId, plan, await origin(), { email: await verifiedEmail().catch(() => null), businessName: bp.business.name }));
}

/** Stripe's billing portal: card, plan, invoices, cancel. */
export async function openBillingPortal(businessId: string): Promise<void> {
  await requireRole(businessId, ["owner"], OWNER_ONLY);
  redirect(await portalSession(businessId, await origin()));
}
