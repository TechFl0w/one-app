import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { grantCredit, isCreditSession, creditFor } = await import("./aiCredit");
const { applyStripeEvent } = await import("./payments");

/** A stand-in for the service-role client: ai_credits rows, unique by stripe_session_id. */
function fakeAdmin() {
  const credits: Record<string, unknown>[] = [];
  const touched: string[] = [];
  const admin = {
    from(table: string) {
      touched.push(table);
      return {
        upsert(row: Record<string, unknown>) {
          const dupe = credits.some((c) => c.stripe_session_id === row.stripe_session_id);
          if (!dupe) credits.push(row);
          return { select: async () => ({ data: dupe ? [] : [{ id: "x" }], error: null }) };
        },
      };
    },
  };
  return { admin: admin as never, credits, touched };
}

const session = (over: Record<string, unknown> = {}) =>
  ({ id: "cs_test_123456789", payment_status: "paid", metadata: { kind: "ai_credit", business_id: "b1", credit_usd: "25" }, ...over }) as never;

describe("buying AI credit", () => {
  it("a paid session adds its credit once, however often it's reported", async () => {
    const { admin, credits } = fakeAdmin();
    expect(await grantCredit(admin, session())).toBe(25);
    expect(await grantCredit(admin, session())).toBe(0);
    expect(credits).toEqual([{ business_id: "b1", amount_usd: 25, note: "Bought", stripe_session_id: "cs_test_123456789" }]);
  });

  it("nothing for unpaid sessions, other businesses, or customer payments", async () => {
    const { admin, credits } = fakeAdmin();
    expect(await grantCredit(admin, session({ payment_status: "unpaid" }))).toBe(0);
    expect(await grantCredit(admin, session(), "b2")).toBe(0);
    expect(await grantCredit(admin, session({ metadata: { payment_id: "p1" } }))).toBe(0);
    expect(credits).toEqual([]);
    expect(isCreditSession({ metadata: { payment_id: "p1" } } as never)).toBe(false);
  });

  it("the Stripe webhook routes credit sessions to credit, never to customer payments", async () => {
    const { admin, credits, touched } = fakeAdmin();
    expect(await applyStripeEvent(admin, { type: "checkout.session.completed", data: { object: session() } } as never)).toBe("ai credit");
    expect(await applyStripeEvent(admin, { type: "checkout.session.completed", data: { object: session() } } as never)).toBe("ai credit already handled");
    expect(await applyStripeEvent(admin, { type: "checkout.session.expired", data: { object: session() } } as never)).toBe("ignored");
    expect(credits).toHaveLength(1);
    expect(touched).not.toContain("payments");
  });

  it("a pack buys its price in AI cost divided by the markup, rounded down to the cent", () => {
    expect(creditFor(10, 1)).toBe(10);
    expect(creditFor(25, 2)).toBe(12.5);
    expect(creditFor(10, 3)).toBe(3.33);
    expect(creditFor(50, 0.5)).toBe(50);
  });
});
