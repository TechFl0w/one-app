/**
 * Control center › Pricing against a fake Stripe: a price change makes a new price under the same
 * lookup key, archives the old one, and moves current subscribers only when asked.
 */
import { describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";

vi.mock("server-only", () => ({}));
vi.mock("./control", () => ({ requirePlatformAdmin: async () => ({ userId: "user_1", email: "admin@example.com" }) }));
vi.mock("./billingStripe", () => ({ clearPriceCache: vi.fn() }));
vi.mock("./payments", () => ({ stripeClient: vi.fn() }));
vi.mock("@/lib/log", () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { catalogItem } from "@/billing/catalog";
import { applyPrice } from "./stripeCatalog";

type P = { id: string; product: string; unit_amount: number; currency: string; recurring: { interval: string }; lookup_key: string | null; active: boolean };

function fakeStripe(seed: P[] = [], subs: { id: string; status: string; items: { id: string; price: string }[] }[] = []) {
  const prices = [...seed];
  let n = 0;
  const calls = { moved: [] as { item: string; price: string; proration: unknown }[], portal: [] as unknown[], products: 0 };
  async function* listSubs(params: { price: string }) {
    for (const s of subs) if (s.items.some((i) => i.price === params.price)) yield { id: s.id, status: s.status, items: { data: s.items.map((i) => ({ id: i.id, price: { id: i.price } })) } };
  }
  const stripe = {
    prices: {
      list: async (q: { lookup_keys: string[]; active?: boolean }) => ({ data: prices.filter((p) => p.lookup_key && q.lookup_keys.includes(p.lookup_key) && (q.active === undefined || p.active === q.active)) }),
      create: async (q: { product: string; unit_amount: number; currency: string; lookup_key: string; transfer_lookup_key: boolean }) => {
        if (prices.some((p) => p.lookup_key === q.lookup_key) && !q.transfer_lookup_key) throw new Error("lookup key in use");
        for (const p of prices) if (p.lookup_key === q.lookup_key) p.lookup_key = null;
        const p: P = { id: `price_new_${++n}`, product: q.product, unit_amount: q.unit_amount, currency: q.currency, recurring: { interval: "month" }, lookup_key: q.lookup_key, active: true };
        prices.push(p);
        return p;
      },
      update: async (id: string, q: { active: boolean }) => Object.assign(prices.find((p) => p.id === id)!, q),
    },
    products: { create: async () => ({ id: `prod_${++calls.products}` }) },
    subscriptions: { list: (q: { price: string }) => listSubs(q) },
    subscriptionItems: { update: async (item: string, q: { price: string; proration_behavior: unknown }) => calls.moved.push({ item, price: q.price, proration: q.proration_behavior }) },
    billingPortal: {
      configurations: {
        list: async () => ({ data: [] }),
        create: async (q: unknown) => calls.portal.push(q),
        update: async (_id: string, q: unknown) => calls.portal.push(q),
      },
    },
  };
  return { stripe: stripe as unknown as Stripe, prices, calls };
}

const pro = catalogItem("one_pro_monthly")!;
const old: P = { id: "price_old", product: "prod_pro", unit_amount: 9900, currency: "cad", recurring: { interval: "month" }, lookup_key: "one_pro_monthly", active: true };
const starter: P = { id: "price_starter", product: "prod_starter", unit_amount: 4900, currency: "cad", recurring: { interval: "month" }, lookup_key: "one_starter_monthly", active: true };

describe("setting a price", () => {
  it("creates the product and first price when there is none", async () => {
    const f = fakeStripe();
    const r = await applyPrice(f.stripe, pro, 9900, false);
    expect(r.ok).toBe(true);
    expect(f.calls.products).toBe(1);
    expect(f.prices).toMatchObject([{ unit_amount: 9900, lookup_key: "one_pro_monthly", active: true, product: "prod_1" }]);
  });

  it("does nothing when the amount is the same", async () => {
    const f = fakeStripe([{ ...old }]);
    const r = await applyPrice(f.stripe, pro, 9900, false);
    expect(r.ok && r.message).toMatch(/already/);
    expect(f.prices).toHaveLength(1);
  });

  it("moves the lookup key to a new price, archives the old one, and leaves subscribers alone", async () => {
    const f = fakeStripe([{ ...old }, { ...starter }], [{ id: "sub_1", status: "active", items: [{ id: "si_1", price: "price_old" }] }]);
    const r = await applyPrice(f.stripe, pro, 11900, false);
    const fresh = f.prices.find((p) => p.lookup_key === "one_pro_monthly")!;
    expect(fresh).toMatchObject({ unit_amount: 11900, product: "prod_pro", active: true });
    expect(f.prices.find((p) => p.id === "price_old")).toMatchObject({ active: false, lookup_key: null });
    expect(f.calls.moved).toEqual([]);
    expect(r.ok && r.message).toMatch(/stay on/);
    // The portal's plan switcher now offers the new Pro price beside Starter.
    expect(JSON.stringify(f.calls.portal)).toContain(fresh.id);
    expect(JSON.stringify(f.calls.portal)).not.toContain("price_old");
  });

  it("moves current subscribers when asked, from their next bill", async () => {
    const f = fakeStripe([{ ...old }], [
      { id: "sub_1", status: "active", items: [{ id: "si_1", price: "price_old" }, { id: "si_addon", price: "price_addon" }] },
      { id: "sub_2", status: "canceled", items: [{ id: "si_2", price: "price_old" }] },
      { id: "sub_3", status: "trialing", items: [{ id: "si_3", price: "price_old" }] },
    ]);
    const r = await applyPrice(f.stripe, pro, 11900, true);
    const fresh = f.prices.find((p) => p.lookup_key === "one_pro_monthly")!;
    expect(f.calls.moved).toEqual([
      { item: "si_1", price: fresh.id, proration: "none" },
      { item: "si_3", price: fresh.id, proration: "none" },
    ]);
    expect(r.ok && r.message).toMatch(/2 current subscribers moved/);
  });
});
