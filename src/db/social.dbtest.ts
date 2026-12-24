/** YouTube (social) connections: the token sits in Vault, and only the server reaches any of it. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let owner: string;
let biz: string;
let other: string;

describe.skipIf(!testDbUrl)("social connections", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    owner = await t.newUser();
    biz = await t.createBusiness(owner, "History Bites");
    other = await t.createBusiness(owner, "Other");
  });

  afterAll(async () => {
    await t?.close();
  });

  it("keeps the refresh token in Vault, one channel per business", async () => {
    const conn = (await t.db.query("insert into public.social_connections (business_id, platform, account_id) values ($1, 'youtube', 'UC1') returning id", [biz])).rows[0].id as string;
    await t.db.query("select public.set_social_token($1, $2, 'refresh-1')", [biz, conn]);
    expect((await t.db.query("select public.social_token($1, $2) v", [biz, conn])).rows[0].v).toBe("refresh-1");
    // A new token replaces the old one in place.
    await t.db.query("select public.set_social_token($1, $2, 'refresh-2')", [biz, conn]);
    expect((await t.db.query("select public.social_token($1, $2) v", [biz, conn])).rows[0].v).toBe("refresh-2");
    // Another business can't read or set it.
    expect((await t.db.query("select public.social_token($1, $2) v", [other, conn])).rows[0].v).toBeNull();
    await expect(t.db.query("select public.set_social_token($1, $2, 'x')", [other, conn])).rejects.toThrow(/no such connection/);
    await expect(t.db.query("insert into public.social_connections (business_id, platform, account_id) values ($1, 'youtube', 'UC2')", [biz])).rejects.toThrow();
    // Disconnecting removes the token from Vault too.
    const vaultId = (await t.db.query("select token_vault_id from public.social_connections where id = $1", [conn])).rows[0].token_vault_id;
    await t.db.query("delete from public.social_connections where id = $1", [conn]);
    expect((await t.db.query("select count(*)::int n from vault.secrets where id = $1", [vaultId])).rows[0].n).toBe(0);
  });

  it("a new comment waits in the inbox; a scheduled video starts queued", async () => {
    const conn = (await t.db.query("insert into public.social_connections (business_id, platform, account_id) values ($1, 'youtube', 'UC3') returning id", [other])).rows[0].id as string;
    await t.db.query("insert into public.social_comments (business_id, connection_id, platform, external_id, body) values ($1, $2, 'youtube', 'c1', 'Great video')", [other, conn]);
    expect((await t.db.query("select status from public.social_comments where connection_id = $1", [conn])).rows).toEqual([{ status: "new" }]);
    await t.db.query("insert into public.social_posts (business_id, connection_id, platform, title, file_path, file_name, file_size) values ($1, $2, 'youtube', 'The fall of Rome', 'p', 'rome.mp4', 10)", [other, conn]);
    expect((await t.db.query("select status, privacy from public.social_posts where connection_id = $1", [conn])).rows).toEqual([{ status: "queued", privacy: "public" }]);
    await expect(t.db.query("insert into public.social_posts (business_id, connection_id, platform, title, file_path, file_name, file_size) values ($1, $2, 'youtube', '', 'p', 'x.mp4', 10)", [other, conn])).rejects.toThrow();
  });

  it("owners and visitors can't read or change any of it directly", async () => {
    for (const table of ["social_connections", "social_posts", "social_comments", "social_stats"]) {
      await expect(t.as(owner, (c) => c.query(`select * from public.${table}`))).rejects.toThrow(/permission denied/);
      await expect(t.as(null, (c) => c.query(`select * from public.${table}`))).rejects.toThrow(/permission denied/);
    }
    await expect(t.as(owner, (c) => c.query("select public.social_token($1, gen_random_uuid())", [biz]))).rejects.toThrow(/permission denied/);
    await expect(t.as(owner, (c) => c.query("select public.set_social_token($1, gen_random_uuid(), 'x')", [biz]))).rejects.toThrow(/permission denied/);
  });
});
