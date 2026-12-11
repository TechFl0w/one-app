/**
 * The nightly integrity check (launch plan item 15) finds each kind of problem, per business, and
 * can't be run or read by users.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { demoBlueprint } from "@/demo/salon";
import type { Blueprint } from "@/schema/blueprint";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let owner: string;
let biz: string;
let clean: string;

const bp = structuredClone(demoBlueprint) as Blueprint;
Object.assign(bp.tables.find((x) => x.id === "tbl_clients")!.fields.find((f) => f.id === "fld_email")!, { unique: true });
bp.tables.find((x) => x.id === "tbl_clients")!.fields.push({ id: "fld_photo", label: "Photo", type: "file" } as never);

const raw = (b: string, table: string, data: unknown) => t.db.query("insert into public.records (id, business_id, table_id, data) values ($1, $2, $3, $4)", [randomUUID(), b, table, JSON.stringify(data)]);
const check = async (b: string) => (await t.db.query("select public.check_business_integrity($1) as n", [b])).rows[0].n as number;
const findings = async (b: string) => (await t.db.query("select kind, table_id, field_id, detail from public.integrity_findings where business_id = $1 order by kind, detail", [b])).rows;

describe.skipIf(!testDbUrl)("integrity check", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    owner = await t.newUser();
    biz = await t.createBusiness(owner, "Salon", bp);
    clean = await t.createBusiness(owner, "Clean", bp);
    await t.db.query("insert into storage.buckets (id, name) values ('record-files', 'record-files') on conflict do nothing");
    const file = (b: string, name: string) => `${b}/tbl_clients/${randomUUID()}/${name}`;
    const kept = file(biz, "kept.jpg");
    const gone = file(biz, "gone.jpg");
    const unused = file(biz, "unused.jpg");
    await t.db.query("insert into storage.objects (bucket_id, name, created_at) values ('record-files', $1, now() - interval '2 days'), ('record-files', $2, now() - interval '2 days'), ('record-files', $3, now())", [kept, unused, file(biz, "just-uploaded.jpg")]);

    // Problems the app would never write, planted past the triggers.
    await t.db.query("set session_replication_role = replica");
    await raw(biz, "tbl_clients", { fld_name: "Ana", fld_email: "ana@example.com", fld_photo: { path: kept, name: "kept.jpg" } });
    await raw(biz, "tbl_clients", { fld_name: "Ana again", fld_email: "ANA@example.com ", fld_photo: { path: gone, name: "gone.jpg" } });
    await raw(biz, "tbl_clients", { fld_name: 42, fld_vip: "yes" });
    await raw(biz, "tbl_clients", { fld_name: "Kept value", fld_removed_field: "still here" });
    await raw(biz, "tbl_gone", { anything: 1 });
    await raw(clean, "tbl_clients", { fld_name: "Bo", fld_email: "ana@example.com" });
    await t.db.query("set session_replication_role = default");
  });
  afterAll(async () => {
    await t?.close();
  });

  it("finds each kind of problem", async () => {
    const n = await check(biz);
    const f = await findings(biz);
    expect(n).toBe(f.length);
    const kinds = f.map((x) => `${x.kind}:${x.field_id ?? x.table_id}`);
    expect(kinds).toEqual(
      expect.arrayContaining(["bad_value:fld_name", "bad_value:fld_vip", "duplicate:fld_email", "orphan_table:tbl_gone", "missing_file:fld_photo", "unused_file:tbl_clients"]),
    );
    expect(f.filter((x) => x.kind === "unused_file").map((x) => x.detail)).toEqual([expect.stringMatching(/unused\.jpg$/)]);
    expect(f.some((x) => x.field_id === "fld_removed_field")).toBe(false); // removed fields' values are kept on purpose
    expect(f).toHaveLength(6);
  });

  it("is per business, and a second run replaces the findings", async () => {
    expect(await check(clean)).toBe(0);
    expect(await check(biz)).toBe(6);
    expect((await t.db.query("select business_id, findings from public.integrity_checks order by findings")).rows).toEqual([
      { business_id: clean, findings: 0 },
      { business_id: biz, findings: 6 },
    ]);
  });

  it("users can't run it or read the results", async () => {
    await expect(t.as(owner, (c) => c.query("select public.check_business_integrity($1)", [biz]))).rejects.toThrow(/permission denied/);
    await expect(t.as(owner, (c) => c.query("select * from public.integrity_findings"))).rejects.toThrow(/permission denied/);
  });
});
