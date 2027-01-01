/** Board card order (record_order, set_record_order, record_positions). `npm run test:db`. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { emptyBlueprint, type Blueprint } from "@/schema/blueprint";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let owner: string;
let staff: string;
let staff2: string;
let stranger: string;
let shop: string;
let other: string;
const ids: Record<string, string> = {};

const stage = { id: "fld_stage", label: "Stage", type: "status", options: [{ id: "opt_todo", label: "To do" }, { id: "opt_done", label: "Done" }] };
const bp: Blueprint = {
  ...emptyBlueprint({ name: "Garage", type: "mechanic", timezone: "UTC" }),
  tables: [
    { id: "tbl_jobs", label: "Jobs", primaryField: "fld_name", fields: [{ id: "fld_name", label: "Job", type: "text" }, stage] },
    { id: "tbl_prices", label: "Prices", staffAccess: "view", primaryField: "fld_name", fields: [{ id: "fld_name", label: "Name", type: "text" }, stage] },
    { id: "tbl_hours", label: "Hours", staffAccess: "own", primaryField: "fld_name", fields: [{ id: "fld_name", label: "Day", type: "text" }, stage] },
    { id: "tbl_pay", label: "Pay", staffAccess: "hidden", primaryField: "fld_name", fields: [{ id: "fld_name", label: "Run", type: "text" }, stage] },
  ],
} as Blueprint;

async function add(c: Client, business: string, table: string, name: string): Promise<string> {
  // No "returning": staff can't select records themselves.
  const id = (await c.query("select gen_random_uuid() as id")).rows[0].id as string;
  await c.query("insert into public.records (id, business_id, table_id, data) values ($1, $2, $3, $4)", [id, business, table, JSON.stringify({ fld_name: name, fld_stage: "opt_todo" })]);
  return id;
}
const setOrder = (c: Client, table: string, list: string[], business = shop) =>
  c.query("select public.set_record_order($1, $2, 'fld_stage', 'opt_todo', $3::uuid[]) as n", [business, table, list]).then((r) => Number(r.rows[0].n));
const positions = (c: Client, table: string, list: string[], business = shop) =>
  c.query("select record_id, grp, pos from public.record_positions($1, $2, 'fld_stage', $3::uuid[]) order by pos", [business, table, list]).then((r) => r.rows as { record_id: string; grp: string | null; pos: number }[]);

describe.skipIf(!testDbUrl)("board card order", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    [owner, staff, staff2, stranger] = [await t.newUser(), await t.newUser(), await t.newUser(), await t.newUser()];
    shop = await t.createBusiness(owner, "Garage", { ...bp, version: 1 });
    other = await t.createBusiness(stranger, "Other");
    await t.db.query("insert into public.memberships (business_id, user_id, role) values ($1, $2, 'staff'), ($1, $3, 'staff')", [shop, staff, staff2]);
    await t.asCommit(owner, async (c) => {
      for (const n of ["a", "b", "c"]) ids[n] = await add(c, shop, "tbl_jobs", n);
      ids.price = await add(c, shop, "tbl_prices", "Oil change");
      ids.pay = await add(c, shop, "tbl_pay", "Dec");
    });
    await t.asCommit(staff, async (c) => void (ids.mine = await add(c, shop, "tbl_hours", "Mon")));
    await t.asCommit(staff2, async (c) => void (ids.theirs = await add(c, shop, "tbl_hours", "Tue")));
  });
  afterAll(async () => t?.close());

  it("keeps a column's order without changing the records (no activity, same updated_at)", async () => {
    const before = await t.db.query("select id, updated_at from public.records where id = any($1::uuid[]) order by id", [[ids.a, ids.b, ids.c]]);
    const audits = Number((await t.db.query("select count(*) from public.audit_log where business_id = $1", [shop])).rows[0].count);
    await t.asCommit(owner, async (c) => {
      expect(await setOrder(c, "tbl_jobs", [ids.c, ids.a, ids.b, ids.c])).toBe(3);
    });
    await t.as(owner, async (c) => {
      expect((await positions(c, "tbl_jobs", [ids.a, ids.b, ids.c])).map((p) => [p.record_id, p.grp])).toEqual([[ids.c, "opt_todo"], [ids.a, "opt_todo"], [ids.b, "opt_todo"]]);
    });
    expect((await t.db.query("select id, updated_at from public.records where id = any($1::uuid[]) order by id", [[ids.a, ids.b, ids.c]])).rows).toEqual(before.rows);
    expect(Number((await t.db.query("select count(*) from public.audit_log where business_id = $1", [shop])).rows[0].count)).toBe(audits);
  });

  it("staff on a table they may change can reorder it", async () => {
    await t.as(staff, async (c) => {
      expect(await setOrder(c, "tbl_jobs", [ids.b, ids.a])).toBe(2);
      expect((await positions(c, "tbl_jobs", [ids.a, ids.b])).map((p) => p.record_id)).toEqual([ids.b, ids.a]);
    });
  });

  it("read-only and hidden tables: staff can't reorder, and hidden ones show no order", async () => {
    await t.as(staff, async (c) => {
      await expect(setOrder(c, "tbl_prices", [ids.price])).rejects.toThrow(/not change/);
    });
    await t.as(staff, async (c) => {
      expect(await setOrder(c, "tbl_pay", [ids.pay])).toBe(0);
      expect(await positions(c, "tbl_pay", [ids.pay])).toEqual([]);
    });
  });

  it("only their own: staff place just their own records", async () => {
    await t.as(staff, async (c) => {
      expect(await setOrder(c, "tbl_hours", [ids.theirs, ids.mine])).toBe(1);
      expect((await positions(c, "tbl_hours", [ids.mine, ids.theirs])).map((p) => p.record_id)).toEqual([ids.mine]);
    });
  });

  it("another business's people can't read or set the order", async () => {
    await t.as(stranger, async (c) => {
      expect(await positions(c, "tbl_jobs", [ids.a, ids.b, ids.c])).toEqual([]);
      expect(await setOrder(c, "tbl_jobs", [ids.a])).toBe(0);
      // Their own business, someone else's ids: skipped.
      expect(await setOrder(c, "tbl_jobs", [ids.a], other)).toBe(0);
    });
    await t.as(null, async (c) => {
      await expect(positions(c, "tbl_jobs", [ids.a])).rejects.toThrow(/permission denied/);
    });
  });

  it("goes with the record when it's deleted", async () => {
    await t.db.query("delete from public.records where id = $1", [ids.c]);
    expect(Number((await t.db.query("select count(*) from public.record_order where record_id = $1", [ids.c])).rows[0].count)).toBe(0);
  });
});
