import "server-only";
import type Stripe from "stripe";
import { tenantDb } from "@/lib/supabase/tenant";
import { PLAN_KIND, subscriptionUpdate } from "@/billing/stripeEvents";
import { ADDON_IDS, ADDONS, PLANS, PLAN_IDS, type AddonId, type PlanId } from "@/billing/plans";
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

type Priced = PlanPrice & { id: string };
let priceCache: { at: number; plans: Partial<Record<PlanId, Priced>>; addons: Partial<Record<AddonId, Priced>> } | null = null;

/** The current price of each plan and add-on, from Stripe (by lookup key). Cached for 10 minutes. */
async function catalog() {
  if (priceCache && Date.now() - priceCache.at < 600_000) return priceCache;
  const keys = [...PLAN_IDS.map((id) => PLANS[id].lookupKey), ...ADDON_IDS.map((id) => ADDONS[id].lookupKey)];
  const list = await stripeClient().prices.list({ lookup_keys: keys, active: true, limit: 20 });
  const plans: Partial<Record<PlanId, Priced>> = {};
  const addons: Partial<Record<AddonId, Priced>> = {};
  for (const p of list.data) {
    if (p.unit_amount === null) continue;
    const priced: Priced = { id: p.id, amount: p.unit_amount / 100, currency: p.currency.toUpperCase(), interval: p.recurring?.interval ?? "month" };
    const plan = PLAN_IDS.find((id) => PLANS[id].lookupKey === p.lookup_key);
    const addon = ADDON_IDS.find((id) => ADDONS[id].lookupKey === p.lookup_key);
    if (plan) plans[plan] = priced;
    if (addon) addons[addon] = priced;
  }
  priceCache = { at: Date.now(), plans, addons };
  return priceCache;
}

let portalCache: { at: number; id: string | null } | null = null;

/** After a price change in Control center › Pricing (other servers catch up within 10 minutes). */
export function clearPriceCache() {
  priceCache = null;
  portalCache = null;
}

/**
 * The billing portal settings that Control center › Pricing keeps in step with the current prices
 * (marked kind=one_plan). Null until prices are set there: Stripe's default portal settings apply.
 */
export async function portalConfigurationId(): Promise<string | null> {
  if (portalCache && Date.now() - portalCache.at < 600_000) return portalCache.id;
  const list = await stripeClient().billingPortal.configurations.list({ active: true, limit: 100 });
  const ours = list.data.find((c) => c.metadata?.kind === PLAN_KIND);
  portalCache = { at: Date.now(), id: ours?.id ?? null };
  return portalCache.id;
}

export async function planPrices(): Promise<Partial<Record<PlanId, Priced>>> {
  return (await catalog()).plans;
}

export async function addonPrices(): Promise<Partial<Record<AddonId, Priced>>> {
  return (await catalog()).addons;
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
export async function planCheckout(businessId: string, plan: PlanId, origin: string, who: { email: string | null; businessName: string }, addons: AddonId[] = []): Promise<string> {
  if (!(await billingRow(businessId))) await startTrial(tenantDb(businessId));
  const row = (await billingRow(businessId))!;
  if (row.stripe_subscription_id && LIVE.has(row.status)) return portalSession(businessId, origin);
  const { plans, addons: addonPriceList } = await catalog();
  const price = plans[plan];
  if (!price) throw new Error(`The ${PLANS[plan].label} plan isn’t for sale yet (no Stripe price with lookup key ${PLANS[plan].lookupKey}).`);
  // Only add-ons the plan doesn't already include.
  const extra = [...new Set(addons)].filter((a) => !PLANS[plan][ADDONS[a].feature]);
  const extraLines = extra.map((a) => {
    const p = addonPriceList[a];
    if (!p) throw new Error(`${ADDONS[a].label} isn’t for sale yet (no Stripe price with lookup key ${ADDONS[a].lookupKey}).`);
    return { price: p.id, quantity: 1 };
  });
  const customer = await customerFor(businessId, row, who);
  const back = `${origin}/b/${businessId}/settings/billing`;
  const trialEnd = row.status === "trial" && row.trial_end ? new Date(row.trial_end).getTime() : 0;
  const tax = process.env.ONE_STRIPE_TAX === "on";
  const session = await stripeClient().checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: businessId,
    line_items: [{ price: price.id, quantity: 1 }, ...extraLines],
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

/**
 * Turns an add-on on or off on the business's running subscription. Adding charges the part of the
 * month that's left on the next invoice; removing credits the unused part. With no subscription yet,
 * the owner picks the add-on together with a plan at Checkout instead.
 */
export async function setAddon(businessId: string, addon: AddonId, on: boolean): Promise<void> {
  const row = await billingRow(businessId);
  if (!row?.stripe_subscription_id || !LIVE.has(row.status)) throw new Error("Choose a plan first — you can add this with it.");
  const stripe = stripeClient();
  const sub = await stripe.subscriptions.retrieve(row.stripe_subscription_id);
  if (sub.metadata?.kind !== PLAN_KIND || sub.metadata?.business_id !== businessId) throw new Error("That subscription isn’t this business’s plan.");
  const key = ADDONS[addon].lookupKey;
  const existing = sub.items.data.filter((i) => i.price?.lookup_key === key);
  if (on && !existing.length) {
    const price = (await addonPrices())[addon];
    if (!price) throw new Error(`${ADDONS[addon].label} isn’t for sale yet (no Stripe price with lookup key ${key}).`);
    await stripe.subscriptionItems.create({ subscription: sub.id, price: price.id, quantity: 1, proration_behavior: "create_prorations" }, { idempotencyKey: `one-addon-${sub.id}-${addon}-${Math.floor(Date.now() / 60_000)}` });
  } else if (!on) {
    for (const item of existing) await stripe.subscriptionItems.del(item.id, { proration_behavior: "create_prorations" });
  }
  await refreshFromStripe(businessId);
}

/** Stripe's Customer Portal: card, plan change, invoices, cancel. */
export async function portalSession(businessId: string, origin: string): Promise<string> {
  const row = await billingRow(businessId);
  if (!row?.stripe_customer_id) throw new Error("Choose a plan first.");
  const configuration = await portalConfigurationId();
  const s = await stripeClient().billingPortal.sessions.create({
    customer: row.stripe_customer_id,
    return_url: `${origin}/b/${businessId}/settings/billing`,
    ...(configuration ? { configuration } : {}),
  });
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
