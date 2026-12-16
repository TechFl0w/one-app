"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/server/access";
import { verifiedEmail } from "@/lib/auth";
import { getCurrentBlueprint } from "@/server/blueprints";
import { isAddonId, isPlanId } from "@/billing/plans";
import { planCheckout, portalSession, setAddon } from "@/server/billingStripe";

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
  const addons = form.getAll("addon").filter(isAddonId);
  const bp = await getCurrentBlueprint(supabase, businessId);
  redirect(await planCheckout(businessId, plan, await origin(), { email: await verifiedEmail().catch(() => null), businessName: bp.business.name }, addons));
}

/** Adds or removes an add-on on the running plan (the price was shown on the button). */
export async function toggleAddon(businessId: string, form: FormData): Promise<void> {
  await requireRole(businessId, ["owner"], OWNER_ONLY);
  const addon = form.get("addon");
  if (!isAddonId(addon)) throw new Error("Pick an add-on.");
  await setAddon(businessId, addon, form.get("on") === "1");
  revalidatePath(`/b/${businessId}/settings/billing`);
}

/** Stripe's billing portal: card, plan, invoices, cancel. */
export async function openBillingPortal(businessId: string): Promise<void> {
  await requireRole(businessId, ["owner"], OWNER_ONLY);
  redirect(await portalSession(businessId, await origin()));
}
