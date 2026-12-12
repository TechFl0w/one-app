/** Feature requests: owners and admins pass them on for their own business; only the platform sets the status. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let owner: string;
let staff: string;
let biz: string;
const add = (status = "new") => `insert into public.feature_requests (business_id, kind, topic, detail, status) values ($1, 'integration', 'Instagram', 'Post photos', '${status}')`;

describe.skipIf(!testDbUrl)("feature requests", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    [owner, staff] = [await t.newUser(), await t.newUser()];
    biz = await t.createBusiness(owner, "Salon");
    await t.db.query("insert into public.memberships (business_id, user_id, role) values ($1, $2, 'staff')", [biz, staff]);
  });
  afterAll(async () => {
    await t?.close();
  });

  it("lets owners add requests, not staff, and never with a status already set", async () => {
    await t.asCommit(owner, (c) => c.query(add(), [biz]));
    await expect(t.as(staff, (c) => c.query(add(), [biz]))).rejects.toThrow(/row-level security/);
    await expect(t.as(owner, (c) => c.query(add("done"), [biz]))).rejects.toThrow(/row-level security/);
    await expect(t.as(owner, (c) => c.query("insert into public.feature_requests (business_id, kind, topic, detail, resolution) values ($1, 'feature', 'X thing', 'y', 'built!')", [biz]))).rejects.toThrow(/row-level security/);
  });

  it("doesn't let owners change or delete them", async () => {
    await t.asCommit(owner, (c) => c.query("update public.feature_requests set status = 'done'"));
    await t.asCommit(owner, (c) => c.query("delete from public.feature_requests"));
    expect((await t.db.query("select status from public.feature_requests where business_id = $1", [biz])).rows).toEqual([{ status: "new" }]);
  });
});
