/** Health (launch plan item 25): heartbeats and the schema version are server-only. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let owner: string;

describe.skipIf(!testDbUrl)("health", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    owner = await t.newUser();
  });
  afterAll(async () => {
    await t?.close();
  });

  it("stores heartbeats and reports the schema version where the CLI applied migrations", async () => {
    await t.db.query("insert into public.system_heartbeats (name, at) values ('automations', now()) on conflict (name) do update set at = excluded.at");
    expect((await t.db.query("select count(*)::int as n from public.system_heartbeats")).rows[0].n).toBe(1);
    const v = (await t.db.query("select public.schema_version() as v")).rows[0].v;
    expect(v === null || /^\d+$/.test(v)).toBe(true);
  });

  it("isn't readable or callable by users", async () => {
    await expect(t.as(owner, (c) => c.query("select * from public.system_heartbeats"))).rejects.toThrow(/permission denied/);
    await expect(t.as(owner, (c) => c.query("select public.schema_version()"))).rejects.toThrow(/permission denied/);
  });
});
