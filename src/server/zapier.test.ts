/**
 * The Zapier API: a Tailor Waves key works for its own business only, every route answers with a
 * message Zapier can show, and triggers, actions and search read and write through the record layer.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { hashToken } from "@/mcp/tokens";
import type { Blueprint } from "@/schema/blueprint";
import type { RecordRow } from "@/schema/records";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const KEY = `one_${"k".repeat(43)}`;
const REC = "11111111-1111-4111-8111-111111111111";
const CLIENT = "22222222-2222-4222-8222-222222222222";

const S = vi.hoisted(() => ({
  rows: {} as Record<string, Record<string, unknown>[]>,
  scoped: [] as string[],
  limited: false,
  listed: [] as unknown[],
  created: [] as unknown[],
  updated: [] as unknown[],
  records: [] as unknown[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/env", () => ({ isSupabaseConfigured: () => true }));

function fakeAdmin() {
  const from = (table: string) => {
    const filters: [string, unknown][] = [];
    let ids: unknown[] | null = null;
    const match = () => (S.rows[table] ?? []).filter((r) => filters.every(([k, v]) => (r[k] ?? null) === v) && (!ids || ids.includes(r.id)));
    const q = {
      select: () => q,
      update: () => q,
      eq: (k: string, v: unknown) => (filters.push([k, v]), q),
      is: (k: string, v: unknown) => (filters.push([k, v]), q),
      in: (_k: string, v: unknown[]) => ((ids = v), q),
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

const bp = {
  business: { name: "Denman Test Clinic" },
  tables: [
    {
      id: "tbl_bookings",
      label: "Bookings",
      fields: [
        { id: "fld_title", label: "Title", type: "text" },
        { id: "fld_client", label: "Client", type: "link", to: "tbl_clients" },
        { id: "fld_status", label: "Status", type: "status", options: [{ id: "opt_booked", label: "Booked" }, { id: "opt_done", label: "Done" }] },
        { id: "fld_price", label: "Price", type: "money" },
      ],
    },
    { id: "tbl_clients", label: "Clients", primaryField: "fld_name", fields: [{ id: "fld_name", label: "Name", type: "text" }, { id: "fld_email", label: "Email", type: "email" }] },
  ],
  scheduling: { bookings: { table: "tbl_bookings" }, clients: { table: "tbl_clients" } },
  documents: [],
} as unknown as Blueprint;

vi.mock("./blueprints", () => ({ getCurrentBlueprint: async () => bp }));

const row = (over: Partial<RecordRow> = {}): RecordRow => ({
  id: REC,
  tableId: "tbl_bookings",
  createdAt: "2026-12-19T01:00:00.000Z",
  updatedAt: "2026-12-19T01:00:00.000Z",
  data: { fld_title: "Adjustment", fld_client: CLIENT, fld_status: "opt_booked" },
  ...over,
});

vi.mock("./records", () => ({
  listRecords: async (_db: unknown, _b: string, q: unknown) => {
    S.listed.push(q);
    return { records: S.records, total: S.records.length };
  },
  createRecord: async (_db: unknown, _b: string, table: string, input: Record<string, unknown>) => {
    S.created.push({ table, input });
    return row({ data: input });
  },
  updateRecord: async (_db: unknown, _b: string, table: string, id: string, input: Record<string, unknown>) => {
    S.updated.push({ table, id, input });
    if (input.fld_price !== undefined) {
      const { RecordError } = await import("@/engine/records");
      throw new RecordError("needs_confirmation", "Changing a price or amount needs confirmation");
    }
    return row({ updatedAt: "2026-12-19T02:00:00.000Z", data: { ...row().data, ...input } });
  },
  getRecord: async () => row(),
}));

const me = await import("@/app/api/zapier/me/route");
const tables = await import("@/app/api/zapier/tables/route");
const fields = await import("@/app/api/zapier/fields/route");
const records = await import("@/app/api/zapier/records/route");
const one = await import("@/app/api/zapier/records/[recordId]/route");
const search = await import("@/app/api/zapier/search/route");

const req = (path: string, init: { method?: string; body?: unknown; key?: string | null } = {}) =>
  new NextRequest(`https://app.test/api/zapier${path}`, {
    method: init.method ?? "GET",
    headers: { ...(init.key === null ? {} : { authorization: `Bearer ${init.key ?? KEY}` }), "content-type": "application/json" },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
const ctx = (recordId: string) => ({ params: Promise.resolve({ recordId }) }) as never;

beforeEach(() => {
  S.rows = {
    api_tokens: [{ id: "t1", business_id: A, user_id: "user_owner", token_hash: hashToken(KEY), revoked_at: null, last_used_at: new Date().toISOString() }],
    memberships: [{ business_id: A, user_id: "user_owner", role: "owner" }],
    records: [{ id: CLIENT, business_id: A, table_id: "tbl_clients", data: { fld_name: "Kim Lee" } }],
  };
  S.scoped = [];
  S.limited = false;
  S.listed = [];
  S.created = [];
  S.updated = [];
  S.records = [row()];
});

describe("keys", () => {
  it("names the business for a working key, on a client locked to it", async () => {
    const r = await me.GET(req("/me"));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ business_id: A, business: "Denman Test Clinic" });
    expect(new Set(S.scoped)).toEqual(new Set([A]));
  });

  it("takes the key as X-API-Key too", async () => {
    const r = await me.GET(new NextRequest("https://app.test/api/zapier/me", { headers: { "x-api-key": KEY } }));
    expect(r.status).toBe(200);
  });

  it("answers 401 with a message when the key is missing, unknown, revoked or its person left", async () => {
    expect((await me.GET(req("/me", { key: null }))).status).toBe(401);
    expect((await me.GET(req("/me", { key: `one_${"x".repeat(43)}` }))).status).toBe(401);
    S.rows.memberships = [{ business_id: A, user_id: "user_owner", role: "staff" }];
    const r = await me.GET(req("/me"));
    expect(r.status).toBe(401);
    expect((await r.json()).message).toMatch(/Make a new one/);
  });

  it("slows a flood down with 429", async () => {
    S.limited = true;
    expect((await tables.GET(req("/tables"))).status).toBe(429);
  });
});

describe("dropdowns and fields", () => {
  it("lists tables and a table's fields", async () => {
    expect(await (await tables.GET(req("/tables"))).json()).toEqual([{ id: "tbl_bookings", label: "Bookings" }, { id: "tbl_clients", label: "Clients" }]);
    const out = await (await fields.GET(req("/fields?table=@bookings&mode=output"))).json();
    expect(out.map((f: { key: string }) => f.key)).toContain("fld_client__name");
    const status = await (await fields.GET(req("/fields?table=tbl_bookings&mode=status"))).json();
    expect(status[0].options.map((o: { label: string }) => o.label)).toEqual(["Booked", "Done"]);
  });

  it("says plainly when the business has no such table", async () => {
    const r = await fields.GET(req("/fields?table=@enquiries"));
    expect(r.status).toBe(400);
    expect((await r.json()).message).toMatch(/no enquiries/);
  });
});

describe("triggers", () => {
  it("new: newest first, flat, with the linked client's name", async () => {
    const r = await records.GET(req("/records?table=@bookings&event=new"));
    expect(S.listed[0]).toMatchObject({ table: "tbl_bookings", sort: [{ field: "_created_at", dir: "desc" }] });
    expect(await r.json()).toEqual([expect.objectContaining({ id: REC, fld_status: "Booked", fld_client__name: "Kim Lee" })]);
  });

  it("changed: only records changed after they were made, one id per change", async () => {
    S.records = [row(), row({ id: CLIENT, updatedAt: "2026-12-19T03:00:00.000Z" })];
    const items = await (await records.GET(req("/records?table=tbl_bookings&event=changed"))).json();
    expect(items.map((i: { id: string }) => i.id)).toEqual([`${CLIENT}:2026-12-19T03:00:00.000Z`]);
  });

  it("status: filters by the option, by id or label", async () => {
    await records.GET(req("/records?table=tbl_bookings&event=status&field=fld_status&option=Done"));
    expect(S.listed[0]).toMatchObject({ filters: [{ field: "fld_status", op: "eq", value: "opt_done" }] });
    const bad = await records.GET(req("/records?table=tbl_bookings&event=status&field=fld_title&option=x"));
    expect(bad.status).toBe(400);
  });
});

describe("actions and search", () => {
  it("creates from labels and choice labels", async () => {
    const r = await records.POST(req("/records?table=tbl_bookings", { method: "POST", body: { Title: "Walk-in", Status: "Done", fld_client: "" } }));
    expect(r.status).toBe(201);
    expect(S.created[0]).toEqual({ table: "tbl_bookings", input: { fld_title: "Walk-in", fld_status: "opt_done" } });
  });

  it("refuses an unknown field with a message", async () => {
    const r = await records.POST(req("/records?table=tbl_bookings", { method: "POST", body: { Colour: "red" } }));
    expect(r.status).toBe(400);
    expect((await r.json()).message).toMatch(/Colour/);
  });

  it("updates only what was filled in, and leaves prices to Tailor Waves", async () => {
    const r = await one.PATCH(req(`/records/${REC}?table=tbl_bookings`, { method: "PATCH", body: { fld_status: "opt_done", fld_title: "" } }), ctx(REC));
    expect(r.status).toBe(200);
    expect(S.updated[0]).toEqual({ table: "tbl_bookings", id: REC, input: { fld_status: "opt_done" } });
    const price = await one.PATCH(req(`/records/${REC}?table=tbl_bookings`, { method: "PATCH", body: { Price: "60" } }), ctx(REC));
    expect(price.status).toBe(400);
    expect((await price.json()).message).toMatch(/Change it in Tailor Waves/);
    const empty = await one.PATCH(req(`/records/${REC}?table=tbl_bookings`, { method: "PATCH", body: { fld_title: "" } }), ctx(REC));
    expect(empty.status).toBe(400);
  });

  it("finds a client by email, ignoring case", async () => {
    S.records = [row({ id: CLIENT, tableId: "tbl_clients", data: { fld_name: "Kim Lee", fld_email: "Kim@Example.com" } }), row({ tableId: "tbl_clients", data: { fld_name: "Kimberly", fld_email: "kimberly@example.com" } })];
    const hits = await (await search.GET(req("/search?table=@clients&field=Email&value=kim@example.com"))).json();
    expect(S.listed[0]).toMatchObject({ table: "tbl_clients", filters: [{ field: "fld_email", op: "contains", value: "kim@example.com" }] });
    expect(hits.map((h: { record_id: string }) => h.record_id)).toEqual([CLIENT]);
  });
});
