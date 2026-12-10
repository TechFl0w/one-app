/**
 * Custom domains can't be taken over: a host is served only after its business proved it owns
 * the domain, at most one business serves a host, and owners can't write the domain columns.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let alice: string; // tries to take over Bob's domain
let bob: string; // the real owner of bobsalon.com
let carol: string; // staff at Bob's
let aliceBiz: string;
let bobBiz: string;

const hosts = (domain: string) => JSON.stringify([{ host: domain, kind: "home" }, { host: `www.${domain}`, kind: "home" }, { host: `go.${domain}`, kind: "landing" }]);
const connect = (uid: string, biz: string, domain: string, h = hosts(domain)) =>
  t.asCommit(uid, (c) => c.query("select * from public.connect_site_domain($1, $2, 'go', true, $3::jsonb)", [biz, domain, h]));
const verify = async (biz: string) => {
  await t.db.query("begin");
  try {
    await t.db.query("set local role service_role");
    await t.db.query("select public.verify_site_domain($1)", [biz]);
    await t.db.query("commit");
  } catch (e) {
    await t.db.query("rollback");
    throw e;
  }
};
const route = (host: string) => t.as(null, async (c) => (await c.query("select slug, kind from public.site_for_host($1)", [host])).rows);

describe.skipIf(!testDbUrl)("site hosts", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    [alice, bob, carol] = [await t.newUser(), await t.newUser(), await t.newUser()];
    aliceBiz = await t.createBusiness(alice, "Alice's Salon");
    bobBiz = await t.createBusiness(bob, "Bob's Salon");
    await t.db.query("insert into public.memberships (business_id, user_id, role) values ($1, $2, 'staff')", [bobBiz, carol]);
    await t.asCommit(alice, (c) => c.query("insert into public.booking_pages (business_id, slug) values ($1, 'alices-salon')", [aliceBiz]));
    await t.asCommit(bob, (c) => c.query("insert into public.booking_pages (business_id, slug) values ($1, 'bobs-salon')", [bobBiz]));
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.db.query("delete from public.site_hosts");
    await t.db.query("update public.booking_pages set site_domain = null, site_domain_status = null");
  });

  it("serves nothing until the domain is verified", async () => {
    await connect(bob, bobBiz, "bobsalon.com");
    expect(await route("bobsalon.com")).toEqual([]);
    await verify(bobBiz);
    expect(await route("bobsalon.com")).toEqual([{ slug: "bobs-salon", kind: "home" }]);
    expect(await route("WWW.bobsalon.com")).toEqual([{ slug: "bobs-salon", kind: "home" }]);
    expect(await route("go.bobsalon.com")).toEqual([{ slug: "bobs-salon", kind: "landing" }]);
  });

  it("a business that typed the domain first doesn't get its traffic", async () => {
    await connect(alice, aliceBiz, "bobsalon.com"); // squatting, never verifies
    await connect(bob, bobBiz, "bobsalon.com"); // still allowed to claim it
    await verify(bobBiz);
    expect(await route("bobsalon.com")).toEqual([{ slug: "bobs-salon", kind: "home" }]);
  });

  it("can't claim www./go. of another business's domain to take its traffic", async () => {
    await connect(bob, bobBiz, "bobsalon.com");
    await verify(bobBiz);
    await connect(alice, aliceBiz, "go.bobsalon.com", JSON.stringify([{ host: "go.bobsalon.com", kind: "landing" }]));
    // Even if Alice somehow verified, the host is already served by Bob.
    await expect(verify(aliceBiz)).rejects.toThrow(/duplicate key/);
    expect(await route("go.bobsalon.com")).toEqual([{ slug: "bobs-salon", kind: "landing" }]);
  });

  it("rejects hosts that aren't on the domain", async () => {
    await expect(connect(alice, aliceBiz, "alice.com", JSON.stringify([{ host: "bobsalon.com", kind: "home" }]))).rejects.toThrow(/not on/);
    await expect(connect(alice, aliceBiz, "alice.com", JSON.stringify([{ host: "evilalice.com", kind: "home" }]))).rejects.toThrow(/not on/);
  });

  it("only owners and admins of that business can connect or disconnect", async () => {
    await expect(connect(alice, bobBiz, "alice.com")).rejects.toThrow(/owners and admins/);
    await expect(connect(carol, bobBiz, "bob.com")).rejects.toThrow(/owners and admins/);
    await connect(bob, bobBiz, "bobsalon.com");
    await verify(bobBiz);
    await expect(t.asCommit(alice, (c) => c.query("select public.disconnect_site_domain($1)", [bobBiz]))).rejects.toThrow(/owners and admins/);
    expect(await route("bobsalon.com")).toHaveLength(1);
  });

  it("disconnecting only releases hosts no other business claims", async () => {
    await connect(alice, aliceBiz, "bobsalon.com");
    await connect(bob, bobBiz, "bobsalon.com");
    await verify(bobBiz);
    const released = await t.asCommit(alice, async (c) => (await c.query("select * from public.disconnect_site_domain($1) as host", [aliceBiz])).rows);
    expect(released).toEqual([]); // Bob still uses them: they stay on the hosting project
    expect(await route("bobsalon.com")).toHaveLength(1);
    const mine = await t.asCommit(bob, async (c) => (await c.query("select * from public.disconnect_site_domain($1) as host", [bobBiz])).rows);
    expect(mine.map((r) => r.host).sort()).toEqual(["bobsalon.com", "go.bobsalon.com", "www.bobsalon.com"]);
    expect(await route("bobsalon.com")).toEqual([]);
  });

  it("owners can't write domain columns, the token or the test flag directly, nor verify", async () => {
    await connect(alice, aliceBiz, "alice.com");
    for (const sql of [
      "update public.booking_pages set site_domain_status = 'verified' where business_id = $1",
      "update public.booking_pages set site_domain = 'bobsalon.com' where business_id = $1",
      "update public.booking_pages set site_domain_token = 'x' where business_id = $1",
      "update public.booking_pages set slug = 'bobs-salon2' where business_id = $1",
      "update public.businesses set is_test = true where id = $1",
      "select public.verify_site_domain($1)",
    ]) {
      await expect(t.as(alice, (c) => c.query(sql, [aliceBiz])), sql).rejects.toThrow(/permission denied/);
    }
    await expect(t.as(alice, (c) => c.query("select * from public.site_hosts"))).rejects.toThrow(/permission denied/);
  });

  it("owners still edit their booking page and business name", async () => {
    await t.as(alice, async (c) => {
      await c.query("update public.booking_pages set enabled = false, intro = 'Hi', updated_at = now() where business_id = $1", [aliceBiz]);
      await c.query("update public.businesses set name = 'Alice & Co', ai_model = 'claude-sonnet-5-5' where id = $1", [aliceBiz]);
      const r = await c.query("select b.name, p.intro from public.businesses b join public.booking_pages p on p.business_id = b.id where b.id = $1", [aliceBiz]);
      expect(r.rows).toEqual([{ name: "Alice & Co", intro: "Hi" }]);
    });
  });
});
