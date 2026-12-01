/**
 * Moving to Clerk: users are Clerk ids (text) taken from the JWT subject, and accounts made with
 * Supabase Auth (uuid ids) are moved to their Clerk id on first sign-in. Run with `npm run test:db`.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;

describe.skipIf(!testDbUrl)("Clerk user ids", () => {
  beforeAll(async () => {
    t = await setupTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });

  it("reads the signed-in user from the JWT subject", async () => {
    const u = await t.newUser();
    await t.as(u, async (c) => {
      expect((await c.query("select public.current_user_id() as id")).rows[0].id).toBe(u);
    });
    await t.as(null, async (c) => {
      expect((await c.query("select public.current_user_id() as id")).rows[0].id).toBeNull();
    });
  });

  it("moves a Supabase Auth account to its Clerk id, once, server-side only", async () => {
    // An owner who signed up before Clerk: a uuid in auth.users that owns a business.
    const legacy = randomUUID();
    await t.db.query("insert into auth.users (id, email) values ($1, 'Mila@Example.com')", [legacy]);
    const biz = await t.createBusiness(await t.newUser(), "Placeholder");
    await t.db.query("insert into public.memberships (business_id, user_id, role) values ($1, $2, 'owner')", [biz, legacy]);
    await t.db.query("insert into public.owner_conversations (business_id, user_id) values ($1, $2)", [biz, legacy]);
    const clerk = await t.newUser();

    // Signed-in users can't look up or claim accounts themselves.
    await t.as(clerk, async (c) => {
      await expect(c.query("select public.legacy_user_id_for_email('mila@example.com')")).rejects.toThrow(/permission denied/);
    });
    await t.as(clerk, async (c) => {
      await expect(c.query("select public.claim_legacy_account($1, $2)", [legacy, clerk])).rejects.toThrow(/permission denied/);
    });
    // Before the move the Clerk user sees nothing.
    await t.as(clerk, async (c) => {
      expect((await c.query("select id from public.businesses where id = $1", [biz])).rows).toEqual([]);
    });

    await t.db.query("begin");
    await t.db.query("set local role service_role");
    const found = await t.db.query("select public.legacy_user_id_for_email('mila@example.com') as id");
    expect(found.rows[0].id).toBe(legacy);
    const moved = await t.db.query("select public.claim_legacy_account($1, $2) as n", [legacy, clerk]);
    expect(moved.rows[0].n).toBe(1);
    // Running it again changes nothing.
    expect((await t.db.query("select public.claim_legacy_account($1, $2) as n", [legacy, clerk])).rows[0].n).toBe(0);
    await t.db.query("commit");

    await t.as(clerk, async (c) => {
      expect((await c.query("select role from public.memberships where business_id = $1 and user_id = $2", [biz, clerk])).rows).toEqual([{ role: "owner" }]);
      expect((await c.query("select count(*)::int as n from public.owner_conversations where business_id = $1", [biz])).rows[0].n).toBe(1);
    });
  });
});
