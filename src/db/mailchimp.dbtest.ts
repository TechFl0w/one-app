/** Mailchimp connections: tokens are for the server only — owners can't read or write them directly. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let owner: string;
let biz: string;
let other: string;

describe.skipIf(!testDbUrl)("mailchimp connections", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    owner = await t.newUser();
    biz = await t.createBusiness(owner, "Polished");
    other = await t.createBusiness(owner, "Other");
  });

  afterAll(async () => {
    await t?.close();
  });

  it("the server stores one connection per business", async () => {
    await t.db.query("begin");
    await t.db.query("set local role service_role");
    await t.db.query("insert into public.mailchimp_connections (business_id, access_token, dc, api_endpoint) values ($1, 'tok', 'us21', 'https://us21.api.mailchimp.com')", [biz]);
    const r = await t.db.query("select audience_mode, status from public.mailchimp_connections where business_id = $1", [biz]);
    await t.db.query("commit");
    // Clients only go in when they agreed, until the owner says otherwise.
    expect(r.rows).toEqual([{ audience_mode: "consent", status: "ok" }]);
  });

  it("only Mailchimp API hosts can be stored", async () => {
    await expect(t.db.query("insert into public.mailchimp_connections (business_id, access_token, dc, api_endpoint) values ($1, 'tok', 'x', 'https://evil.example.com')", [other])).rejects.toThrow();
  });

  it("owners and visitors can't read or change the token", async () => {
    await expect(t.as(owner, (c) => c.query("select access_token from public.mailchimp_connections"))).rejects.toThrow(/permission denied/);
    await expect(t.as(owner, (c) => c.query("update public.mailchimp_connections set audience_mode = 'everyone'"))).rejects.toThrow(/permission denied/);
    await expect(t.as(null, (c) => c.query("select * from public.mailchimp_connections"))).rejects.toThrow(/permission denied/);
  });
});
