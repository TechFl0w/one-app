/**
 * The database checks record values against the business's setup (check_record_values): what the
 * app accepts is stored, what it would refuse is refused — whoever writes — and nothing can link
 * to, or point at files of, another business.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { demoBlueprint } from "@/demo/salon";
import { TEMPLATES } from "@/templates";
import { resolveSeed } from "@/templates/types";
import { sampleRecords } from "@/engine/sampleRecords";
import { validateRecordInput, tableOrThrow } from "@/engine/records";
import type { Blueprint } from "@/schema/blueprint";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let owner: string;
let other: string;
let biz: string;
let otherBiz: string;

const bp = demoBlueprint as Blueprint;
const sc = bp.scheduling!;
const clients = sc.clients.table;
const tbl = (id: string) => bp.tables.find((x) => x.id === id)!;

const insert = (c: Client, business: string, table: string, data: Record<string, unknown>, id: string = randomUUID()) =>
  c.query("insert into public.records (id, business_id, table_id, data) values ($1, $2, $3, $4)", [id, business, table, JSON.stringify(data)]).then(() => id);

describe.skipIf(!testDbUrl)("record values", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    [owner, other] = [await t.newUser(), await t.newUser()];
    biz = await t.createBusiness(owner, "Salon", demoBlueprint);
    otherBiz = await t.createBusiness(other, "Other salon", demoBlueprint);
  });
  afterAll(async () => {
    await t?.close();
  });

  it("stores everything the app accepts, for every template", async () => {
    let stored = 0;
    for (const template of TEMPLATES) {
      const { blueprint, seed } = template.build({ name: "Test Co", timezone: "UTC" }, {});
      const b = await t.createBusiness(owner, `T ${template.id}`, blueprint);
      // Starter records, as sign-up stores them.
      const ids = new Map<string, string>();
      for (const s of seed) {
        const data = validateRecordInput(tableOrThrow(blueprint, s.table), resolveSeed(s.data, ids), "create");
        const id = await t.asCommit(owner, (c) => insert(c, b, s.table, data));
        if (s.ref) ids.set(s.ref, id);
      }
      // Sample records of every table (links between them, so: without links first, then with).
      // Sample ids are the same for every setup: give this business its own.
      const fresh = new Map<string, string>(); // sample id → this business's id
      const remap = (v: unknown): unknown => (typeof v === "string" && fresh.has(v) ? fresh.get(v) : Array.isArray(v) ? v.map(remap) : v);
      const sample = sampleRecords(blueprint, new Date("2026-12-01T12:00:00Z"));
      for (const r of sample) fresh.set(r.id, randomUUID());
      const rows = sample.map((r) => ({ ...r, id: fresh.get(r.id)!, data: Object.fromEntries(Object.entries(r.data).map(([k, v]) => [k, remap(v)])) }));
      const valid = rows.flatMap((r) => {
        try {
          return [{ ...r, data: validateRecordInput(tableOrThrow(blueprint, r.tableId), r.data, "create") }];
        } catch {
          return []; // the app wouldn't store it either
        }
      });
      for (const r of valid) {
        const links = new Set(tableOrThrow(blueprint, r.tableId).fields.filter((f) => f.type === "link").map((f) => f.id));
        const first = Object.fromEntries(Object.entries(r.data).filter(([k]) => !links.has(k)));
        await t.asCommit(owner, (c) => insert(c, b, r.tableId, first, r.id)).catch((e: Error) => {
          throw new Error(`${template.id} ${r.tableId}: ${e.message}`);
        });
      }
      for (const r of valid) {
        await t
          .asCommit(owner, (c) => c.query("update public.records set data = $1 where id = $2", [JSON.stringify(r.data), r.id]))
          .catch((e: Error) => {
            throw new Error(`${template.id} ${r.tableId} (links): ${e.message}`);
          });
      }
      stored += valid.length + seed.length;
    }
    expect(stored).toBeGreaterThan(100);
  }, 120000);

  it("refuses values that don't fit their field, whoever writes", async () => {
    const name = tbl(clients).primaryField!;
    const number = bp.tables.flatMap((x) => x.fields.map((f) => ({ table: x.id, f }))).find((x) => x.f.type === "money" || x.f.type === "number")!;
    const status = bp.tables.flatMap((x) => x.fields.map((f) => ({ table: x.id, f }))).find((x) => x.f.type === "status")!;
    const cases: [string, Record<string, unknown>, RegExp][] = [
      [clients, { fld_nope: "x" }, /Unknown field fld_nope/],
      [clients, { [name]: 42 }, /must be text/],
      [clients, { [name]: "x".repeat(1001) }, /too long/],
      [number.table, { [number.f.id]: "12" }, /must be a number/],
      [status.table, { [status.f.id]: "opt_made_up" }, /one of the field's options/],
    ];
    for (const [table, data, msg] of cases) {
      await expect(t.as(owner, (c) => insert(c, biz, table, data)), JSON.stringify(data)).rejects.toThrow(msg);
    }
    await expect(t.as(owner, (c) => insert(c, biz, "tbl_not_in_setup", {}))).rejects.toThrow(/isn't part of this business's setup/);
    // The service role (server code, automations) is held to the same rules.
    await t.db.query("begin");
    await t.db.query("set local role service_role");
    await expect(insert(t.db, biz, clients, { [name]: 42 })).rejects.toThrow(/must be text/);
    await t.db.query("rollback");
  });

  it("links only to records of the same business and the linked table", async () => {
    const link = bp.tables.flatMap((x) => x.fields.filter((f) => f.type === "link").map((f) => ({ table: x.id, f: f as { id: string; to: string; multiple?: boolean } })))[0];
    const mine = await t.asCommit(owner, (c) => insert(c, biz, link.f.to, {}));
    const theirs = await t.asCommit(other, (c) => insert(c, otherBiz, link.f.to, {}));
    const wrongTable = await t.asCommit(owner, (c) => insert(c, biz, bp.tables.find((x) => x.id !== link.f.to)!.id, {}));
    const v = (id: string) => (link.f.multiple ? [id] : id);
    await t.as(owner, (c) => insert(c, biz, link.table, { [link.f.id]: v(mine) }));
    await expect(t.as(owner, (c) => insert(c, biz, link.table, { [link.f.id]: v(theirs) }))).rejects.toThrow(/doesn't exist/);
    await expect(t.as(owner, (c) => insert(c, biz, link.table, { [link.f.id]: v(wrongTable) }))).rejects.toThrow(/doesn't exist/);
    await expect(t.as(owner, (c) => insert(c, biz, link.table, { [link.f.id]: v(randomUUID()) }))).rejects.toThrow(/doesn't exist/);
  });

  it("points only at files in the business's own folder", async () => {
    const file = bp.tables.flatMap((x) => x.fields.filter((f) => f.type === "file").map((f) => ({ table: x.id, f: f as { id: string; multiple?: boolean } })))[0];
    if (!file) return;
    const v = (path: string) => (file.f.multiple ? [{ path, name: "a.png" }] : { path, name: "a.png" });
    await t.as(owner, (c) => insert(c, biz, file.table, { [file.f.id]: v(`${biz}/${file.table}/f1/a.png`) }));
    for (const path of [`${otherBiz}/${file.table}/f1/a.png`, `${biz}/../${otherBiz}/a.png`, `${biz}/x/a.png`]) {
      await expect(t.as(owner, (c) => insert(c, biz, file.table, { [file.f.id]: v(path) })), path).rejects.toThrow(/file of this business/);
    }
  });

  it("keeps values of removed fields and only checks what a write changes", async () => {
    const name = tbl(clients).primaryField!;
    const id = await t.asCommit(owner, (c) => insert(c, biz, clients, { [name]: "Ava" }));
    // A field that was removed from the setup since (its data stays, hidden).
    await t.db.query("begin");
    await t.db.query("set local session_replication_role = replica"); // stored back when the field existed
    await t.db.query("update public.records set data = data || '{\"fld_removed\": 1}' where id = $1", [id]);
    await t.db.query("commit");
    await t.as(owner, (c) => c.query("update public.records set data = data || $1 where id = $2", [JSON.stringify({ [name]: "Ava B" }), id]));
    await expect(t.as(owner, (c) => c.query("update public.records set data = data || '{\"fld_removed\": 2}' where id = $1", [id]))).rejects.toThrow(/Unknown field/);
  });

  it("follows the setup as it changes", async () => {
    const b = await t.createBusiness(owner, "Changing", demoBlueprint);
    await expect(t.as(owner, (c) => insert(c, b, clients, { fld_new_field: "x" }))).rejects.toThrow(/Unknown field/);
    const next = structuredClone(demoBlueprint) as Blueprint;
    next.version = 2;
    tableOrThrow(next, clients).fields.push({ id: "fld_new_field", label: "New", type: "text" } as never);
    await t.asCommit(owner, (c) => c.query("select public.commit_blueprint_version($1, 1, $2::jsonb, 'ui', 'Add a field', '{}', '{}')", [b, JSON.stringify(next)]));
    await t.as(owner, (c) => insert(c, b, clients, { fld_new_field: "x" }));
  });

  it("another business's member gets no hint about this business's setup", async () => {
    // Same refusal as row-level security, before any check that could reveal tables or fields.
    await expect(t.as(other, (c) => insert(c, biz, "tbl_not_in_setup", {}))).rejects.toThrow(/row-level security/);
    await expect(t.as(other, (c) => insert(c, biz, clients, { fld_nope: 1 }))).rejects.toThrow(/row-level security/);
  });
});
