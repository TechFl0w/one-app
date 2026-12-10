/** site_for_host: which site a custom host shows, its landing front page, and old addresses forwarding. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emptyBlueprint } from "@/schema/blueprint";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let biz: string;
let other: string;
let owner: string;

const page = (id: string, slug: string) => ({ id, slug, title: slug, sections: [] });
const lookup = async (host: string) => (await t.db.query("select * from public.site_for_host($1)", [host])).rows[0] ?? null;
/** The hosts a business serves (site_hosts), verified unless said otherwise. */
const hosts = async (id: string, list: { host: string; kind?: string; verified?: boolean }[]) => {
  await t.db.query("delete from public.site_hosts where business_id = $1", [id]);
  for (const h of list) await t.db.query("insert into public.site_hosts (host, business_id, kind, verified_at) values ($1, $2, $3, $4)", [h.host, id, h.kind ?? "landing", h.verified === false ? null : new Date()]);
};
const set = (id: string, cols: Record<string, unknown>) =>
  t.db.query(`update public.booking_pages set ${Object.keys(cols).map((k, i) => `${k} = $${i + 2}`).join(", ")} where business_id = $1`, [id, ...Object.values(cols)]);

describe.skipIf(!testDbUrl)("site_for_host", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    const bp = { ...emptyBlueprint({ name: "Van Chiro", type: "other", timezone: "UTC" }), site: { enabled: true, sections: [], pages: [page("lp_headache", "headache"), page("lp_westendchiro", "westendchiro")] } };
    owner = await t.newUser();
    biz = await t.createBusiness(owner, "Van Chiro", bp);
    other = await t.createBusiness(await t.newUser(), "Other");
    await t.db.query("insert into public.booking_pages (business_id, slug) values ($1, 'van-chiro'), ($2, 'other-biz') on conflict (business_id) do nothing", [biz, other]);
    await t.db.query("update public.booking_pages set slug = case when business_id = $1 then 'van-chiro' else 'other-biz' end where business_id in ($1, $2)", [biz, other]);
    await set(biz, { site_domain: "headaches.dralexadykun.com", site_domain_landing: "", site_domain_root: false, site_domain_status: "verified" });
    await hosts(biz, [{ host: "headaches.dralexadykun.com" }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it("opens the chosen landing page at the front, else none with several", async () => {
    expect(await lookup("headaches.dralexadykun.com")).toMatchObject({ slug: "van-chiro", kind: "landing", landing_home: null });
    await set(biz, { site_domain_front: "lp_headache" });
    expect(await lookup("HEADACHES.dralexadykun.com")).toMatchObject({ kind: "landing", landing_home: "headache" });
  });

  it("an old landing address shows the pages until the new one is live, then forwards", async () => {
    await set(biz, { site_domain: "dralexadykun.com", site_domain_landing: "go", site_domain_status: "pending", site_domain_forwards: ["headaches.dralexadykun.com"] });
    await hosts(biz, [{ host: "go.dralexadykun.com", verified: false }]);
    expect(await lookup("headaches.dralexadykun.com")).toMatchObject({ slug: "van-chiro", kind: "landing", landing_home: "headache" });
    // Not served until the business proved it owns the domain.
    expect(await lookup("go.dralexadykun.com")).toBeNull();
    await hosts(biz, [{ host: "go.dralexadykun.com" }]);
    expect(await lookup("go.dralexadykun.com")).toMatchObject({ kind: "landing" });
    await set(biz, { site_domain_status: "verified" });
    expect(await lookup("headaches.dralexadykun.com")).toMatchObject({ kind: "forward", forward_to: "go.dralexadykun.com" });
    expect(await lookup("dralexadykun.com")).toBeNull();
  });

  it("a business using the address now wins over one that used to, once it has verified it", async () => {
    await set(other, { site_domain: "headaches.dralexadykun.com", site_domain_landing: "", site_domain_root: false, site_domain_status: "pending" });
    await hosts(other, [{ host: "headaches.dralexadykun.com", verified: false }]);
    expect(await lookup("headaches.dralexadykun.com")).toMatchObject({ slug: "van-chiro", kind: "forward" });
    await hosts(other, [{ host: "headaches.dralexadykun.com" }]);
    expect(await lookup("headaches.dralexadykun.com")).toMatchObject({ slug: "other-biz", kind: "landing" });
    await hosts(other, []);
  });

  it("only keeps forwarding addresses the business itself had live", async () => {
    const connect = (forwards: string[], commit = false) =>
      (commit ? t.asCommit : t.as)(owner, (c) =>
        c.query("select * from public.connect_site_domain($1, 'dralexadykun.com', 'offers', false, '[{\"host\":\"offers.dralexadykun.com\",\"kind\":\"landing\"}]'::jsonb, $2, 'lp_headache')", [biz, forwards]),
      );
    await expect(connect(["someone-else.com"])).rejects.toThrow(/never live/);
    // go. was live (verified) and headaches. is already forwarded: both may stay on.
    const dropped = await connect(["go.dralexadykun.com", "headaches.dralexadykun.com"], true);
    expect(dropped.rows).toEqual([]);
    const row = (await t.db.query("select site_domain_forwards, site_domain_front from public.booking_pages where business_id = $1", [biz])).rows[0];
    expect(row).toEqual({ site_domain_forwards: expect.arrayContaining(["go.dralexadykun.com", "headaches.dralexadykun.com"]), site_domain_front: "lp_headache" });
    // Dropping one returns it for the hosting project (nobody else uses it).
    const gone = await t.as(owner, (c) => c.query("select * from public.drop_site_forward($1, 'go.dralexadykun.com')", [biz]));
    expect(gone.rows.map((r) => Object.values(r)[0])).toEqual(["go.dralexadykun.com"]);
  });

  it("keeps at most ten old addresses", async () => {
    await expect(set(biz, { site_domain_forwards: Array.from({ length: 11 }, (_, i) => `l${i}.example.com`) })).rejects.toThrow(/check constraint/);
  });
});
