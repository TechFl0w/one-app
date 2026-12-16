import "server-only";
import { alertConnectionBroken } from "./connectionAlerts";
import { turnedOff } from "@/integrations/health";
import Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Blueprint } from "@/schema/blueprint";
import { checkoutParams, interpretEvent, type CheckoutInput, type PaymentKind } from "@/payments/core";
import { optionFor } from "@/booking/lifecycle";
import { supabaseOwnerBackend } from "./ownerBackend";
import { getCurrentBlueprint } from "./blueprints";
import { grantCredit, isCreditSession } from "./aiCredit";

/**
 * Stripe Connect wiring (service role for all writes). Each business has its own connected
 * account; payments are direct charges on it. Without STRIPE_SECRET_KEY nothing here runs and
 * the app falls back to "no deposits / use payment links later".
 */

export const stripeConfigured = () => !!process.env.STRIPE_SECRET_KEY && !!process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;

export function stripeClient(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Payments aren’t set up on this server (STRIPE_SECRET_KEY)");
  // STRIPE_API_BASE lets tests point at a fake server.
  const base = process.env.STRIPE_API_BASE ? new URL(process.env.STRIPE_API_BASE) : null;
  return new Stripe(key, {
    maxNetworkRetries: 2,
    ...(base ? { host: base.hostname, port: base.port || undefined, protocol: base.protocol.replace(":", "") as "http" | "https" } : {}),
  });
}

export interface PaymentAccount {
  accountId: string;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
}

export async function getAccount(db: SupabaseClient, businessId: string): Promise<PaymentAccount | null> {
  const { data } = await db.from("business_payments").select("*").eq("business_id", businessId).maybeSingle();
  return data
    ? { accountId: data.stripe_account_id, chargesEnabled: data.charges_enabled, payoutsEnabled: data.payouts_enabled, detailsSubmitted: data.details_submitted }
    : null;
}

/** What we can tell Stripe up front about the business: its web address, or what it sells when it has none. */
export interface StripeProfile {
  name?: string;
  url?: string;
  productDescription?: string;
}

const profileParams = (p?: StripeProfile) => {
  const bp: { name?: string; url?: string; product_description?: string } = {};
  if (p?.name) bp.name = p.name.slice(0, 100);
  if (p?.url) bp.url = p.url;
  if (p?.productDescription) bp.product_description = p.productDescription.slice(0, 500);
  return Object.keys(bp).length ? { business_profile: bp } : {};
};

/**
 * The business's connected account, created on first use. Stripe-dashboard accounts that pay their
 * own fees, so existing Stripe users can sign in during onboarding (networked onboarding).
 * Stripe asks every business for a website (or what it sells instead): we fill in the shop's own
 * Tailor Waves address when it has one, so owners without a website aren't stuck. They can still
 * change it in Stripe's form.
 */
export async function ensureAccount(admin: SupabaseClient, businessId: string, opts: { email?: string; country?: string; profile?: StripeProfile }): Promise<PaymentAccount> {
  const existing = await getAccount(admin, businessId);
  if (existing) {
    if (!existing.detailsSubmitted) await prefillProfile(existing.accountId, opts.profile);
    return existing;
  }
  const stripe = stripeClient();
  const base = {
    ...(opts.email ? { email: opts.email } : {}),
    ...(opts.country ? { country: opts.country } : {}),
    controller: { fees: { payer: "account" as const }, losses: { payments: "stripe" as const }, stripe_dashboard: { type: "full" as const } },
    metadata: { business_id: businessId },
  };
  let account: Stripe.Account;
  try {
    account = await stripe.accounts.create({ ...base, ...profileParams(opts.profile) }, { idempotencyKey: `account:${businessId}:p` });
  } catch (e) {
    // A web address Stripe won't take (a test server's, say) must never stop payments setup.
    if (!opts.profile || !(e instanceof Stripe.errors.StripeInvalidRequestError)) throw e;
    console.error("stripe account with profile failed; creating without", e.message);
    account = await stripe.accounts.create(base, { idempotencyKey: `account:${businessId}` });
  }
  const { error } = await admin
    .from("business_payments")
    .upsert({ business_id: businessId, stripe_account_id: account.id }, { onConflict: "business_id", ignoreDuplicates: true });
  if (error) throw new Error(`Could not save Stripe account: ${error.message}`);
  return (await getAccount(admin, businessId))!;
}

/**
 * An account made before the shop had a website: fill in the address it has now, if Stripe's form
 * is still empty there. Best effort — Stripe may no longer let the platform change it.
 */
async function prefillProfile(accountId: string, profile?: StripeProfile) {
  if (!profile?.url && !profile?.productDescription) return;
  try {
    const stripe = stripeClient();
    const a = await stripe.accounts.retrieve(accountId);
    if (a.details_submitted) return;
    const now: { url?: string | null; product_description?: string | null } = a.business_profile ?? {};
    const want: StripeProfile = {
      ...(profile.url && !now.url ? { url: profile.url } : {}),
      ...(profile.productDescription && !now.product_description && !now.url && !profile.url ? { productDescription: profile.productDescription } : {}),
    };
    if (want.url || want.productDescription) await stripe.accounts.update(accountId, profileParams(want));
  } catch (e) {
    console.error("stripe profile prefill skipped", e instanceof Error ? e.message : e);
  }
}

/** Client secret for the embedded onboarding component. */
export async function onboardingSession(accountId: string): Promise<string> {
  const s = await stripeClient().accountSessions.create({ account: accountId, components: { account_onboarding: { enabled: true } } });
  return s.client_secret;
}

/** Pulls the account's current state from Stripe (also updated by the account.updated webhook). */
export async function refreshAccount(admin: SupabaseClient, businessId: string): Promise<PaymentAccount | null> {
  const acct = await getAccount(admin, businessId);
  if (!acct) return null;
  const a = await stripeClient().accounts.retrieve(acct.accountId);
  await admin
    .from("business_payments")
    .update({ charges_enabled: !!a.charges_enabled, payouts_enabled: !!a.payouts_enabled, details_submitted: !!a.details_submitted, updated_at: new Date().toISOString() })
    .eq("business_id", businessId);
  return getAccount(admin, businessId);
}

/**
 * Creates a pending payment and its Stripe Checkout page on the business's account.
 * Returns the URL to send the customer to.
 */
export async function createCheckout(
  admin: SupabaseClient,
  input: Omit<CheckoutInput, "paymentId"> & { tableId?: string; recordId?: string },
): Promise<{ paymentId: string; url: string }> {
  const acct = await getAccount(admin, input.businessId);
  if (!acct?.chargesEnabled) throw new Error("Finish setting up payments first (Settings → Payments)");
  const { data: row, error } = await admin
    .from("payments")
    .insert({
      business_id: input.businessId, table_id: input.tableId ?? null, record_id: input.recordId ?? null, kind: input.kind,
      amount: input.amount, currency: input.currency.toUpperCase(), description: input.description,
      ...(input.kind === "subscription" ? { interval: input.interval ?? "month" } : {}),
    })
    .select("id")
    .single();
  if (error) throw new Error(`Could not record payment: ${error.message}`);
  const params = checkoutParams({ ...input, paymentId: row.id });
  const session = await stripeClient().checkout.sessions.create(params, { stripeAccount: acct.accountId, idempotencyKey: `checkout:${row.id}` });
  await admin.from("payments").update({ checkout_session_id: session.id, checkout_url: session.url }).eq("id", row.id);
  if (!session.url) throw new Error("Stripe didn’t return a payment page");
  return { paymentId: row.id, url: session.url };
}

/** Refunds a paid payment in full. Risky: callers must have the owner's confirmation. */
export async function refundPayment(admin: SupabaseClient, businessId: string, paymentId: string): Promise<void> {
  const { data: p } = await admin.from("payments").select("*").eq("business_id", businessId).eq("id", paymentId).maybeSingle();
  if (!p || p.status !== "paid" || !p.payment_intent_id) throw new Error("Only paid payments can be refunded");
  const acct = await getAccount(admin, businessId);
  await stripeClient().refunds.create({ payment_intent: p.payment_intent_id }, { stripeAccount: acct!.accountId, idempotencyKey: `refund:${paymentId}` });
  await admin.from("payments").update({ status: "refunded", refunded_at: new Date().toISOString() }).eq("id", paymentId);
}

/** Applies a verified Stripe webhook event. Idempotent: replays change nothing. */
export async function applyStripeEvent(admin: SupabaseClient, event: Stripe.Event): Promise<string> {
  // AI credit an owner bought from Tailor Waves (our own account, not a business's customer payment).
  if (event.type.startsWith("checkout.session.") && isCreditSession(event.data.object as Stripe.Checkout.Session)) {
    if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded") return "ignored";
    return (await grantCredit(admin, event.data.object as Stripe.Checkout.Session)) ? "ai credit" : "ai credit already handled";
  }
  const u = interpretEvent(event);
  if (!u) return "ignored";
  const now = new Date().toISOString();
  switch (u.kind) {
    case "account": {
      const { data: before } = await admin.from("business_payments").select("business_id, charges_enabled").eq("stripe_account_id", u.accountId).maybeSingle();
      await admin
        .from("business_payments")
        .update({ charges_enabled: u.chargesEnabled, payouts_enabled: u.payoutsEnabled, details_submitted: u.detailsSubmitted, updated_at: now })
        .eq("stripe_account_id", u.accountId);
      if (before && turnedOff(before.charges_enabled as boolean, u.chargesEnabled)) await alertConnectionBroken(admin, before.business_id as string, "stripe");
      return "account";
    }
    case "expired":
      await admin.from("payments").update({ status: "expired" }).eq("id", u.paymentId).eq("status", "pending");
      return "expired";
    case "refunded":
      await admin.from("payments").update({ status: "refunded", refunded_at: now }).eq("payment_intent_id", u.paymentIntent).neq("status", "refunded");
      return "refunded";
    case "renewed": {
      const parent = await subscriptionRow(admin, u.subscription);
      if (!parent) return "unknown subscription";
      // stripe_invoice_id is unique, so a replayed event adds nothing.
      const { error } = await admin.from("payments").upsert(
        {
          business_id: parent.business_id, table_id: parent.table_id, record_id: parent.record_id, kind: "subscription", parent_id: parent.id,
          amount: u.amount, currency: u.currency, description: parent.description, status: "paid", paid_at: now, stripe_invoice_id: u.invoiceId,
        },
        { onConflict: "stripe_invoice_id", ignoreDuplicates: true },
      );
      if (error) throw new Error(`Could not record renewal: ${error.message}`);
      await admin.from("payments").update({ subscription_status: "active", ...(u.periodEnd ? { current_period_end: u.periodEnd } : {}) }).eq("id", parent.id).or("subscription_status.is.null,subscription_status.neq.canceled");
      return "renewed";
    }
    case "subscription": {
      const parent = await subscriptionRow(admin, u.subscription);
      if (!parent) return "unknown subscription";
      // Once stopped it stays stopped (events can arrive out of order).
      if (parent.subscription_status === "canceled") return "already canceled";
      await admin
        .from("payments")
        .update({ subscription_status: u.status, ...(u.periodEnd ? { current_period_end: u.periodEnd } : {}), ...(u.canceledAt ? { canceled_at: u.canceledAt } : {}) })
        .eq("id", parent.id);
      return `subscription ${u.status}`;
    }
    case "paid": {
      const { data: p } = await admin
        .from("payments")
        .update({ status: "paid", paid_at: now, payment_intent_id: u.paymentIntent ?? null, subscription_id: u.subscription ?? null, ...(u.subscription ? { subscription_status: "active" } : {}) })
        .eq("id", u.paymentId)
        .eq("status", "pending")
        .select("*")
        .maybeSingle();
      if (p?.kind === "deposit" && p.record_id) await confirmDepositBooking(admin, p.business_id, p.table_id, p.record_id);
      // An invoice paid online gets its payment record (so its balance and status update).
      if (p?.kind === "payment") await (await import("./documents")).recordDocumentPayment(admin, p);
      return p ? "paid" : "already handled";
    }
  }
}

/** The recurring charge (its first payment row) a Stripe subscription belongs to. */
async function subscriptionRow(admin: SupabaseClient, subscription: string) {
  const { data } = await admin.from("payments").select("*").eq("subscription_id", subscription).is("parent_id", null).maybeSingle();
  return data as { id: string; business_id: string; table_id: string | null; record_id: string | null; description: string; subscription_status: string | null } | null;
}

/** Stops a recurring charge now (no further payments). Risky: callers must have the owner's confirmation. */
export async function cancelSubscription(admin: SupabaseClient, businessId: string, paymentId: string): Promise<void> {
  const { data: p } = await admin.from("payments").select("*").eq("business_id", businessId).eq("id", paymentId).maybeSingle();
  if (!p || p.kind !== "subscription" || !p.subscription_id || p.parent_id) throw new Error("That isn’t a recurring charge");
  if (p.subscription_status === "canceled") return;
  const acct = await getAccount(admin, businessId);
  await stripeClient().subscriptions.cancel(p.subscription_id, {}, { stripeAccount: acct!.accountId, idempotencyKey: `cancel:${paymentId}` });
  await admin.from("payments").update({ subscription_status: "canceled", canceled_at: new Date().toISOString() }).eq("id", paymentId);
}

/** A paid deposit confirms its held booking (if it is still held). */
async function confirmDepositBooking(admin: SupabaseClient, businessId: string, tableId: string, recordId: string) {
  const bp: Blueprint = await getCurrentBlueprint(admin, businessId);
  const sc = bp.scheduling;
  if (!sc || sc.bookings.table !== tableId) return;
  const backend = supabaseOwnerBackend(admin, businessId);
  const current = await admin.from("records").select("data").eq("business_id", businessId).eq("id", recordId).maybeSingle();
  const status = current.data?.data?.[sc.bookings.status];
  if (status !== sc.statuses.held) return; // cancelled meanwhile, or already confirmed
  await backend.updateRecord(tableId, recordId, {
    [sc.bookings.status]: optionFor(sc, "confirmed"),
    ...(sc.bookings.holdUntil ? { [sc.bookings.holdUntil]: null } : {}),
  });
}

export type { PaymentKind };
