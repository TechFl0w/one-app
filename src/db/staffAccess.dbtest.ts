/** Staff access: hidden tables, read-only tables, "only their own", hidden fields. `npm run test:db`. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { emptyBlueprint, type Blueprint } from "@/schema/blueprint";
import { storedStaffHidden } from "@/engine/staffAccess";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let owner: string;
let admin: string;
let staff: string;
let staff2: string;
let shop: string;
const ids: Record<string, string> = {};

const bp: Blueprint = {
  ...emptyBlueprint({ name: "Clinic", type: "clinic", timezone: "UTC" }),
  tables: [
    {
      id: "tbl_staff",
      label: "Staff",
      primaryField: "fld_name",
      fields: [
        { id: "fld_name", label: "Name", type: "text" },
        { id: "fld_phone", label: "Phone", type: "phone" },
        { id: "fld_rate", label: "Pay rate", type: "money", staffHidden: true },
        { id: "fld_weekly", label: "Weekly pay", type: "formula", expression: "fld_rate * 40" },
        { id: "fld_payroll", label: "Payroll run", type: "link", to: "tbl_payroll" },
        { id: "fld_contract", label: "Contract", type: "file", staffHidden: true },
        { id: "fld_photo", label: "Photo", type: "file" },
      ],
    },
    { id: "tbl_payroll", label: "Payroll", staffAccess: "hidden", primaryField: "fld_name", fields: [{ id: "fld_name", label: "Run", type: "text" }, { id: "fld_total", label: "Total", type: "money" }, { id: "fld_stub", label: "Stub", type: "file" }] },
    { id: "tbl_services", label: "Services", staffAccess: "view", primaryField: "fld_name", fields: [{ id: "fld_name", label: "Name", type: "text" }, { id: "fld_price", label: "Price", type: "money" }] },
    { id: "tbl_hours", label: "Hours", staffAccess: "own", primaryField: "fld_name", fields: [{ id: "fld_name", label: "Day", type: "text" }, { id: "fld_hours", label: "Hours", type: "number" }, { id: "fld_sheet", label: "Sheet", type: "file" }] },
  ],
} as Blueprint;

async function add(c: Client, table: string, data: object): Promise<string> {
  const id = (await c.query("select gen_random_uuid() as id")).rows[0].id as string;
  await c.query("insert into public.records (id, business_id, table_id, data) values ($1, $2, $3, $4)", [id, shop, table, JSON.stringify(data)]);
  return id;
}
const q = async (c: Client, table: string, filters: object[] = []) =>
  (await c.query("select id, data from public.query_records($1, $2, $3::jsonb, '[]'::jsonb, 100, 0)", [shop, table, JSON.stringify(filters)])).rows as { id: string; data: Record<string, unknown> }[];
const byId = async (c: Client, table: string, list: string[]) => (await c.query("select id, data from public.get_records($1, $2, $3::uuid[])", [shop, table, list])).rows as { id: string; data: Record<string, unknown> }[];

describe.skipIf(!testDbUrl)("staff access", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    [owner, admin, staff, staff2] = [await t.newUser(), await t.newUser(), await t.newUser(), await t.newUser()];
    shop = await t.createBusiness(owner, "Clinic", { ...bp, version: 1 });
    await t.db.query("insert into public.memberships (business_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'staff'), ($1, $4, 'staff')", [shop, admin, staff, staff2]);
    await t.asCommit(owner, async (c) => {
      ids.ann = await add(c, "tbl_staff", { fld_name: "Ann", fld_phone: "+12045550100", fld_rate: 32 });
      ids.run = await add(c, "tbl_payroll", { fld_name: "Dec 15", fld_total: 4200 });
      ids.adj = await add(c, "tbl_services", { fld_name: "Adjustment", fld_price: 80 });
    });
    await t.asCommit(staff, async (c) => {
      ids.mine = await add(c, "tbl_hours", { fld_name: "Mon", fld_hours: 8 });
    });
    await t.asCommit(staff2, async (c) => {
      ids.theirs = await add(c, "tbl_hours", { fld_name: "Tue", fld_hours: 6 });
    });
  });
  afterAll(async () => t?.close());

  it("keeps the same stored hidden fields as the app works out (parity)", async () => {
    const r = await t.db.query("select table_id, access, hidden from public.table_access where business_id = $1 order by table_id", [shop]);
    const app = storedStaffHidden(bp);
    for (const row of r.rows) expect(row.hidden, row.table_id).toEqual(app.get(row.table_id));
    expect(Object.fromEntries(r.rows.map((x) => [x.table_id, x.access]))).toEqual({ tbl_hours: "own", tbl_payroll: "hidden", tbl_services: "view", tbl_staff: "edit" });
    expect(r.rows.find((x) => x.table_id === "tbl_staff").hidden).toEqual(["fld_contract", "fld_payroll", "fld_rate"]);
  });

  it("owners and admins see everything", async () => {
    for (const who of [owner, admin]) {
      await t.as(who, async (c) => {
        expect((await q(c, "tbl_staff"))[0].data.fld_rate).toBe(32);
        expect(await q(c, "tbl_payroll")).toHaveLength(1);
        expect(await q(c, "tbl_hours")).toHaveLength(2);
        expect((await c.query("select count(*)::int as n from public.records where business_id = $1", [shop])).rows[0].n).toBe(5);
      });
    }
  });

  it("staff can't select records directly at all", async () => {
    await t.as(staff, async (c) => {
      expect((await c.query("select * from public.records where business_id = $1", [shop])).rows).toEqual([]);
    });
  });

  it("hidden fields never reach staff, and can't be filtered, searched, summed or sorted on", async () => {
    await t.as(staff, async (c) => {
      const [ann] = await q(c, "tbl_staff");
      expect(ann.data).toEqual({ fld_name: "Ann", fld_phone: "+12045550100" });
      expect((await byId(c, "tbl_staff", [ids.ann]))[0].data).toEqual(ann.data);
      expect(await q(c, "tbl_staff", [{ field: "fld_rate", op: "eq", value: "32", kind: "number" }])).toEqual([]);
      expect(await q(c, "tbl_staff", [{ kind: "search", value: "32" }])).toEqual([]);
      expect((await c.query("select public.aggregate_records($1, 'tbl_staff', '[]'::jsonb, 'sum', 'fld_rate') as v", [shop])).rows[0].v).toBeNull();
      expect((await c.query("select public.aggregate_records($1, 'tbl_staff', '[]'::jsonb, 'count') as v", [shop])).rows[0].v).toBe("1");
    });
  });

  it("hidden tables return nothing to staff", async () => {
    await t.as(staff, async (c) => {
      expect(await q(c, "tbl_payroll")).toEqual([]);
      expect(await byId(c, "tbl_payroll", [ids.run])).toEqual([]);
      expect((await c.query("select public.aggregate_records($1, 'tbl_payroll', '[]'::jsonb, 'sum', 'fld_total') as v", [shop])).rows[0].v).toBeNull();
      await expect(add(c, "tbl_payroll", { fld_name: "Sneaky" })).rejects.toThrow(/row-level security/);
    });
  });

  it("read-only tables: staff look, but can't add or change", async () => {
    await t.as(staff, async (c) => {
      expect((await q(c, "tbl_services"))[0].data).toEqual({ fld_name: "Adjustment", fld_price: 80 });
      await expect(add(c, "tbl_services", { fld_name: "Massage" })).rejects.toThrow(/row-level security/);
    });
    await t.as(staff, async (c) => {
      await expect(c.query("select * from public.patch_record($1, 'tbl_services', $2, $3::jsonb, '{}')", [shop, ids.adj, JSON.stringify({ fld_price: 1 })])).rejects.toThrow(/not change/);
    });
  });

  it("only their own: staff see and change just the records they added", async () => {
    await t.as(staff, async (c) => {
      expect((await q(c, "tbl_hours")).map((r) => r.data.fld_name)).toEqual(["Mon"]);
      expect(await byId(c, "tbl_hours", [ids.theirs])).toEqual([]);
      const none = await c.query("select * from public.patch_record($1, 'tbl_hours', $2, $3::jsonb, '{}')", [shop, ids.theirs, JSON.stringify({ fld_hours: 99 })]);
      expect(none.rows).toEqual([]);
      const mine = await c.query("select data from public.patch_record($1, 'tbl_hours', $2, $3::jsonb, '{}')", [shop, ids.mine, JSON.stringify({ fld_hours: 7.5 })]);
      expect(mine.rows[0].data).toEqual({ fld_name: "Mon", fld_hours: 7.5 });
    });
  });

  it("staff can't write hidden fields, by adding or by changing", async () => {
    await t.as(staff, async (c) => {
      const id = await add(c, "tbl_staff", { fld_name: "Bo", fld_rate: 99 });
      const patched = await c.query("select data from public.patch_record($1, 'tbl_staff', $2, $3::jsonb, $4)", [shop, ids.ann, JSON.stringify({ fld_rate: 1, fld_phone: "+12045550199" }), ["fld_rate"]]);
      expect(patched.rows[0].data).toEqual({ fld_name: "Ann", fld_phone: "+12045550199" });
      await c.query("reset role");
      const stored = await c.query("select id, data from public.records where id = any($1::uuid[])", [[id, ids.ann]]);
      const of = (x: string) => stored.rows.find((r) => r.id === x).data;
      expect(of(id)).toEqual({ fld_name: "Bo" });
      expect(of(ids.ann).fld_rate).toBe(32);
    });
  });

  it("files attached to hidden details or to records staff can't see are kept from staff in storage", async () => {
    const f = (k: string) => `${shop}/${k}`;
    const file = (path: string) => ({ path, name: path.split("/").pop(), mime: "application/pdf", size: 10 });
    const files = { hidden: f("tbl_staff/a/contract.pdf"), shown: f("tbl_staff/b/photo.jpg"), payroll: f("tbl_payroll/c/stub.pdf"), theirs: f("tbl_hours/d/sheet.jpg"), fresh: f("tbl_staff/e/new.jpg") };
    for (const name of Object.values(files)) await t.db.query("insert into storage.objects (bucket_id, name) values ('record-files', $1)", [name]);
    await t.db.query(
      "insert into public.records (business_id, table_id, data, created_by) values ($1, 'tbl_staff', $2, null), ($1, 'tbl_payroll', $3, null), ($1, 'tbl_hours', $4, $5)",
      [shop, JSON.stringify({ fld_name: "Bo", fld_contract: [file(files.hidden)], fld_photo: [file(files.shown)] }), JSON.stringify({ fld_name: "Jan", fld_stub: [file(files.payroll)] }), JSON.stringify({ fld_name: "Wed", fld_sheet: [file(files.theirs)] }), staff2],
    );
    const visible = (who: string) =>
      t.as(who, async (c) => (await c.query("select name from storage.objects where bucket_id = 'record-files' and name like $1 || '/%' order by name", [shop])).rows.map((r) => r.name as string));
    const all = Object.values(files).sort();
    expect(await visible(owner)).toEqual(all);
    expect(await visible(admin)).toEqual(all);
    expect(await visible(staff)).toEqual([files.shown, files.fresh].sort());
    expect(await visible(staff2)).toEqual([files.shown, files.theirs, files.fresh].sort());
    // Nor can staff remove one.
    await t.as(staff, async (c) => {
      const r = await c.query("delete from storage.objects where bucket_id = 'record-files' and name = $1", [files.hidden]);
      expect(r.rowCount).toBe(0);
    });
    expect((await t.db.query("select count(*)::int as n from storage.objects where name = $1", [files.hidden])).rows[0].n).toBe(1);
    // Leave the records as the tests below expect them.
    await t.db.query("delete from public.records where business_id = $1 and data->>'fld_name' in ('Bo', 'Jan', 'Wed')", [shop]);
  });

  it("follows the setup when the owner changes it", async () => {
    const next = { ...bp, version: 2, tables: bp.tables.map((x) => (x.id === "tbl_payroll" ? { ...x, staffAccess: undefined } : x)) };
    await t.asCommit(owner, (c) => c.query("insert into public.blueprints (business_id, version, json) values ($1, 2, $2)", [shop, JSON.stringify(next)]));
    await t.as(staff, async (c) => {
      expect((await q(c, "tbl_payroll")).map((r) => r.data.fld_name)).toEqual(["Dec 15"]);
    });
    // The link into payroll isn't hidden any more either.
    const r = await t.db.query("select hidden from public.table_access where business_id = $1 and table_id = 'tbl_staff'", [shop]);
    expect(r.rows[0].hidden).toEqual(["fld_contract", "fld_rate"]);
  });

  it("people outside the business get nothing", async () => {
    const stranger = await t.newUser();
    await t.as(stranger, async (c) => {
      expect(await q(c, "tbl_staff")).toEqual([]);
      expect(await byId(c, "tbl_staff", [ids.ann])).toEqual([]);
      expect((await c.query("select * from public.patch_record($1, 'tbl_staff', $2, '{}'::jsonb, '{}')", [shop, ids.ann])).rows).toEqual([]);
    });
  });
});
