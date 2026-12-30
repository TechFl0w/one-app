import type Stripe from "stripe";
import type { Scheduling } from "@/schema/blueprint";

/**
 * Pure payment rules: amounts in minor units, deposits, platform fee, and the Checkout Session
 * parameters we create on a business's connected Stripe account (direct charges).
 */

/** Currencies without minor units (Stripe "zero-decimal"). */
const ZERO_DECIMAL = new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"]);

export const toMinor = (amount: number, currency: string) => Math.round(amount * (ZERO_DECIMAL.has(currency.toUpperCase()) ? 1 : 100));
export const fromMinor = (minor: number, currency: string) => minor / (ZERO_DECIMAL.has(currency.toUpperCase()) ? 1 : 100);

/** Deposit for a price under the business's rule, rounded to cents and never above the price. */
export function depositAmount(price: number | null | undefined, deposit: Scheduling["deposit"]): number | null {
  if (!deposit) return null;
  const amount = deposit.kind === "fixed" ? deposit.value : price ? (price * deposit.value) / 100 : 0;
  const capped = price ? Math.min(amount, price) : amount;
  const rounded = Math.round(capped * 100) / 100;
  return rounded > 0 ? rounded : null;
}

/** Platform fee in minor units from PLATFORM_FEE_PERCENT (default none). */
export function platformFee(minor: number, percent = Number(process.env.PLATFORM_FEE_PERCENT ?? 0)): number | undefined {
  if (!Number.isFinite(percent) || percent <= 0) return undefined;
  return Math.floor((minor * Math.min(percent, 20)) / 100);
}

export type PaymentKind = "deposit" | "payment" | "subscription";

export interface CheckoutInput {
  kind: PaymentKind;
  amount: number;
  currency: string;
  description: string;
  /** Our payments row id, for webhooks. */
  paymentId: string;
  businessId: string;
  successUrl: string;
  cancelUrl: string;
  /** Deposits expire with their hold (Stripe allows 30 min – 24 h). */
  expiresAt?: Date;
  interval?: "week" | "month";
  customerEmail?: string;
  feePercent?: number;
}

export const MIN_CHECKOUT_MINUTES = 30;

export function checkoutParams(i: CheckoutInput, now = new Date()): Stripe.Checkout.SessionCreateParams {
  const unit = toMinor(i.amount, i.currency);
  if (unit < 50) throw new Error("Amount is too small to charge");
  const metadata = { payment_id: i.paymentId, business_id: i.businessId, kind: i.kind };
  const fee = platformFee(unit, i.feePercent);
  const minExpiry = now.getTime() + MIN_CHECKOUT_MINUTES * 60_000 + 30_000;
  const expires = i.expiresAt ? Math.max(i.expiresAt.getTime(), minExpiry) : undefined;
  const base: Stripe.Checkout.SessionCreateParams = {
    mode: i.kind === "subscription" ? "subscription" : "payment",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: i.currency.toLowerCase(),
          unit_amount: unit,
          product_data: { name: i.description.slice(0, 250) },
          ...(i.kind === "subscription" ? { recurring: { interval: i.interval ?? "month" } } : {}),
        },
      },
    ],
    client_reference_id: i.paymentId,
    metadata,
    success_url: i.successUrl,
    cancel_url: i.cancelUrl,
    ...(i.customerEmail ? { customer_email: i.customerEmail } : {}),
    ...(expires ? { expires_at: Math.floor(Math.min(expires, now.getTime() + 24 * 3_600_000 - 60_000) / 1000) } : {}),
  };
  if (i.kind === "subscription") {
    const percent = i.feePercent ?? Number(process.env.PLATFORM_FEE_PERCENT ?? 0);
    base.subscription_data = { metadata, ...(fee ? { application_fee_percent: Math.min(percent, 20) } : {}) };
  } else {
    base.payment_intent_data = { metadata, description: i.description.slice(0, 250), ...(fee ? { application_fee_amount: fee } : {}) };
  }
  return base;
}

/** What a webhook event means for us (null = ignore). */
export type PaymentUpdate =
  | { kind: "paid"; paymentId: string; sessionId: string; paymentIntent?: string; subscription?: string }
  | { kind: "expired"; paymentId: string }
  | { kind: "refunded"; paymentIntent: string }
  | { kind: "account"; accountId: string; chargesEnabled: boolean; payoutsEnabled: boolean; detailsSubmitted: boolean }
  /** A recurring charge was paid again (not its first payment, which arrives as a checkout). */
  | { kind: "renewed"; subscription: string; invoiceId: string; amount: number; currency: string; periodEnd?: string }
  | { kind: "subscription"; subscription: string; status: SubscriptionStatus; periodEnd?: string; canceledAt?: string };

export type SubscriptionStatus = "active" | "past_due" | "canceled";

/** Stripe's subscription states, as an owner needs them: running, payment trouble, or stopped. */
export function subscriptionStatus(s: string): SubscriptionStatus {
  if (s === "active" || s === "trialing") return "active";
  if (s === "canceled" || s === "incomplete_expired") return "canceled";
  return "past_due"; // past_due, unpaid, incomplete, paused
}

const iso = (unix: unknown) => (typeof unix === "number" ? new Date(unix * 1000).toISOString() : undefined);
const idOf = (v: unknown): string | undefined => (typeof v === "string" ? v : v && typeof v === "object" && "id" in v ? String((v as { id: unknown }).id) : undefined);

/** The subscription an invoice belongs to (newer API versions moved it under `parent`). */
function invoiceSubscription(inv: Stripe.Invoice): string | undefined {
  const legacy = (inv as unknown as { subscription?: unknown }).subscription;
  return idOf(inv.parent?.subscription_details?.subscription) ?? idOf(legacy);
}

/** When the current paid period ends (on the subscription or, in newer API versions, its items). */
function periodEnd(sub: Stripe.Subscription): string | undefined {
  const top = (sub as unknown as { current_period_end?: number }).current_period_end;
  const item = sub.items?.data?.[0] as unknown as { current_period_end?: number } | undefined;
  return iso(top ?? item?.current_period_end);
}

export function interpretEvent(event: Stripe.Event): PaymentUpdate | null {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const s = event.data.object as Stripe.Checkout.Session;
      const paymentId = s.metadata?.payment_id ?? s.client_reference_id;
      if (!paymentId || (s.payment_status !== "paid" && s.payment_status !== "no_payment_required")) return null;
      return {
        kind: "paid",
        paymentId,
        sessionId: s.id,
        paymentIntent: typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id,
        subscription: typeof s.subscription === "string" ? s.subscription : s.subscription?.id,
      };
    }
    case "checkout.session.expired": {
      const s = event.data.object as Stripe.Checkout.Session;
      const paymentId = s.metadata?.payment_id ?? s.client_reference_id;
      return paymentId ? { kind: "expired", paymentId } : null;
    }
    case "charge.refunded": {
      const c = event.data.object as Stripe.Charge;
      const pi = typeof c.payment_intent === "string" ? c.payment_intent : c.payment_intent?.id;
      return pi && c.refunded ? { kind: "refunded", paymentIntent: pi } : null;
    }
    case "invoice.paid": {
      const inv = event.data.object as Stripe.Invoice;
      const subscription = invoiceSubscription(inv);
      // The first payment of a subscription is recorded from its checkout session.
      if (!subscription || !inv.id || inv.billing_reason === "subscription_create" || !(inv.amount_paid > 0)) return null;
      const line = inv.lines?.data?.[0];
      return { kind: "renewed", subscription, invoiceId: inv.id, amount: fromMinor(inv.amount_paid, inv.currency), currency: inv.currency.toUpperCase(), periodEnd: iso(line?.period?.end) };
    }
    case "invoice.payment_failed": {
      const subscription = invoiceSubscription(event.data.object as Stripe.Invoice);
      return subscription ? { kind: "subscription", subscription, status: "past_due" } : null;
    }
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const sub = event.data.object as Stripe.Subscription;
      const status = event.type === "customer.subscription.deleted" ? "canceled" : subscriptionStatus(sub.status);
      return { kind: "subscription", subscription: sub.id, status, periodEnd: periodEnd(sub), ...(status === "canceled" ? { canceledAt: iso(sub.canceled_at ?? sub.ended_at) ?? new Date(event.created * 1000).toISOString() } : {}) };
    }
    case "account.updated": {
      const a = event.data.object as Stripe.Account;
      return { kind: "account", accountId: a.id, chargesEnabled: !!a.charges_enabled, payoutsEnabled: !!a.payouts_enabled, detailsSubmitted: !!a.details_submitted };
    }
    default:
      return null;
  }
}

/** What went wrong when starting Stripe setup for a shop, in words the owner can act on. */
export interface OnboardingProblem {
  /** True when the fault is in Tailor Waves' own Stripe setup, not anything the shop did. */
  ours: boolean;
  /** Shown to the shop owner. */
  message: string;
  /** Stripe's own words, shown only to super admins and written to the logs. */
  detail?: string;
}

const PLATFORM_SETUP = /no such account|signed up for connect|platform[- ]profile|managing losses|connect.*(not enabled|isn['’]t enabled|activate)|livemode|live mode/i;

/**
 * Sorts an error from creating the connected account or its onboarding session. Production hides
 * thrown server-action messages behind a bare React error, so the action returns this instead.
 */
export function onboardingProblem(e: unknown): OnboardingProblem {
  const err = (e ?? {}) as { type?: string; code?: string; message?: string; rawType?: string };
  const type = err.type ?? err.rawType ?? "";
  // Stripe puts its request id in front ("[req_…] No such account"); the logs keep it, people don't need it.
  const detail = typeof err.message === "string" ? err.message.replace(/^\[req_[^\]]*\]\s*/, "").slice(0, 500) : undefined;
  if (!type.startsWith("Stripe") && !/_error$/.test(type)) {
    // Our own checks (not an owner, payments not set up on this server) already speak plainly.
    if (e instanceof Error && !/^Stripe/.test(e.name) && e.message && e.message.length < 200 && !/[{}<>]/.test(e.message))
      return { ours: false, message: e.message };
    return { ours: true, message: "Couldn’t start Stripe setup just now. Please try again in a minute.", detail };
  }
  if (/Authentication|Permission/i.test(type) || PLATFORM_SETUP.test(detail ?? ""))
    return { ours: true, message: "Card payments can’t be switched on yet: Tailor Waves’ own Stripe setup needs one more step. We’ve been told, so please try again later.", detail };
  if (/RateLimit|Connection|APIError|api_error/i.test(type))
    return { ours: true, message: "Stripe didn’t answer just now. Please try again in a minute.", detail };
  return { ours: false, message: detail ? `Stripe couldn’t start setup: ${detail}` : "Stripe couldn’t start setup. Please try again.", detail };
}
