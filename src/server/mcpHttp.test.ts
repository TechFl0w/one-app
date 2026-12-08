/**
 * The MCP server works on exactly one business, and only for its owners and admins: a personal
 * token is bound to the business it was made in, an OAuth sign-in to the business in the URL.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashToken } from "@/mcp/tokens";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const S = vi.hoisted(() => ({
  rows: {} as Record<string, Record<string, unknown>[]>,
  scoped: [] as string[],
  oauthUser: "user_b_owner" as string | null,
  limited: false,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/env", () => ({ isSupabaseConfigured: () => true }));
vi.mock("@/lib/clerkEnv", () => ({ isClerkConfigured: () => true }));
vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: async () => ({
    idPOAuthAccessToken: {
      verify: async () => {
        if (!S.oauthUser) throw new Error("bad token");
        return { subject: S.oauthUser, revoked: false, expired: false };
      },
    },
  }),
}));

/** A tiny in-memory table: eq / is filters, maybeSingle, update. */
function fakeAdmin() {
  const from = (table: string) => {
    const filters: [string, unknown][] = [];
    const match = () => (S.rows[table] ?? []).filter((r) => filters.every(([k, v]) => (r[k] ?? null) === v));
    const q = {
      select: () => q,
      update: () => q,
      eq: (k: string, v: unknown) => (filters.push([k, v]), q),
      is: (k: string, v: unknown) => (filters.push([k, v]), q),
      maybeSingle: async () => ({ data: match()[0] ?? null, error: null }),
      then: (res: (v: unknown) => void) => res({ data: match(), error: null }),
    };
    return q;
  };
  return { from, rpc: async () => ({ data: !S.limited, error: null }) };
}
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fakeAdmin() }));
vi.mock("@/lib/supabase/tenant", () => ({
  tenantDb: (b: string) => {
    S.scoped.push(b);
    return fakeAdmin();
  },
}));
vi.mock("./ownerBackend", () => ({ supabaseOwnerBackend: (_db: unknown, b: string) => ({ businessId: b }) }));
vi.mock("@/mcp/server", () => ({ buildMcpServer: () => ({ connect: async () => {}, close: async () => {} }) }));
vi.mock("@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js", () => ({
  WebStandardStreamableHTTPServerTransport: class {
    handleRequest = async () => new Response("ok", { status: 200 });
  },
}));

import { handleMcp } from "./mcpHttp";

const TOKEN_A = "one_" + "a".repeat(43);
const call = (bearer: string, path?: string) =>
  handleMcp(new Request(`https://app.test/api/mcp${path ? `/${path}` : ""}`, { method: "POST", headers: { authorization: `Bearer ${bearer}` } }), path);

beforeEach(() => {
  S.scoped = [];
  S.oauthUser = "user_b_owner";
  S.limited = false;
  S.rows = {
    api_tokens: [{ id: "t1", business_id: A, user_id: "user_a_owner", token_hash: hashToken(TOKEN_A), revoked_at: null, last_used_at: null }],
    memberships: [
      { business_id: A, user_id: "user_a_owner", role: "owner" },
      { business_id: B, user_id: "user_b_owner", role: "owner" },
      { business_id: B, user_id: "user_b_staff", role: "staff" },
    ],
  };
});

describe("MCP over HTTP: personal tokens", () => {
  it("work on the token's own business only", async () => {
    expect((await call(TOKEN_A)).status).toBe(200);
    expect((await call(TOKEN_A, A)).status).toBe(200);
    expect(S.scoped).toEqual([A, A]);
  });

  it("are refused on another business's URL", async () => {
    expect((await call(TOKEN_A, B)).status).toBe(401);
    expect(S.scoped).toEqual([]);
  });

  it("stop working once revoked, or once their owner is no longer an owner or admin", async () => {
    S.rows.api_tokens[0].revoked_at = "2026-12-01T00:00:00Z";
    expect((await call(TOKEN_A)).status).toBe(401);
    S.rows.api_tokens[0].revoked_at = null;
    S.rows.memberships[0].role = "staff";
    expect((await call(TOKEN_A)).status).toBe(401);
    S.rows.memberships.shift();
    expect((await call(TOKEN_A)).status).toBe(401);
    expect(S.scoped).toEqual([]);
  });

  it("unknown tokens are refused", async () => {
    expect((await call("one_" + "z".repeat(43))).status).toBe(401);
    expect(S.scoped).toEqual([]);
  });
});

describe("MCP over HTTP: OAuth sign-in", () => {
  it("works for an owner of the business in the URL, scoped to it", async () => {
    expect((await call("clerk_oauth_token", B)).status).toBe(200);
    expect(S.scoped).toEqual([B]);
  });

  it("is refused for staff, for owners of other businesses, without a URL business, and for bad tokens", async () => {
    S.oauthUser = "user_b_staff";
    expect((await call("clerk_oauth_token", B)).status).toBe(401);
    S.oauthUser = "user_b_owner";
    expect((await call("clerk_oauth_token", A)).status).toBe(401);
    expect((await call("clerk_oauth_token")).status).toBe(401);
    S.oauthUser = null;
    expect((await call("clerk_oauth_token", B)).status).toBe(401);
    expect(S.scoped).toEqual([]);
  });

  it("rejects a malformed business id in the URL", async () => {
    expect((await call("clerk_oauth_token", "not-a-uuid")).status).toBe(404);
  });
});

describe("MCP over HTTP: limits", () => {
  it("answers 429 once a business is over its limit", async () => {
    S.limited = true;
    const r = await call(TOKEN_A);
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBe("60");
  });
});
