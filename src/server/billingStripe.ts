import "server-only";
import type Stripe from "stripe";
import { tenantDb } from "@/lib/supabase/tenant";
import { PLAN_KIND, subscriptionUpdate } from "@/billing/stripeEvents";
import { PLANS, PLAN_IDS, type PlanId } from "@/billing/plans";
import { stripeClient } from "./payments";
import { clearEntitlements, startTrial } from "./billing";
import { syncSubscription } from "./stripeWebhook";

/**
 * Paying for Tailor Waves (launch plan items 29 and 33), on Tailor Waves' own Stripe account: Checkout to
 * start a plan, the Customer Portal for everything after (card, plan change, invoices, cancel).
 * Callers check the person is the owner first.
 */

export interface PlanPrice {
  amount: number;
  currency: string;
  interval: string;
}

let priceCache: { at: number; prices: Partial<Record<PlanId, PlanPrice & { id: string }>> } | null = null;

/** The current price of each plan, from Stripe (by lookup key). Cached for 10 minutes. */
export async function planPrices(): Promise<Partial<Record<PlanId, PlanPrice & { id: string }>>> {
  if (priceCache && Date.now() - priceCache.at < 600_000) return priceCache.prices;
  const list = await stripeClient().prices.list({ lookup_keys: PLAN_IDS.map((id) => PLANS[id].lookupKey), active: true, limit: 20 });
  const prices: Partial<Record<PlanId, PlanPrice & { id: string }>> = {};
  for (const p of list.data) {
    const plan = PLAN_IDS.find((id) => PLANS[id].lookupKey === p.lookup_key);
    if (plan && p.unit_amount !== null) prices[plan] = { id: p.id, amount: p.unit_amount / 100, currency: p.currency.toUpperCase(), interval: p.recurring?.interval ?? "month" };
  }
  priceCache = { at: Date.now(), prices };
  return prices;
}

type Row = { status: string; trial_end: string | null; stripe_customer_id: string | null; stripe_subscription_id: string | null };
async function billingRow(businessId: string): Promise<Row | null> {
  const { data } = await tenantDb(businessId).from("subscriptions").select("status, trial_end, stripe_customer_id, stripe_subscription_id").maybeSingle();
  return data as Row | null;
}

/** The business's Stripe customer on our account, made on first use. */
async function customerFor(businessId: string, row: Row, who: { email: string | null; businessName: string }): Promise<string> {
  if (row?.stripe_customer_id) return row.stripe_customer_id;
  const customer = await stripeClient().customers.create(
    { name: who.businessName, ...(who.email ? { email: who.email } : {}), metadata: { kind: PLAN_KIND, business_id: businessId } },
    { idempotencyKey: `one-plan-customer-${businessId}` },
  );
  const { error } = await tenantDb(businessId).from("subscriptions").update({ stripe_customer_id: customer.id, updated_at: new Date().toISOString() }).is("stripe_customer_id", null);
  if (error) throw new Error(`Could not save the billing customer: ${error.message}`);
  return customer.id;
}

const LIVE = new Set(["trialing", "active", "past_due", "unpaid", "incomplete", "paused"]);
const TWO_DAYS = 2 * 86_400_000;

/**
 * A Checkout page to start `plan`. Days left in the free trial carry over (Stripe needs at least
 * two). A business that already has a subscription goes to the portal instead, to change it there.
 */
export async function planCheckout(businessId: string, plan: PlanId, origin: string, who: { email: string | null; businessName: string }): Promise<string> {
  if (!(await billingRow(businessId))) await startTrial(tenantDb(businessId));
  const row = (await billingRow(businessId))!;
  if (row.stripe_subscription_id && LIVE.has(row.status)) return portalSession(businessId, origin);
  const price = (await planPrices())[plan];
  if (!price) throw new Error(`The ${PLANS[plan].label} plan isn’t for sale yet (no Stripe price with lookup key ${PLANS[plan].lookupKey}).`);
  const customer = await customerFor(businessId, row, who);
  const back = `${origin}/b/${businessId}/settings/billing`;
  const trialEnd = row.status === "trial" && row.trial_end ? new Date(row.trial_end).getTime() : 0;
  const tax = process.env.ONE_STRIPE_TAX === "on";
  const session = await stripeClient().checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: businessId,
    line_items: [{ price: price.id, quantity: 1 }],
    metadata: { kind: PLAN_KIND, business_id: businessId, plan },
    subscription_data: {
      metadata: { kind: PLAN_KIND, business_id: businessId, plan },
      ...(trialEnd - Date.now() > TWO_DAYS ? { trial_end: Math.floor(trialEnd / 1000) } : {}),
    },
    allow_promotion_codes: true,
    ...(tax ? { automatic_tax: { enabled: true }, tax_id_collection: { enabled: true }, customer_update: { address: "auto" as const, name: "auto" as const } } : {}),
    success_url: `${back}?checkout={CHECKOUT_SESSION_ID}`,
    cancel_url: back,
  });
  if (!session.url) throw new Error("Stripe didn’t return a payment page");
  return session.url;
}

/** Stripe's Customer Portal: card, plan change, invoices, cancel. */
export async function portalSession(businessId: string, origin: string): Promise<string> {
  const row = await billingRow(businessId);
  if (!row?.stripe_customer_id) throw new Error("Choose a plan first.");
  const s = await stripeClient().billingPortal.sessions.create({ customer: row.stripe_customer_id, return_url: `${origin}/b/${businessId}/settings/billing` });
  return s.url;
}

/**
 * Back from Checkout or the portal: read the subscription from Stripe now rather than wait for the
 * webhook (which does the same, and wins if it's newer).
 */
export async function refreshFromStripe(businessId: string): Promise<void> {
  const row = await billingRow(businessId);
  if (!row?.stripe_customer_id) return;
  const subs = await stripeClient().subscriptions.list({ customer: row.stripe_customer_id, status: "all", limit: 5 });
  const ours = subs.data.filter((s: Stripe.Subscription) => s.metadata?.kind === PLAN_KIND && s.metadata?.business_id === businessId).sort((a, b) => b.created - a.created)[0];
  if (!ours) return;
  const u = subscriptionUpdate(ours, ours.status === "canceled");
  await syncSubscription(tenantDb(businessId), { ...u, businessId }, new Date().toISOString(), ours.livemode);
  clearEntitlements(businessId);
}
