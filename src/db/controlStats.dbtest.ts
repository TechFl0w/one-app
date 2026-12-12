/** Control center AI stats: summed in the database, readable only by the service role. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let owner: string;
let biz: string;

describe.skipIf(!testDbUrl)("control AI stats", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    owner = await t.newUser();
    biz = await t.createBusiness(owner, "Salon");
    const add = (user: string | null, model: string, cost: number, at: string) =>
      t.db.query("insert into public.ai_usage (business_id, user_id, model, requests, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, created_at) values ($1, $2, $3, 2, 100, 50, 300, 0, $4, $5)", [biz, user, model, cost, at]);
    await add(owner, "claude-opus-5-5", 1.5, "2026-12-10T09:00:00Z");
    await add(owner, "claude-opus-5-5", 0.5, "2026-12-10T18:00:00Z");
    await add(null, "claude-haiku-5-5", 0.1, "2026-12-10T19:00:00Z");
    await add(owner, "claude-opus-5-5", 4, "2026-11-20T09:00:00Z");
  });
  afterAll(async () => {
    await t?.close();
  });

  it("sums per day, business, model and owner/customer", async () => {
    const { rows } = await t.db.query("select day::text, model, customer, turns::int, requests::int, input_tokens::int, cache_read_tokens::int, cost_usd::float from public.control_ai_daily('2026-12-01') order by model");
    expect(rows).toEqual([
      { day: "2026-12-10", model: "claude-haiku-5-5", customer: true, turns: 1, requests: 2, input_tokens: 100, cache_read_tokens: 300, cost_usd: 0.1 },
      { day: "2026-12-10", model: "claude-opus-5-5", customer: false, turns: 2, requests: 4, input_tokens: 200, cache_read_tokens: 600, cost_usd: 2 },
    ]);
    const { rows: months } = await t.db.query("select month::text, cost_usd::float from public.control_ai_monthly() order by month");
    expect(months).toEqual([{ month: "2026-11-01", cost_usd: 4 }, { month: "2026-12-01", cost_usd: 2.1 }]);
  });

  it("is not callable by signed-in users", async () => {
    await expect(t.as(owner, (c) => c.query("select * from public.control_ai_daily('2026-01-01')"))).rejects.toThrow(/permission denied/);
    await expect(t.as(owner, (c) => c.query("select * from public.control_ai_monthly()"))).rejects.toThrow(/permission denied/);
  });
});
