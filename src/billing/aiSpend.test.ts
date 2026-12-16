import { describe, expect, it } from "vitest";
import { monthRange, spendByBusiness, spendByModel, tokensText, usageBreakdown, usd, type SpendRow, type UsageRow } from "./aiSpend";

const now = new Date("2026-12-15T18:00:00Z");

describe("monthRange", () => {
  it("defaults to the current UTC month", () => {
    const r = monthRange(undefined, now);
    expect(r).toMatchObject({ month: "2026-12", previous: "2026-11", next: null, current: true });
    expect(r.start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(r.end.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("takes a past month and links to the next", () => {
    expect(monthRange("2026-01", now)).toMatchObject({ month: "2026-01", previous: "2025-12", next: "2026-02", current: false });
  });

  it("ignores text that isn't a month", () => {
    expect(monthRange("2026-13", now).month).toBe("2026-12");
    expect(monthRange("drop table", now).month).toBe("2026-12");
  });
});

describe("platform spend", () => {
  const row = (b: string, model: string, customer: boolean, cost: number, turns = 1): SpendRow => ({
    business_id: b,
    model,
    customer,
    turns: String(turns),
    requests: turns * 2,
    fallback_requests: customer ? 1 : 0,
    input_tokens: 1000,
    output_tokens: 100,
    cache_read_tokens: "5000",
    cache_write_tokens: 50,
    cost_usd: String(cost),
  });
  const rows = [row("a", "claude-opus-5-5", false, 1.5, 3), row("a", "claude-opus-5-5", true, 0.25, 2), row("b", "claude-haiku-5-5", false, 2)];

  it("adds up each business, owner and customer turns apart, dearest first", () => {
    const [b, a] = spendByBusiness(rows);
    expect(b).toMatchObject({ businessId: "b", cost: 2 });
    expect(a).toMatchObject({ businessId: "a", cost: 1.75, ownerCost: 1.5, customerCost: 0.25, turns: 5, requests: 10, fallbackRequests: 1 });
    expect(a.tokens).toEqual({ input: 2000, output: 200, cacheRead: 10000, cacheWrite: 100 });
    expect(a.models).toEqual({ "claude-opus-5-5": 1.75 });
  });

  it("adds up each model", () => {
    expect(spendByModel(rows).map((m) => [m.model, m.cost, m.turns])).toEqual([
      ["claude-haiku-5-5", 2, 1],
      ["claude-opus-5-5", 1.75, 5],
    ]);
  });
});

describe("a business's usage", () => {
  const r = (at: string, user: string | null, cost: number, model = "claude-sonnet-5-5"): UsageRow => ({
    created_at: at,
    model,
    user_id: user,
    requests: 2,
    fallback_requests: 0,
    input_tokens: 10,
    output_tokens: 5,
    cache_read_tokens: 0,
    cache_write_tokens: 0,
    cost_usd: cost,
  });

  it("splits by day, by who, and by model", () => {
    const u = usageBreakdown([r("2026-12-02T10:00:00Z", "me", 1), r("2026-12-02T11:00:00Z", null, 0.5), r("2026-12-01T09:00:00Z", "pat", 0.25, "claude-opus-5-5")], "me");
    expect(u).toMatchObject({ cost: 1.75, turns: 3, requests: 6 });
    expect(u.byDay).toEqual([
      { day: "2026-12-01", cost: 0.25, turns: 1 },
      { day: "2026-12-02", cost: 1.5, turns: 2 },
    ]);
    expect(u.byWho.map((w) => [w.who, w.cost])).toEqual([
      ["you", 1],
      ["team", 0.25],
      ["customers", 0.5],
    ]);
    expect(u.byModel[0]).toMatchObject({ model: "claude-sonnet-5-5", cost: 1.5 });
  });
});

describe("formatting", () => {
  it("writes tokens and dollars compactly", () => {
    expect(tokensText(950)).toBe("950");
    expect(tokensText(12_340)).toBe("12.3K");
    expect(tokensText(2_500_000)).toBe("2.5M");
    expect(usd(0.004)).toBe("$0.004");
    expect(usd(1.5)).toBe("$1.50");
    expect(usd(0)).toBe("$0.00");
  });
});
