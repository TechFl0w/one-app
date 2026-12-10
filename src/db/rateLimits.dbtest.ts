/** Abuse limits (launch plan item 26): a counter per business, key and window, server-only. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let owner: string;
let a: string;
let b: string;
const hit = async (biz: string, key: string, limit = 3) => (await t.db.query("select public.hit_rate_limit($1, $2, $3, 600) as ok", [biz, key, limit])).rows[0].ok as boolean;

describe.skipIf(!testDbUrl)("rate limits", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    owner = await t.newUser();
    a = await t.createBusiness(owner, "A");
    b = await t.createBusiness(owner, "B");
  });
  afterAll(async () => {
    await t?.close();
  });

  it("allows up to the limit, then refuses; per business and key", async () => {
    expect([await hit(a, "booking"), await hit(a, "booking"), await hit(a, "booking"), await hit(a, "booking")]).toEqual([true, true, true, false]);
    expect(await hit(b, "booking")).toBe(true);
    expect(await hit(a, "contact")).toBe(true);
  });

  it("isn't callable by users", async () => {
    await expect(t.as(owner, (c) => c.query("select public.hit_rate_limit($1, 'x', 1, 60)", [a]))).rejects.toThrow(/permission denied/);
  });
});
