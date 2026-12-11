/**
 * Unique fields (launch plan item 14): the database refuses a second record with the same value in
 * a unique field, per business and table, whoever writes; and won't turn `unique` on while values
 * already repeat.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { demoBlueprint } from "@/demo/salon";
import type { Blueprint } from "@/schema/blueprint";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let owner: string;
let other: string;
let biz: string;
let otherBiz: string;

const CLIENTS = "tbl_clients";
const withUnique = (version: number, fields: string[]): Blueprint => {
  const bp = structuredClone(demoBlueprint) as Blueprint;
  bp.version = version;
  for (const f of bp.tables.find((x) => x.id === CLIENTS)!.fields) if (fields.includes(f.id)) Object.assign(f, { unique: true });
  return bp;
};
const commit = (b: string, expected: number, bp: Blueprint) =>
  t.asCommit(owner, (c) => c.query("select public.commit_blueprint_version($1, $2, $3::jsonb, 'ui', 'Unique', '{}', '{}')", [b, expected, JSON.stringify(bp)]));
const insert = (c: Client, b: string, data: Record<string, unknown>) =>
  c.query("insert into public.records (id, business_id, table_id, data) values ($1, $2, $3, $4)", [randomUUID(), b, CLIENTS, JSON.stringify({ fld_name: "Someone", ...data })]);

describe.skipIf(!testDbUrl)("unique fields", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    [owner, other] = [await t.newUser(), await t.newUser()];
    biz = await t.createBusiness(owner, "Salon", demoBlueprint);
    otherBiz = await t.createBusiness(other, "Other", demoBlueprint);
    await commit(biz, 1, withUnique(2, ["fld_email", "fld_whatsapp"]));
    await t.asCommit(owner, (c) => insert(c, biz, { fld_email: "ana@example.com", fld_whatsapp: "+1 (604) 555-1234" }));
  });
  afterAll(async () => {
    await t?.close();
  });

  it("refuses the same value again, ignoring case, spaces and phone punctuation", async () => {
    await expect(t.as(owner, (c) => insert(c, biz, { fld_email: "  ANA@example.com " }))).rejects.toMatchObject({ code: "23505", detail: "unique:tbl_clients:fld_email" });
    await expect(t.as(owner, (c) => insert(c, biz, { fld_whatsapp: "16045551234" }))).rejects.toMatchObject({ code: "23505" });
    await t.as(owner, (c) => insert(c, biz, { fld_email: "bo@example.com" }));
  });

  it("refuses an update to a used value, but a record keeps its own", async () => {
    await t.as(owner, async (c) => {
      const id = randomUUID();
      await c.query("insert into public.records (id, business_id, table_id, data) values ($1, $2, $3, $4)", [id, biz, CLIENTS, JSON.stringify({ fld_name: "Bo", fld_email: "bo@example.com" })]);
      await c.query("update public.records set data = data || '{\"fld_name\": \"Bo B\"}' where id = $1", [id]);
      await expect(c.query("update public.records set data = data || '{\"fld_email\": \"ana@example.com\"}' where id = $1", [id])).rejects.toMatchObject({ code: "23505" });
    });
  });

  it("also within one multi-row insert", async () => {
    await expect(
      t.as(owner, (c) =>
        c.query("insert into public.records (business_id, table_id, data) values ($1, $2, $3), ($1, $2, $3)", [biz, CLIENTS, JSON.stringify({ fld_name: "Cy", fld_email: "cy@example.com" })]),
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("is per business: another business may use the same value", async () => {
    await t.asCommit(other, (c) => insert(c, otherBiz, { fld_email: "ana@example.com" }));
  });

  it("can't be turned on while values repeat, and empty values never clash", async () => {
    await t.asCommit(other, (c) => insert(c, otherBiz, { fld_email: "ANA@example.com" }));
    await t.asCommit(other, (c) => insert(c, otherBiz, { fld_name: "No email" }));
    await t.asCommit(other, (c) => insert(c, otherBiz, { fld_name: "No email either" }));
    await expect(
      t.asCommit(other, (c) => c.query("select public.commit_blueprint_version($1, 1, $2::jsonb, 'ui', 'Unique', '{}', '{}')", [otherBiz, JSON.stringify(withUnique(2, ["fld_email"]))])),
    ).rejects.toMatchObject({ code: "23505", detail: "unique_not_yet:tbl_clients:fld_email" });
    // Without the repeat it can.
    await t.db.query("set session_replication_role = replica");
    await t.db.query("delete from public.records where business_id = $1 and data->>'fld_email' = 'ANA@example.com'", [otherBiz]);
    await t.db.query("set session_replication_role = default");
    await t.asCommit(other, (c) => c.query("select public.commit_blueprint_version($1, 1, $2::jsonb, 'ui', 'Unique', '{}', '{}')", [otherBiz, JSON.stringify(withUnique(2, ["fld_email"]))]));
  });

  it("holds for the service role too", async () => {
    await t.db.query("begin");
    try {
      await t.db.query("set local role service_role");
      await expect(insert(t.db, biz, { fld_email: "ana@example.com" })).rejects.toMatchObject({ code: "23505" });
    } finally {
      await t.db.query("rollback");
    }
  });
});
