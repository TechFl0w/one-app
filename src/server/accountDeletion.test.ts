import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ getClaims: vi.fn(), verifiedEmail: vi.fn() }));

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      const filters: ((r: Row) => boolean)[] = [];
      const rows = () => (tables[t] ??= []).filter((r) => filters.every((f) => f(r)));
      const q = {
        eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
        neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), q),
        then: (res: (v: unknown) => void) => res({ data: rows().map((r) => ({ ...r, businesses: { name: `Biz ${r.business_id}` } })), error: null }),
      };
      return {
        select: () => q,
        insert: async (row: Row) => ((tables[t] ??= []).push(row), { error: null }),
        delete: () => {
          const d = {
            eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), d),
            neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), d),
            then: (res: (v: unknown) => void) => {
              const gone = new Set(rows());
              tables[t] = (tables[t] ?? []).filter((r) => !gone.has(r));
              res({ error: null });
            },
          };
          return d;
        },
      };
    },
  }),
}));
const { ownedBusinesses, removeAccountData } = await import("./account");

describe("deleting an account", () => {
  it("removes the person's access, chats and tokens everywhere, keeps owned businesses' owner, logs it", async () => {
    Object.assign(tables, {
      memberships: [
        { business_id: "a", user_id: "user_1", role: "staff" },
        { business_id: "b", user_id: "user_1", role: "owner" },
        { business_id: "a", user_id: "user_2", role: "owner" },
      ],
      owner_conversations: [{ user_id: "user_1" }, { user_id: "user_2" }],
      api_tokens: [{ user_id: "user_1" }],
      agent_pending_actions: [],
      deletion_log: [],
    });
    expect(await ownedBusinesses("user_1")).toEqual([{ id: "b", name: "Biz b" }]);
    const r = await removeAccountData("user_1", { via: "clerk" });
    expect(r).toEqual({ businesses: 1, ownerless: ["b"] });
    expect(tables.memberships).toEqual([{ business_id: "b", user_id: "user_1", role: "owner" }, { business_id: "a", user_id: "user_2", role: "owner" }]);
    expect(tables.owner_conversations).toEqual([{ user_id: "user_2" }]);
    expect(tables.api_tokens).toEqual([]);
    expect(tables.deletion_log[0]).toMatchObject({ kind: "account", subject_id: "user_1" });
  });
});
