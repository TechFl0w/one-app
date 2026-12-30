import { describe, expect, it } from "vitest";
import type Stripe from "stripe";
import { checkoutParams, depositAmount, fromMinor, interpretEvent, onboardingProblem, platformFee, subscriptionStatus, toMinor } from "./core";

describe("amounts", () => {
  it("converts to minor units, including zero-decimal currencies", () => {
    expect(toMinor(19.99, "CAD")).toBe(1999);
    expect(toMinor(0.1 + 0.2, "usd")).toBe(30);
    expect(toMinor(1500, "JPY")).toBe(1500);
    expect(fromMinor(1999, "CAD")).toBe(19.99);
  });

  it("computes deposits", () => {
    expect(depositAmount(55, { kind: "percent", value: 20 })).toBe(11);
    expect(depositAmount(48, { kind: "percent", value: 33 })).toBe(15.84);
    expect(depositAmount(10, { kind: "fixed", value: 25 })).toBe(10); // never above the price
    expect(depositAmount(null, { kind: "fixed", value: 25 })).toBe(25);
    expect(depositAmount(null, { kind: "percent", value: 20 })).toBeNull();
    expect(depositAmount(55, undefined)).toBeNull();
  });

  it("takes a platform fee only when configured, capped", () => {
    expect(platformFee(1000, 0)).toBeUndefined();
    expect(platformFee(1000, 2.5)).toBe(25);
    expect(platformFee(1000, 90)).toBe(200);
  });
});

describe("checkoutParams", () => {
  const now = new Date("2026-12-01T10:00:00Z");
  const base = { amount: 11, currency: "CAD", description: "Deposit: Gel manicure", paymentId: "p1", businessId: "b1", successUrl: "https://x/ok", cancelUrl: "https://x/no" };

  it("builds a deposit payment that expires no sooner than Stripe allows", () => {
    const p = checkoutParams({ ...base, kind: "deposit", expiresAt: new Date(now.getTime() + 15 * 60_000) }, now);
    expect(p).toMatchObject({
      mode: "payment",
      line_items: [{ quantity: 1, price_data: { currency: "cad", unit_amount: 1100, product_data: { name: "Deposit: Gel manicure" } } }],
      client_reference_id: "p1",
      metadata: { payment_id: "p1", business_id: "b1", kind: "deposit" },
      payment_intent_data: { metadata: { payment_id: "p1" } },
    });
    expect(p.expires_at).toBe(Math.floor((now.getTime() + 30.5 * 60_000) / 1000));
    expect(p.payment_intent_data).not.toHaveProperty("application_fee_amount");
  });

  it("builds a weekly subscription", () => {
    const p = checkoutParams({ ...base, amount: 250, kind: "subscription", interval: "week", description: "Chair rent" }, now);
    expect(p.mode).toBe("subscription");
    expect(p.line_items![0].price_data!.recurring).toEqual({ interval: "week" });
    expect(p.subscription_data?.metadata?.payment_id).toBe("p1");
    expect(p).not.toHaveProperty("payment_intent_data");
  });

  it("refuses amounts below Stripe's minimum", () => {
    expect(() => checkoutParams({ ...base, amount: 0.2, kind: "payment" }, now)).toThrow(/too small/);
  });
});

describe("interpretEvent", () => {
  const ev = (type: string, object: unknown) => ({ type, data: { object } }) as unknown as Stripe.Event;
  it("maps the events we care about", () => {
    expect(interpretEvent(ev("checkout.session.completed", { id: "cs_1", payment_status: "paid", metadata: { payment_id: "p1" }, payment_intent: "pi_1", subscription: null }))).toEqual({
      kind: "paid", paymentId: "p1", sessionId: "cs_1", paymentIntent: "pi_1", subscription: undefined,
    });
    expect(interpretEvent(ev("checkout.session.completed", { id: "cs_1", payment_status: "unpaid", metadata: { payment_id: "p1" } }))).toBeNull();
    expect(interpretEvent(ev("checkout.session.expired", { client_reference_id: "p2", metadata: {} }))).toEqual({ kind: "expired", paymentId: "p2" });
    expect(interpretEvent(ev("charge.refunded", { refunded: true, payment_intent: "pi_9" }))).toEqual({ kind: "refunded", paymentIntent: "pi_9" });
    expect(interpretEvent(ev("account.updated", { id: "acct_1", charges_enabled: true, payouts_enabled: false, details_submitted: true }))).toMatchObject({ kind: "account", chargesEnabled: true });
    expect(interpretEvent(ev("invoice.paid", {}))).toBeNull();
  });

  it("follows recurring charges after their first payment", () => {
    const at = (iso: string) => Date.parse(iso) / 1000;
    const inv = { id: "in_2", billing_reason: "subscription_cycle", amount_paid: 25000, currency: "cad", parent: { subscription_details: { subscription: "sub_1" } }, lines: { data: [{ period: { end: at("2026-12-07T00:00:00Z") } }] } };
    expect(interpretEvent(ev("invoice.paid", inv))).toEqual({ kind: "renewed", subscription: "sub_1", invoiceId: "in_2", amount: 250, currency: "CAD", periodEnd: "2026-12-07T00:00:00.000Z" });
    // Older API versions put the subscription on the invoice itself.
    expect(interpretEvent(ev("invoice.paid", { ...inv, parent: null, subscription: "sub_1" }))).toMatchObject({ kind: "renewed", subscription: "sub_1" });
    // The first payment comes from the checkout session, so its invoice is skipped.
    expect(interpretEvent(ev("invoice.paid", { ...inv, billing_reason: "subscription_create" }))).toBeNull();
    expect(interpretEvent(ev("invoice.payment_failed", inv))).toEqual({ kind: "subscription", subscription: "sub_1", status: "past_due" });
    const sub = { id: "sub_1", status: "active", items: { data: [{ current_period_end: at("2026-12-07T00:00:00Z") }] } };
    expect(interpretEvent(ev("customer.subscription.updated", sub))).toEqual({ kind: "subscription", subscription: "sub_1", status: "active", periodEnd: "2026-12-07T00:00:00.000Z" });
    expect(interpretEvent({ ...ev("customer.subscription.deleted", { ...sub, status: "canceled", canceled_at: at("2026-11-30T10:00:00Z") }), created: 0 } as Stripe.Event)).toMatchObject({ kind: "subscription", status: "canceled", canceledAt: "2026-11-30T10:00:00.000Z" });
    expect(subscriptionStatus("trialing")).toBe("active");
    expect(subscriptionStatus("unpaid")).toBe("past_due");
    expect(subscriptionStatus("incomplete_expired")).toBe("canceled");
  });
});

describe("onboardingProblem", () => {
  const stripeErr = (type: string, message: string) => Object.assign(new Error(message), { type, name: type });

  it("blames our own Stripe setup when Connect isn't ready on the platform account", () => {
    const p = onboardingProblem(stripeErr("StripeInvalidRequestError", "You can only create new accounts if you've signed up for Connect, which you can do at https://dashboard.stripe.com/connect."));
    expect(p.ours).toBe(true);
    expect(p.message).toMatch(/Tailor Waves’ own Stripe setup/);
    expect(p.detail).toMatch(/signed up for Connect/);
    expect(onboardingProblem(stripeErr("StripeInvalidRequestError", "Please review the responsibilities of managing losses for connected accounts at https://dashboard.stripe.com/settings/connect/platform-profile.")).ours).toBe(true);
    expect(onboardingProblem(stripeErr("StripeAuthenticationError", "Invalid API Key provided: sk_live_****")).ours).toBe(true);
    expect(onboardingProblem(stripeErr("StripePermissionError", "The provided key does not have access")).ours).toBe(true);
    // The saved account isn't on this Stripe account (made with test keys, say): ours, and no request id shown.
    const gone = onboardingProblem(stripeErr("StripeInvalidRequestError", "[req_JV0l0Qxg7ZpxJX] No such account: acct_123"));
    expect(gone.ours).toBe(true);
    expect(gone.detail).toBe("No such account: acct_123");
  });

  it("passes on Stripe's reason when it is about the shop's own details", () => {
    const p = onboardingProblem(stripeErr("StripeInvalidRequestError", "Invalid email address: owner@"));
    expect(p.ours).toBe(false);
    expect(p.message).toBe("Stripe couldn’t start setup: Invalid email address: owner@");
  });

  it("asks to try again when Stripe doesn't answer", () => {
    expect(onboardingProblem(stripeErr("StripeConnectionError", "socket hang up")).message).toMatch(/try again in a minute/);
    expect(onboardingProblem(stripeErr("StripeAPIError", "Something went wrong")).ours).toBe(true);
  });

  it("keeps our own plain messages and hides anything else", () => {
    expect(onboardingProblem(new Error("Only owners and admins can set up payments"))).toEqual({ ours: false, message: "Only owners and admins can set up payments" });
    const odd = onboardingProblem(new Error('{"code":"PGRST116","details":"<html>"}'));
    expect(odd.ours).toBe(true);
    expect(odd.message).toMatch(/Couldn’t start Stripe setup/);
    expect(onboardingProblem("boom").ours).toBe(true);
  });
});
