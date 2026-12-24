/** CNH FieldOps connections: the refresh token sits in Vault, and only the server reaches any of it. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let owner: string;
let biz: string;
let other: string;

describe.skipIf(!testDbUrl)("cnh connections", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    owner = await t.newUser();
    biz = await t.createBusiness(owner, "JDD Farm");
    other = await t.createBusiness(owner, "Other");
  });

  afterAll(async () => {
    await t?.close();
  });

  it("keeps the refresh token in Vault, one FieldOps account per business", async () => {
    await t.db.query("insert into public.cnh_connections (business_id) values ($1)", [biz]);
    await t.db.query("select public.set_cnh_token($1, 'refresh-1')", [biz]);
    expect((await t.db.query("select public.cnh_token($1) v", [biz])).rows[0].v).toBe("refresh-1");
    await t.db.query("select public.set_cnh_token($1, 'refresh-2')", [biz]);
    expect((await t.db.query("select public.cnh_token($1) v", [biz])).rows[0].v).toBe("refresh-2");
    expect((await t.db.query("select public.cnh_token($1) v", [other])).rows[0].v).toBeNull();
    await expect(t.db.query("select public.set_cnh_token($1, 'x')", [other])).rejects.toThrow(/no such connection/);
    await expect(t.db.query("insert into public.cnh_connections (business_id) values ($1)", [biz])).rejects.toThrow();
    await expect(t.db.query("insert into public.cnh_connections (business_id, environment) values ($1, 'test')", [other])).rejects.toThrow();
    const vaultId = (await t.db.query("select token_vault_id from public.cnh_connections where business_id = $1", [biz])).rows[0].token_vault_id;
    await t.db.query("delete from public.cnh_connections where business_id = $1", [biz]);
    expect((await t.db.query("select count(*)::int n from vault.secrets where id = $1", [vaultId])).rows[0].n).toBe(0);
  });

  it("owners and visitors can't read or change any of it directly", async () => {
    await expect(t.as(owner, (c) => c.query("select * from public.cnh_connections"))).rejects.toThrow(/permission denied/);
    await expect(t.as(null, (c) => c.query("select * from public.cnh_connections"))).rejects.toThrow(/permission denied/);
    await expect(t.as(owner, (c) => c.query("select public.cnh_token($1)", [biz]))).rejects.toThrow(/permission denied/);
    await expect(t.as(owner, (c) => c.query("select public.set_cnh_token($1, 'x')", [biz]))).rejects.toThrow(/permission denied/);
  });
});
