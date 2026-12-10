import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const S = vi.hoisted(() => ({
  sub: null as Record<string, unknown> | null,
  tree: {} as Record<string, { name: string; id: string | null }[]>,
  removed: [] as string[],
  logged: [] as Record<string, unknown>[],
  cancelled: [] as string[],
}));
vi.mock("@/lib/supabase/tenant", () => ({
  tenantDb: () => ({
    from: () => ({ select: () => ({ maybeSingle: async () => ({ data: S.sub, error: null }) }) }),
    rpc: async (_fn: string, params: Record<string, unknown>) => (S.logged.push(params), { error: null }),
    storage: {
      from: () => ({
        list: async (folder: string) => ({ data: S.tree[folder] ?? [], error: null }),
        remove: async (paths: string[]) => (S.removed.push(...paths), { error: null }),
      }),
    },
  }),
}));
vi.mock("./payments", () => ({ stripeClient: () => ({ subscriptions: { cancel: async (id: string) => S.cancelled.push(id) } }) }));
vi.mock("./emailDomain", () => ({ removeDomain: vi.fn(async () => {}) }));
const { finishDeletion, releaseOutside } = await import("./deletion");

const B = "11111111-1111-4111-8111-111111111111";

describe("deleting a business", () => {
  beforeEach(() => Object.assign(S, { sub: null, tree: {}, removed: [], logged: [], cancelled: [] }));

  it("stops our plan at Stripe first, unless it already ended", async () => {
    S.sub = { status: "active", stripe_subscription_id: "sub_1" };
    expect(await releaseOutside(B)).toEqual({ planCancelled: true });
    expect(S.cancelled).toEqual(["sub_1"]);
    S.sub = { status: "canceled", stripe_subscription_id: "sub_1" };
    expect(await releaseOutside(B)).toEqual({ planCancelled: false });
  });

  it("removes every file in the business's folder, linked or not, and logs the deletion", async () => {
    S.tree = {
      [B]: [{ name: "tbl_a", id: null }],
      [`${B}/tbl_a`]: [{ name: "f1", id: null }, { name: "f2", id: null }],
      [`${B}/tbl_a/f1`]: [{ name: "a.jpg", id: "x" }],
      [`${B}/tbl_a/f2`]: [{ name: "b.pdf", id: "y" }, { name: "c.png", id: "z" }],
    };
    expect(await finishDeletion(B, { planCancelled: false })).toEqual({ files: 3 });
    expect(S.removed.sort()).toEqual([`${B}/tbl_a/f1/a.jpg`, `${B}/tbl_a/f2/b.pdf`, `${B}/tbl_a/f2/c.png`]);
    expect(S.logged[0]).toMatchObject({ p_business_id: B, p_details: { files: 3, planCancelled: false } });
  });
});
