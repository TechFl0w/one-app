import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const retrieve = vi.fn();
vi.mock("./payments", () => ({ applyStripeEvent: vi.fn(async () => "connect event"), stripeClient: () => ({ subscriptions: { retrieve } }) }));
vi.mock("./connectionAlerts", () => ({ alertConnectionBroken: vi.fn(async () => {}) }));
const { handleStripeEvent } = await import("./stripeWebhook");
const { interpretBillingEvent } = await import("@/billing/stripeEvents");
const { applyStripeEvent } = await import("./payments");

type Row = Record<string, unknown>;
/** In-memory tables with just the query shapes the webhook uses. */
function fakeAdmin(seed: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = { stripe_events: [], subscriptions: [], notifications: [], business_payments: [], ...seed };
  const keyOf: Record<string, string> = { stripe_events: "id", subscriptions: "business_id", notifications: "key", business_payments: "stripe_account_id" };
  const admin = {
    from(table: string) {
      const rows = (tables[table] ??= []);
      const filters: [string, unknown][] = [];
      const match = () => rows.filter((r) => filters.every(([k, v]) => r[k] === v));
      const chain = {
        eq(k: string, v: unknown) {
          filters.push([k, v]);
          return chain;
        },
        select: () => chain,
        maybeSingle: async () => ({ data: match()[0] ?? null, error: null }),
      };
      return {
        select: () => chain,
        upsert: async (row: Row, opts: { ignoreDuplicates?: boolean } = {}) => {
          const key = keyOf[table];
          const existing = rows.find((r) => r[key] === row[key]);
          if (existing && !opts.ignoreDuplicates) Object.assign(existing, row);
          if (!existing) rows.push({ ...row });
          return { error: null };
        },
        update: (patch: Row) => {
          const upd = {
            eq(k: string, v: unknown) {
              filters.push([k, v]);
              return upd;
            },
            select: () => ({
              maybeSingle: async () => {
                const hit = match();
                hit.forEach((r) => Object.assign(r, patch));
                return { data: hit[0] ?? null, error: null };
              },
            }),
          };
          return upd;
        },
      };
    },
  };
  return { admin: admin as never, tables };
}

const BIZ = "11111111-1111-4111-8111-111111111111";
let n = 0;
const ev = (type: string, object: Row, over: Row = {}) => ({ id: `evt_${++n}`, type, livemode: false, created: 1_800_000_000 + n, data: { object }, ...over }) as never;
const sub = (over: Row = {}) => ({
  object: "subscription",
  id: "sub_1",
  customer: "cus_1",
  status: "active",
  metadata: { kind: "one_plan", business_id: BIZ, plan: "pro" },
  items: { data: [{ price: { lookup_key: "one_pro_monthly" }, current_period_end: 1_802_000_000 }] },
  cancel_at_period_end: false,
  trial_end: null,
  ...over,
});

describe("Stripe webhook", () => {
  it("writes our plan subscriptions onto the business, once per event", async () => {
    const { admin, tables } = fakeAdmin();
    const e = ev("customer.subscription.updated", sub());
    expect(await handleStripeEvent(admin, e, false)).toEqual({ status: 200, result: "subscription active" });
    expect(tables.subscriptions[0]).toMatchObject({ business_id: BIZ, status: "active", plan: "pro", stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1" });
    expect(await handleStripeEvent(admin, e, false)).toEqual({ status: 200, result: "duplicate" });
    expect(tables.stripe_events).toHaveLength(1);
  });

  it("reads add-ons from the subscription's other lines, wherever the plan line sits", async () => {
    const { admin, tables } = fakeAdmin();
    const items = { data: [{ price: { lookup_key: "one_ai_apps_monthly" }, current_period_end: 1_802_000_000 }, { price: { lookup_key: "one_starter_monthly" }, current_period_end: 1_802_000_000 }] };
    await handleStripeEvent(admin, ev("customer.subscription.updated", sub({ items })), false);
    expect(tables.subscriptions[0]).toMatchObject({ plan: "starter", addons: ["ai_apps"] });
    await handleStripeEvent(admin, ev("customer.subscription.updated", sub()), false);
    expect(tables.subscriptions[0]).toMatchObject({ plan: "pro", addons: [] });
  });

  it("refuses events from the other mode", async () => {
    const { admin, tables } = fakeAdmin();
    expect(await handleStripeEvent(admin, ev("customer.subscription.updated", sub(), { livemode: true }), false)).toEqual({ status: 400, result: "wrong mode" });
    expect(tables.subscriptions).toHaveLength(0);
  });

  it("never lets an older event or an old subscription undo a newer state", async () => {
    const { admin, tables } = fakeAdmin();
    const later = ev("customer.subscription.updated", sub({ status: "active" }));
    const earlier = ev("customer.subscription.updated", sub({ status: "incomplete" }), { created: 1_000 });
    await handleStripeEvent(admin, later, false);
    expect((await handleStripeEvent(admin, earlier, false)).result).toBe("stale");
    expect((await handleStripeEvent(admin, ev("customer.subscription.deleted", sub({ id: "sub_old" })), false)).result).toBe("old subscription");
    expect(tables.subscriptions[0].status).toBe("active");
    await handleStripeEvent(admin, ev("customer.subscription.deleted", sub()), false);
    expect(tables.subscriptions[0].status).toBe("canceled");
  });

  it("refuses a subscription whose customer isn't the business's", async () => {
    const { admin, tables } = fakeAdmin({ subscriptions: [{ business_id: BIZ, status: "active", stripe_customer_id: "cus_real" }] });
    expect((await handleStripeEvent(admin, ev("customer.subscription.updated", sub({ customer: "cus_other", status: "canceled" })), false)).result).toBe("customer mismatch");
    expect(tables.subscriptions[0].status).toBe("active");
  });

  it("checkout fetches the subscription; a failed payment notifies the owner", async () => {
    const { admin, tables } = fakeAdmin();
    retrieve.mockResolvedValueOnce(sub({ status: "trialing", trial_end: 1_801_000_000 }));
    const done = ev("checkout.session.completed", { object: "checkout.session", subscription: "sub_1", customer: "cus_1", metadata: { kind: "one_plan", business_id: BIZ } });
    expect((await handleStripeEvent(admin, done, false)).result).toBe("subscription trialing");
    const failed = ev("invoice.payment_failed", { object: "invoice", id: "in_1", customer: "cus_1", next_payment_attempt: 1_801_500_000, parent: { subscription_details: { metadata: { kind: "one_plan" } } } });
    expect((await handleStripeEvent(admin, failed, false)).result).toBe("payment failed noted");
    expect(tables.notifications[0]).toMatchObject({ business_id: BIZ, key: "billing-failed:in_1", link: { page: "billing" } });
  });

  it("leaves Connect events (a business's own customers) to the payments code", async () => {
    const { admin } = fakeAdmin();
    expect((await handleStripeEvent(admin, ev("customer.subscription.updated", sub(), { account: "acct_1" }), false)).result).toBe("connect event");
    expect((await handleStripeEvent(admin, ev("customer.subscription.updated", sub({ metadata: {} })), false)).result).toBe("connect event");
    expect(applyStripeEvent).toHaveBeenCalledTimes(2);
  });

  it("turns payments off when a business disconnects its Stripe account", async () => {
    const { admin, tables } = fakeAdmin({ business_payments: [{ business_id: BIZ, stripe_account_id: "acct_9", charges_enabled: true }] });
    expect((await handleStripeEvent(admin, ev("account.application.deauthorized", { object: "application" }, { account: "acct_9" }), false)).result).toBe("account disconnected");
    expect(tables.business_payments[0].charges_enabled).toBe(false);
  });

  it("ignores metadata business ids that aren't ids", () => {
    const u = interpretBillingEvent(ev("customer.subscription.updated", sub({ metadata: { kind: "one_plan", business_id: "x' or 1=1" } })));
    expect(u).toMatchObject({ kind: "subscription", businessId: null });
  });
});
