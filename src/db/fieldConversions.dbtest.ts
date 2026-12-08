/**
 * Changing a field's type converts its stored values in the same transaction (launch plan item 16):
 * values that convert are rewritten, the rest are cleared, undo puts every one of them back, and
 * none of it fires automations or reaches another business.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { demoBlueprint } from "@/demo/salon";
import { changedFields, convertRecords } from "@/engine/convert";
import type { Blueprint } from "@/schema/blueprint";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let owner: string;
let staff: string;
let biz: string;
let otherBiz: string;
let otherOwner: string;

const base = demoBlueprint as Blueprint;
const table = base.tables.find((x) => x.fields.some((f) => f.type === "long_text"))!;
const field = table.fields.find((f) => f.type === "long_text")!;

/** The setup at `version` with the field turned into a number. */
const asNumber = (version: number): Blueprint => {
  const next = structuredClone(base);
  next.version = version;
  const f = next.tables.find((x) => x.id === table.id)!.fields.find((x) => x.id === field.id)!;
  Object.assign(f, { type: "number" });
  return next;
};
const values = async (b: string) =>
  Object.fromEntries((await t.db.query("select id, data -> $2 as v from public.records where business_id = $1 order by id", [b, field.id])).rows.map((r) => [r.id, r.v]));
const insert = (b: string, v: string) =>
  t.db.query("insert into public.records (id, business_id, table_id, data) values ($1, $2, $3, $4) returning id", [randomUUID(), b, table.id, JSON.stringify({ [field.id]: v })]).then((r) => r.rows[0].id as string);
const commit = (uid: string, b: string, expected: number, bp: Blueprint, changes: unknown, undoes: string | null = null) =>
  t.asCommit(uid, (c) =>
    c
      .query("select public.commit_blueprint_version($1, $2, $3::jsonb, $4, 'Change a field', '{}', '{}', $5, $6::jsonb) as id", [b, expected, JSON.stringify(bp), undoes ? "undo" : "ui", undoes, JSON.stringify(changes)])
      .then((r) => r.rows[0].id as string),
  );

describe.skipIf(!testDbUrl)("field conversions", () => {
  let ids: { twelve: string; word: string; seven: string };
  let otherId: string;

  beforeAll(async () => {
    t = await setupTestDb();
    [owner, staff, otherOwner] = [await t.newUser(), await t.newUser(), await t.newUser()];
    biz = await t.createBusiness(owner, "Salon", base);
    otherBiz = await t.createBusiness(otherOwner, "Other", base);
    await t.db.query("insert into public.memberships (business_id, user_id, role) values ($1, $2, 'staff')", [biz, staff]);
    await t.db.query("set session_replication_role = replica");
    ids = { twelve: await insert(biz, "12"), word: await insert(biz, "twelve"), seven: await insert(biz, "7") };
    otherId = await insert(otherBiz, "12");
    await t.db.query("set session_replication_role = default");
  });
  afterAll(async () => {
    await t?.close();
  });

  it("converts and clears in the same commit, without firing automations, and undo restores everything", async () => {
    const next = asNumber(2);
    const [change] = changedFields(base, next);
    const rows = (await t.db.query("select id, data from public.records where business_id = $1", [biz])).rows;
    const { changes, problems } = convertRecords(change, rows);
    expect(problems.map((p) => p.recordId)).toEqual([ids.word]);

    // Someone edits "7" after the app read it: that record is left alone.
    await t.db.query("update public.records set data = jsonb_set(data, $2, '\"8\"') where id = $1", [ids.seven, `{${field.id}}`]);
    const eventsBefore = (await t.db.query("select count(*)::int as n from public.record_events where business_id = $1", [biz])).rows[0].n;

    const hid = await commit(owner, biz, 1, next, changes);
    expect(await values(biz)).toMatchObject({ [ids.twelve]: 12, [ids.word]: null, [ids.seven]: "8" });
    expect((await t.db.query("select count(*)::int as n from public.record_events where business_id = $1", [biz])).rows[0].n).toBe(eventsBefore);
    const stored = (await t.db.query("select record_changes from public.blueprint_history where id = $1", [hid])).rows[0].record_changes;
    expect(stored.map((c: { id: string }) => c.id).sort()).toEqual([ids.twelve, ids.word].sort());

    const back = structuredClone(base);
    back.version = 3;
    await commit(owner, biz, 2, back, [], hid);
    expect(await values(biz)).toMatchObject({ [ids.twelve]: "12", [ids.word]: "twelve", [ids.seven]: "8" });
  });

  it("can't reach another business's records, and staff can't change the setup", async () => {
    const next = asNumber(4);
    const changes = [{ id: otherId, table: table.id, field: field.id, before: "12", after: 12 }];
    await commit(owner, biz, 3, next, changes);
    expect(await values(otherBiz)).toEqual({ [otherId]: "12" });
    await expect(commit(staff, biz, 4, asNumber(5), [])).rejects.toThrow(/row-level security|permission/);
  });

  it("the helper isn't callable through the API", async () => {
    await expect(t.as(owner, (c) => c.query("select public.apply_record_changes($1, '[]')", [biz]))).rejects.toThrow(/does not exist/);
  });
});
