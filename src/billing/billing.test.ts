import { describe, expect, it } from "vitest";
import { aiAllowance } from "./allowance";
import { CATALOG, catalogItem, parseAmount, priceChange, pricingWritable } from "./catalog";
import { entitlementsFor, type SubscriptionRow } from "./entitlements";
import { addonForLookupKey, billingEnabled, cleanAddons, planForLookupKey, PLANS } from "./plans";

const now = new Date("2026-12-09T12:00:00Z");
const row = (r: Partial<SubscriptionRow>): SubscriptionRow => ({ status: "trial", plan: null, trial_end: null, current_period_end: null, cancel_at_period_end: false, ...r });
const on = { enabled: true, now, env: {} };

describe("entitlements", () => {
  it("allows everything when billing is off", () => {
    const e = entitlementsFor(row({ status: "canceled" }), { enabled: false, now });
    expect(e).toMatchObject({ standing: "off", readOnly: false, seats: null, aiMonthlyUsd: null, customDomain: true, whatsapp: true });
  });

  it("gives the trial until it ends, then read-only — never less data, just no changes", () => {
    expect(entitlementsFor(null, on)).toMatchObject({ standing: "trial", readOnly: false, seats: 3, whatsapp: false });
    expect(entitlementsFor(row({ trial_end: "2026-12-20T00:00:00Z" }), on)).toMatchObject({ standing: "trial", readOnly: false });
    const ended = entitlementsFor(row({ trial_end: "2026-12-01T00:00:00Z" }), on);
    expect(ended).toMatchObject({ standing: "ended", readOnly: true });
    expect(ended.message).toMatch(/nothing has been deleted/);
  });

  it("gives a paid plan its limits, keeps past-due writable with a warning", () => {
    expect(entitlementsFor(row({ status: "active", plan: "pro" }), on)).toMatchObject({ standing: "active", plan: "pro", seats: 10, whatsapp: true, readOnly: false, message: null });
    expect(entitlementsFor(row({ status: "trialing", plan: "starter" }), on)).toMatchObject({ standing: "active", seats: 2 });
    const due = entitlementsFor(row({ status: "past_due", plan: "pro" }), on);
    expect(due).toMatchObject({ standing: "past_due", readOnly: false });
    expect(due.message).toMatch(/payment/);
    expect(entitlementsFor(row({ status: "active", plan: "pro", cancel_at_period_end: true, current_period_end: "2027-01-09T00:00:00Z" }), on).message).toBe("Your plan stops on 2027-01-09.");
  });

  it("is read-only once Stripe gives up or the plan is cancelled", () => {
    for (const status of ["unpaid", "canceled", "incomplete_expired", "paused", "something_new"]) {
      expect(entitlementsFor(row({ status, plan: "pro" }), on).readOnly).toBe(true);
    }
    expect(entitlementsFor(row({ status: "incomplete", trial_end: "2026-12-20T00:00:00Z" }), on).readOnly).toBe(false);
    expect(entitlementsFor(row({ status: "incomplete" }), on).readOnly).toBe(true);
  });

  it("AI apps: off without billing limits nobody, on in the trial and Pro, an add-on on Starter", () => {
    expect(entitlementsFor(row({ status: "canceled" }), { enabled: false, now }).aiApps).toBe(true);
    expect(entitlementsFor(null, on).aiApps).toBe(true);
    expect(entitlementsFor(row({ status: "active", plan: "pro" }), on).aiApps).toBe(true);
    expect(entitlementsFor(row({ status: "active", plan: "starter" }), on)).toMatchObject({ aiApps: false, addons: [] });
    expect(entitlementsFor(row({ status: "active", plan: "starter", addons: ["ai_apps", "nope"] }), on)).toMatchObject({ aiApps: true, addons: ["ai_apps"] });
    expect(entitlementsFor(row({ status: "past_due", plan: "starter", addons: ["ai_apps"] }), on).aiApps).toBe(true);
    // The add-on doesn't change the plan's other limits.
    expect(entitlementsFor(row({ status: "active", plan: "starter", addons: ["ai_apps"] }), on)).toMatchObject({ seats: PLANS.starter.seats, whatsapp: false });
  });

  it("own local number: in Pro, an add-on on Starter, not in the trial", () => {
    expect(entitlementsFor(row({ status: "active", plan: "pro" }), on).whatsapp).toBe(true);
    expect(entitlementsFor(row({ status: "active", plan: "starter" }), on).whatsapp).toBe(false);
    expect(entitlementsFor(row({ status: "active", plan: "starter", addons: ["local_number"] }), on)).toMatchObject({ whatsapp: true, aiApps: false, addons: ["local_number"] });
    expect(entitlementsFor(null, on).whatsapp).toBe(false);
  });

  it("treats an unknown plan id as the smallest plan", () => {
    expect(entitlementsFor(row({ status: "active", plan: "gold" }), on)).toMatchObject({ plan: "starter", seats: PLANS.starter.seats });
  });
});

describe("plans", () => {
  it("finds plans by Stripe lookup key and needs both the switch and Stripe", () => {
    expect(planForLookupKey("one_pro_monthly")).toBe("pro");
    expect(planForLookupKey("other")).toBeNull();
    expect(addonForLookupKey("one_ai_apps_monthly")).toBe("ai_apps");
    expect(addonForLookupKey("one_pro_monthly")).toBeNull();
    expect(addonForLookupKey("one_local_number_monthly")).toBe("local_number");
    expect(cleanAddons(["ai_apps", "ai_apps", 3, null])).toEqual(["ai_apps"]);
    expect(cleanAddons(null)).toEqual([]);
    expect(billingEnabled({ ONE_BILLING: "on", STRIPE_SECRET_KEY: "sk_test_x" })).toBe(true);
    expect(billingEnabled({ ONE_BILLING: "on" })).toBe(false);
    expect(billingEnabled({ STRIPE_SECRET_KEY: "sk_test_x" })).toBe(false);
  });
});

describe("AI allowance", () => {
  const u = (at: string, cost: number) => ({ at, cost });

  it("billing off: the free amount once, plus credit", () => {
    expect(aiAllowance({ usage: [u("2026-10-01T00:00:00Z", 3), u("2026-12-01T00:00:00Z", 4)], credits: 10, monthly: null, legacyFree: 5, now })).toEqual({ total: 15, used: 7, left: 8 });
  });

  it("monthly amount resets each month; credit only pays for what went beyond it", () => {
    const usage = [u("2026-10-05T00:00:00Z", 8), u("2026-11-05T00:00:00Z", 3), u("2026-12-02T00:00:00Z", 4)];
    // October went 3 over the 5 included: 3 of the 10 credit spent. November stayed within.
    expect(aiAllowance({ usage, credits: 10, monthly: 5, legacyFree: 5, now })).toEqual({ total: 12, used: 4, left: 8 });
  });

  it("never goes below zero", () => {
    expect(aiAllowance({ usage: [u("2026-11-05T00:00:00Z", 50), u("2026-12-02T00:00:00Z", 9)], credits: 10, monthly: 5, legacyFree: 5, now })).toEqual({ total: 5, used: 9, left: 0 });
  });
});

describe("price catalog", () => {

  it("lists every plan and add-on by its lookup key, with a starting price", () => {
    expect(CATALOG.map((i) => i.lookupKey)).toEqual(["one_starter_monthly", "one_pro_monthly", "one_ai_apps_monthly", "one_local_number_monthly"]);
    expect(CATALOG.map((i) => i.defaultCents)).toEqual([4900, 9900, 1900, 1000]);
    expect(catalogItem("one_pro_monthly")?.kind).toBe("plan");
    expect(catalogItem("something_else")).toBeNull();
  });

  it("reads amounts the way people type them", () => {
    expect(parseAmount("49")).toBe(4900);
    expect(parseAmount("$59.5")).toBe(5950);
    expect(parseAmount("1,049.00")).toBe(104900);
    expect(parseAmount("0.50")).toBeNull();
    expect(parseAmount("-5")).toBeNull();
    expect(parseAmount("49.999")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
  });

  it("knows when a price changes", () => {
    expect(priceChange(null, 4900)).toBe("new");
    expect(priceChange({ cents: 4900, currency: "cad", interval: "month" }, 4900)).toBe("same");
    expect(priceChange({ cents: 4900, currency: "cad", interval: "month" }, 5900)).toBe("change");
    expect(priceChange({ cents: 4900, currency: "usd", interval: "month" }, 4900)).toBe("change");
  });

  it("only lets live prices change when switched on", () => {
    expect(pricingWritable({})).toBe(false);
    expect(pricingWritable({ STRIPE_SECRET_KEY: "sk_test_x" })).toBe(true);
    expect(pricingWritable({ STRIPE_SECRET_KEY: "sk_live_x" })).toBe(false);
    expect(pricingWritable({ STRIPE_SECRET_KEY: "sk_live_x", ONE_PRICING_LIVE: "on" })).toBe(true);
  });
});
