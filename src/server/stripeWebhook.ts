import "server-only";
import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { interpretBillingEvent, keyIsLive, subscriptionUpdate, type BillingUpdate } from "@/billing/stripeEvents";
import { log } from "@/lib/log";
import { clearEntitlements } from "./billing";
import { alertConnectionBroken } from "./connectionAlerts";
import { applyStripeEvent, stripeClient } from "./payments";

/**
 * Everything the Stripe webhook does after the signature check (launch plan item 31):
 * - refuses events from the other mode (a test event at a live deployment, or the reverse);
 * - skips events already handled (Stripe redelivers);
 * - our own plans → the business's subscription row; Connect events → payments.ts.
 * `admin` is the service-role client: events are matched to a business by ids we stored.
 */

export type WebhookOutcome = { status: number; result: string };

export async function handleStripeEvent(admin: SupabaseClient, event: Stripe.Event, live = keyIsLive(process.env.STRIPE_SECRET_KEY)): Promise<WebhookOutcome> {
  if (event.livemode !== live) {
    log.error("stripe.wrong_mode", { eventId: event.id, eventLive: event.livemode, serverLive: live });
    return { status: 400, result: "wrong mode" };
  }
  const { data: seen } = await admin.from("stripe_events").select("id").eq("id", event.id).maybeSingle();
  if (seen) return { status: 200, result: "duplicate" };

  let result: string;
  let businessId: string | null = null;
  const billing = interpretBillingEvent(event);
  if (billing) ({ result, businessId } = await applyBillingUpdate(admin, billing, event));
  else if (event.type === "account.application.deauthorized") ({ result, businessId } = await deauthorized(admin, event.account));
  else result = await applyStripeEvent(admin, event);

  // Recorded only once handled, so a failure is retried by Stripe.
  const { error } = await admin.from("stripe_events").upsert({ id: event.id, type: event.type, business_id: businessId }, { onConflict: "id", ignoreDuplicates: true });
  if (error) log.warn("stripe.event_not_recorded", { eventId: event.id }, error);
  return { status: 200, result };
}

async function applyBillingUpdate(admin: SupabaseClient, u: BillingUpdate, event: Stripe.Event): Promise<{ result: string; businessId: string | null }> {
  const eventAt = new Date(event.created * 1000).toISOString();
  switch (u.kind) {
    case "subscription":
      return syncSubscription(admin, u, eventAt, event.livemode);
    case "checkout": {
      // The subscription itself has the details; fetch it rather than wait for its own event.
      const sub = await stripeClient().subscriptions.retrieve(u.subscriptionId);
      return syncSubscription(admin, subscriptionUpdate(sub), eventAt, event.livemode);
    }
    case "payment_failed": {
      const businessId = u.businessId ?? (await businessForCustomer(admin, u.customerId));
      if (!businessId) return { result: "unknown customer", businessId: null };
      const when = u.nextAttempt ? ` We’ll try again on ${u.nextAttempt.slice(0, 10)}.` : "";
      await admin.from("notifications").upsert(
        { business_id: businessId, key: `billing-failed:${u.invoiceId}`, message: `Your Tailor Waves payment didn’t go through.${when} Update your card in Settings › Billing so your plan keeps running.`, link: { page: "billing" } },
        { onConflict: "business_id,key", ignoreDuplicates: true },
      );
      clearEntitlements(businessId);
      return { result: "payment failed noted", businessId };
    }
  }
}

async function businessForCustomer(admin: SupabaseClient, customerId: string | null): Promise<string | null> {
  if (!customerId) return null;
  const { data } = await admin.from("subscriptions").select("business_id").eq("stripe_customer_id", customerId).maybeSingle();
  return (data?.business_id as string | undefined) ?? null;
}

const ENDED = new Set(["canceled", "incomplete_expired", "unpaid", "paused"]);

/** Writes a plan subscription onto its business's row, unless the row knows something newer. */
export async function syncSubscription(admin: SupabaseClient, u: Extract<BillingUpdate, { kind: "subscription" }>, eventAt: string, livemode: boolean): Promise<{ result: string; businessId: string | null }> {
  const businessId = u.businessId ?? (await businessForCustomer(admin, u.customerId));
  if (!businessId) return { result: "unknown business", businessId: null };
  const { data: row } = await admin
    .from("subscriptions")
    .select("stripe_customer_id, stripe_subscription_id, stripe_event_at, status")
    .eq("business_id", businessId)
    .maybeSingle();
  if (row?.stripe_customer_id && row.stripe_customer_id !== u.customerId) {
    log.error("billing.customer_mismatch", { businessId, subscriptionId: u.subscriptionId });
    return { result: "customer mismatch", businessId };
  }
  // Events arrive out of order: an older one never overwrites a newer one.
  if (row?.stripe_event_at && new Date(row.stripe_event_at as string) > new Date(eventAt)) return { result: "stale", businessId };
  // A replaced subscription ending doesn't end the plan that replaced it.
  if (row?.stripe_subscription_id && row.stripe_subscription_id !== u.subscriptionId && ENDED.has(u.status) && !ENDED.has(row.status as string)) {
    return { result: "old subscription", businessId };
  }
  const { error } = await admin.from("subscriptions").upsert(
    {
      business_id: businessId,
      status: u.status,
      plan: u.plan,
      addons: u.addons,
      ...(u.trialEnd ? { trial_end: u.trialEnd } : {}),
      current_period_end: u.periodEnd,
      cancel_at_period_end: u.cancelAtPeriodEnd,
      stripe_customer_id: u.customerId,
      stripe_subscription_id: u.subscriptionId,
      livemode,
      stripe_event_at: eventAt,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "business_id" },
  );
  if (error) throw new Error(`Could not save the subscription: ${error.message}`);
  clearEntitlements(businessId);
  return { result: `subscription ${u.status}`, businessId };
}

/** A business disconnected its Stripe account from Tailor Waves: payments are off until they reconnect. */
async function deauthorized(admin: SupabaseClient, accountId: string | undefined): Promise<{ result: string; businessId: string | null }> {
  if (!accountId) return { result: "ignored", businessId: null };
  const { data } = await admin
    .from("business_payments")
    .update({ charges_enabled: false, payouts_enabled: false, updated_at: new Date().toISOString() })
    .eq("stripe_account_id", accountId)
    .select("business_id")
    .maybeSingle();
  const businessId = (data?.business_id as string | undefined) ?? null;
  if (businessId) await alertConnectionBroken(admin, businessId, "stripe");
  return { result: businessId ? "account disconnected" : "unknown account", businessId };
}
