import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

/** One business's subscription row, behind a fake tenantDb. */
const S = vi.hoisted(() => ({ row: null as Record<string, unknown> | null, fail: false, writes: 0 }));
vi.mock("@/lib/supabase/tenant", () => ({
  tenantDb: () => ({
    from: () => ({
      select: () => ({ maybeSingle: async () => (S.fail ? { data: null, error: { message: "db down" } } : { data: S.row, error: null }) }),
      upsert: async (r: Record<string, unknown>) => {
        S.writes++;
        S.row ??= { status: "trial", plan: null, current_period_end: null, cancel_at_period_end: false, ...r };
        return { error: null };
      },
    }),
  }),
}));
const billing = await import("./billing");
const { ReadOnlyError, PlanLimitError } = await import("@/billing/entitlements");

const BIZ = "11111111-1111-4111-8111-111111111111";
const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

describe("billing guards", () => {
  beforeEach(() => {
    vi.stubEnv("ONE_BILLING", "on");
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    Object.assign(S, { row: null, fail: false, writes: 0 });
    billing.clearEntitlements();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("starts a 14-day trial the first time a business is seen", async () => {
    const e = await billing.getEntitlements(BIZ);
    expect(e.standing).toBe("trial");
    expect(S.writes).toBe(1);
    expect(new Date(S.row!.trial_end as string).getTime()).toBeGreaterThan(Date.now() + 13 * 86_400_000);
  });

  it("refuses writes once the plan has lapsed, and allows them again after paying", async () => {
    S.row = { status: "trial", plan: null, trial_end: days(-1), current_period_end: null, cancel_at_period_end: false };
    await expect(billing.assertWritable(BIZ)).rejects.toBeInstanceOf(ReadOnlyError);
    S.row = { ...S.row, status: "active", plan: "starter" };
    billing.clearEntitlements(BIZ);
    await expect(billing.assertWritable(BIZ)).resolves.toBeUndefined();
  });

  it("gates plan features and seats with an upgrade message", async () => {
    S.row = { status: "active", plan: "starter", trial_end: null, current_period_end: days(20), cancel_at_period_end: false };
    await expect(billing.assertFeature(BIZ, "whatsapp")).rejects.toThrow(/Pro plan/);
    await expect(billing.assertFeature(BIZ, "customDomain")).rejects.toBeInstanceOf(PlanLimitError);
    await expect(billing.assertSeatFree(BIZ, 1)).resolves.toBeUndefined();
    await expect(billing.assertSeatFree(BIZ, 2)).rejects.toThrow(/includes 2 people/);
  });

  it("lets everything through when billing is off, or when the subscription can't be read", async () => {
    vi.stubEnv("ONE_BILLING", "");
    S.row = { status: "canceled", plan: null, trial_end: null, current_period_end: null, cancel_at_period_end: false };
    await expect(billing.assertWritable(BIZ)).resolves.toBeUndefined();
    expect(S.writes).toBe(0);
    vi.stubEnv("ONE_BILLING", "on");
    S.fail = true;
    await expect(billing.assertWritable(BIZ)).resolves.toBeUndefined();
  });

  it("lists lapsed businesses for background jobs", async () => {
    const rows = [
      { business_id: "a", status: "active", plan: "pro", trial_end: null, current_period_end: null, cancel_at_period_end: false },
      { business_id: "b", status: "trial", plan: null, trial_end: days(-2), current_period_end: null, cancel_at_period_end: false },
      { business_id: "c", status: "unpaid", plan: "pro", trial_end: null, current_period_end: null, cancel_at_period_end: false },
    ];
    const admin = { from: () => ({ select: () => ({ limit: async () => ({ data: rows, error: null }) }) }) };
    expect([...(await billing.lockedBusinesses(admin as never))].sort()).toEqual(["b", "c"]);
  });

  it("starts trials nightly for businesses nobody opened", async () => {
    const upserts: Record<string, unknown>[][] = [];
    const admin = {
      from: (t: string) => ({
        select: () => ({ limit: async () => ({ data: t === "businesses" ? [{ id: "a" }, { id: "b" }] : [{ business_id: "a" }], error: null }) }),
        upsert: async (rows: Record<string, unknown>[]) => (upserts.push(rows), { error: null }),
      }),
    };
    expect(await billing.startMissingTrials(admin as never)).toBe(1);
    expect(upserts[0]).toEqual([expect.objectContaining({ business_id: "b", status: "trial" })]);
  });
});
