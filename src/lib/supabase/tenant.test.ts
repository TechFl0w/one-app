import { describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
vi.mock("server-only", () => ({}));
const { scopeToBusiness, TenantScopeError } = await import("./tenant");

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

/** A real supabase-js client whose requests are recorded instead of sent. */
function recorder() {
  const calls: { method: string; url: URL; body: unknown }[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    calls.push({ method: init?.method ?? "GET", url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  };
  const client = createClient("https://db.example.test", "service-key", { global: { fetch }, auth: { persistSession: false } });
  return { db: scopeToBusiness(client, A), calls };
}

describe("tenant client", () => {
  it("adds the business to every read, update and delete", async () => {
    const { db, calls } = recorder();
    await db.from("records").select("id, data").eq("table_id", "tbl_x");
    await db.from("records").update({ data: {} }).eq("id", "r1");
    await db.from("records").delete().eq("id", "r1");
    await db.from("businesses").select("name");
    expect(calls.map((c) => [c.method, c.url.searchParams.get("business_id") ?? c.url.searchParams.get("id")])).toEqual([
      ["GET", `eq.${A}`],
      ["PATCH", `eq.${A}`],
      ["DELETE", `eq.${A}`],
      ["GET", `eq.${A}`],
    ]);
  });

  it("a forgotten filter can't reach another business; an extra one only narrows", async () => {
    const { db, calls } = recorder();
    await db.from("records").select("id").eq("business_id", B);
    expect(calls[0].url.searchParams.getAll("business_id")).toEqual([`eq.${A}`, `eq.${B}`]); // both must hold: nothing
  });

  it("stamps inserts and refuses rows for another business", async () => {
    const { db, calls } = recorder();
    await db.from("records").insert({ table_id: "tbl_x", data: {} });
    await db.from("records").insert([{ table_id: "tbl_x", data: {}, business_id: A }]);
    expect(calls.map((c) => c.body)).toEqual([{ table_id: "tbl_x", data: {}, business_id: A }, [{ table_id: "tbl_x", data: {}, business_id: A }]]);
    expect(() => db.from("records").insert({ table_id: "tbl_x", business_id: B })).toThrow(TenantScopeError);
    expect(() => db.from("records").upsert([{ business_id: B }])).toThrow(TenantScopeError);
    expect(() => db.from("records").update({ business_id: B })).toThrow(TenantScopeError);
  });

  it("refuses platform tables, other businesses' RPCs and files outside the folder", async () => {
    const { db, calls } = recorder();
    expect(() => db.from("platform_learnings")).toThrow(TenantScopeError);
    expect(() => db.from("public_ai_usage")).toThrow(TenantScopeError);
    expect(() => db.from("site_hosts")).toThrow(TenantScopeError);
    expect(() => db.rpc("query_records", { p_business_id: B })).toThrow(TenantScopeError);
    expect(() => db.rpc("platform_record_counts")).toThrow(TenantScopeError);
    expect(() => db.rpc("business_secret_values", { bid: B })).toThrow(TenantScopeError);
    expect(() => db.rpc("count_site_event", { p_business: A, bid: B })).toThrow(TenantScopeError);
    await db.rpc("query_records", { p_business_id: A, p_table_id: "tbl_x" });
    expect(calls.at(-1)?.url.pathname).toBe("/rest/v1/rpc/query_records");

    const files = db.storage.from("record-files");
    expect(() => files.createSignedUrl(`${B}/tbl_x/f1/a.png`, 60)).toThrow(TenantScopeError);
    expect(() => files.createSignedUrl(`${A}/../${B}/a.png`, 60)).toThrow(TenantScopeError);
    expect(() => files.remove([`${A}/tbl_x/f1/a.png`, `${B}/tbl_x/f1/a.png`])).toThrow(TenantScopeError);
    expect(() => files.list(B)).toThrow(TenantScopeError);
    expect(() => files.list(`${A}/../${B}`)).toThrow(TenantScopeError);
    expect(() => files.list("")).toThrow(TenantScopeError);
    await files.list(`${A}/tbl_x`);
    await files.createSignedUrl(`${A}/tbl_x/f1/a.png`, 60);
    expect(calls.at(-1)?.url.pathname).toContain(`/storage/v1/object/sign/record-files/${A}/tbl_x/f1/a.png`);
  });

  it("has nothing else of the service-role client (auth admin, other schemas)", () => {
    const { db } = recorder();
    expect((db as unknown as Record<string, unknown>).auth).toBeUndefined();
    expect((db as unknown as Record<string, unknown>).schema).toBeUndefined();
    expect(() => scopeToBusiness(createClient("https://x.test", "k"), "not-a-uuid")).toThrow(TenantScopeError);
  });
});
