import { describe, expect, it } from "vitest";
import { buildOverview, type AiDailyRow, type OverviewInput } from "./controlOverview";

const now = new Date("2026-12-12T15:00:00Z");
const ai = (day: string, businessId: string, cost: number, extra: Partial<AiDailyRow> = {}): AiDailyRow => ({
  day, businessId, model: "claude-opus-5-5", customer: false, turns: 1, inputTokens: 100, outputTokens: 50, cacheReadTokens: 300, cacheWriteTokens: 100, cost, ...extra,
});
const base = (patch: Partial<OverviewInput> = {}): OverviewInput => ({
  now,
  days: 7,
  businesses: [
    { id: "a", name: "Salon A", type: "salon", createdAt: "2026-12-10T10:00:00Z" },
    { id: "b", name: "Garage B", type: "garage", createdAt: "2026-11-01T10:00:00Z" },
    { id: "c", name: "Salon C", type: "salon", createdAt: "2026-12-02T10:00:00Z" },
  ],
  plans: new Map([["a", { plan: "starter", status: "active" }], ["b", { plan: null, status: "trialing" }], ["c", { plan: "pro", status: "past_due" }]]),
  aiMonthlyFor: () => 10,
  aiDaily: [],
  aiMonthly: [],
  credits: [],
  creditMarkup: 1.5,
  legacyFree: 5,
  ...patch,
});

describe("control overview", () => {
  it("counts businesses and plans for the period and the one before", () => {
    const o = buildOverview(base());
    expect(o.businesses).toMatchObject({ total: 3, new: 1, newPrev: 1 });
    expect(o.businesses.byType[0]).toEqual({ type: "salon", total: 2, new: 1 });
    expect(o.plans).toMatchObject({ paying: 1, trial: 1, pastDue: 1, canceled: 0, none: 0, byPlan: [{ plan: "starter", count: 1 }] });
  });

  it("sums AI spend per day (owner vs customers), per model, and against the period before", () => {
    const o = buildOverview(base({
      aiDaily: [
        ai("2026-12-12", "a", 2),
        ai("2026-12-12", "a", 0.5, { customer: true }),
        ai("2026-12-06", "b", 1, { model: "claude-haiku-5-5", turns: 4 }),
        ai("2026-12-05", "b", 3), // the period before (7 days: Dec 6–12)
      ],
    }));
    expect(o.ai).toMatchObject({ cost: 3.5, costPrev: 3, turns: 6, turnsPrev: 1, ownerCost: 3, customerCost: 0.5 });
    expect(o.ai.daily).toHaveLength(7);
    expect(o.ai.daily[0]).toEqual({ day: "2026-12-06", owner: 1, customer: 0 });
    expect(o.ai.daily[6]).toEqual({ day: "2026-12-12", owner: 2, customer: 0.5 });
    expect(o.ai.byModel.map((m) => [m.model, m.cost, m.turns])).toEqual([["claude-opus-5-5", 2.5, 2], ["claude-haiku-5-5", 1, 4]]);
    expect(o.ai.cacheHit).toBeCloseTo(0.6);
    expect(o.businesses.active).toBe(2);
    expect(o.ai.top.map((t) => [t.id, t.cost, t.customerCost])).toEqual([["a", 2.5, 0.5], ["b", 1, 0]]);
  });

  it("finds businesses out of credit or running low this month, counting credit", () => {
    const o = buildOverview(base({
      aiMonthly: [
        { businessId: "a", month: "2026-12-01", cost: 10 },
        { businessId: "b", month: "2026-12-01", cost: 9 },
        { businessId: "c", month: "2026-12-01", cost: 9 },
      ],
      credits: [{ businessId: "c", amount: 25, bought: true, createdAt: "2026-12-11T00:00:00Z" }],
    }));
    expect(o.ai.outOfCredit.map((e) => e.id)).toEqual(["a"]);
    expect(o.ai.runningLow.map((e) => [e.id, e.left])).toEqual([["b", 1]]);
  });

  it("splits credit bought (revenue at the markup) from credit the team granted", () => {
    const o = buildOverview(base({
      credits: [
        { businessId: "a", amount: 25, bought: true, createdAt: "2026-12-11T00:00:00Z" },
        { businessId: "a", amount: 10, bought: true, createdAt: "2026-10-01T00:00:00Z" },
        { businessId: "b", amount: 5, bought: false, createdAt: "2026-12-09T00:00:00Z" },
      ],
    }));
    expect(o.credits).toEqual({ boughtCount: 1, bought: 25, revenue: 37.5, granted: 5, boughtAllTime: 35, revenueAllTime: 52.5 });
  });
});
