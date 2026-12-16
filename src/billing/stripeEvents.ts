import type Stripe from "stripe";
import { addonForLookupKey, isPlanId, planForLookupKey, type AddonId, type PlanId } from "./plans";

/**
 * Stripe events about Tailor Waves' own plans (launch plan item 31), as plain updates. Pure.
 * They come from our own account (no `event.account`) and carry `metadata.kind = "one_plan"` on the
 * subscription, so a business's own customers' subscriptions (Connect) are never mistaken for ours.
 */
export const PLAN_KIND = "one_plan";

export type BillingUpdate =
  | {
      kind: "subscription";
      businessId: string | null;
      customerId: string;
      subscriptionId: string;
      status: string;
      plan: PlanId | null;
      addons: AddonId[];
      trialEnd: string | null;
      periodEnd: string | null;
      cancelAtPeriodEnd: boolean;
    }
  | { kind: "checkout"; businessId: string | null; customerId: string | null; subscriptionId: string }
  | { kind: "payment_failed"; businessId: string | null; customerId: string | null; invoiceId: string; nextAttempt: string | null };

const iso = (unix: unknown) => (typeof unix === "number" ? new Date(unix * 1000).toISOString() : null);
const idOf = (v: unknown): string | null => (typeof v === "string" ? v : v && typeof v === "object" && "id" in v ? String((v as { id: unknown }).id) : null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const business = (m: Stripe.Metadata | null | undefined) => (m?.business_id && UUID.test(m.business_id) ? m.business_id : null);

/** The live/test mode this server's key belongs to. */
export const keyIsLive = (key: string | undefined) => /^(sk|rk)_live_/.test(key ?? "");

/** Whether an event belongs to our own plans (rather than to a business's Connect account). */
export function isPlanEvent(event: Stripe.Event): boolean {
  if (event.account) return false;
  const o = event.data.object as { object?: string; metadata?: Stripe.Metadata | null; parent?: Stripe.Invoice["parent"]; subscription_details?: { metadata?: Stripe.Metadata | null } };
  if (o.object === "subscription" || o.object === "checkout.session") return o.metadata?.kind === PLAN_KIND;
  if (o.object === "invoice") {
    const meta = o.parent?.subscription_details?.metadata ?? o.subscription_details?.metadata;
    return meta?.kind === PLAN_KIND;
  }
  return false;
}

/** The subscription line that is the plan (add-ons are other lines on the same subscription). */
function planItem(sub: Stripe.Subscription): Stripe.SubscriptionItem | undefined {
  const items = sub.items?.data ?? [];
  return items.find((i) => planForLookupKey(i.price?.lookup_key)) ?? items.find((i) => !addonForLookupKey(i.price?.lookup_key)) ?? items[0];
}

function periodEnd(sub: Stripe.Subscription): string | null {
  const top = (sub as unknown as { current_period_end?: number }).current_period_end;
  const item = planItem(sub) as unknown as { current_period_end?: number } | undefined;
  return iso(top ?? item?.current_period_end);
}

/** Add-ons on the subscription, from their price lookup keys. */
export function subscriptionAddons(sub: Pick<Stripe.Subscription, "items">): AddonId[] {
  const ids = (sub.items?.data ?? []).map((i) => addonForLookupKey(i.price?.lookup_key)).filter((a): a is AddonId => !!a);
  return [...new Set(ids)];
}

export function subscriptionUpdate(sub: Stripe.Subscription, deleted = false): Extract<BillingUpdate, { kind: "subscription" }> {
  const price = planItem(sub)?.price;
  return {
    kind: "subscription",
    businessId: business(sub.metadata),
    customerId: idOf(sub.customer) ?? "",
    subscriptionId: sub.id,
    status: deleted ? "canceled" : sub.status,
    plan: planForLookupKey(price?.lookup_key) ?? (isPlanId(sub.metadata?.plan) ? sub.metadata.plan : null),
    addons: deleted ? [] : subscriptionAddons(sub),
    trialEnd: iso(sub.trial_end),
    periodEnd: periodEnd(sub),
    cancelAtPeriodEnd: !!sub.cancel_at_period_end || !!sub.cancel_at,
  };
}

export function interpretBillingEvent(event: Stripe.Event): BillingUpdate | null {
  if (!isPlanEvent(event)) return null;
  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.paused":
    case "customer.subscription.resumed":
    case "customer.subscription.deleted":
      return subscriptionUpdate(event.data.object as Stripe.Subscription, event.type === "customer.subscription.deleted");
    case "checkout.session.completed": {
      const s = event.data.object as Stripe.Checkout.Session;
      const subscriptionId = idOf(s.subscription);
      return subscriptionId ? { kind: "checkout", businessId: business(s.metadata), customerId: idOf(s.customer), subscriptionId } : null;
    }
    case "invoice.payment_failed": {
      const inv = event.data.object as Stripe.Invoice;
      const meta = inv.parent?.subscription_details?.metadata;
      return inv.id ? { kind: "payment_failed", businessId: business(meta), customerId: idOf(inv.customer), invoiceId: inv.id, nextAttempt: iso(inv.next_payment_attempt) } : null;
    }
    default:
      return null;
  }
}
