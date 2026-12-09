/** site_for_host: which site a custom host shows, its landing front page, and old addresses forwarding. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emptyBlueprint } from "@/schema/blueprint";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let biz: string;
let other: string;

const page = (id: string, slug: string) => ({ id, slug, title: slug, sections: [] });
const lookup = async (host: string) => (await t.db.query("select * from public.site_for_host($1)", [host])).rows[0] ?? null;
const set = (id: string, cols: Record<string, unknown>) =>
  t.db.query(`update public.booking_pages set ${Object.keys(cols).map((k, i) => `${k} = $${i + 2}`).join(", ")} where business_id = $1`, [id, ...Object.values(cols)]);

describe.skipIf(!testDbUrl)("site_for_host", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    const bp = { ...emptyBlueprint({ name: "Van Chiro", type: "other", timezone: "UTC" }), site: { enabled: true, sections: [], pages: [page("lp_headache", "headache"), page("lp_westendchiro", "westendchiro")] } };
    biz = await t.createBusiness(await t.newUser(), "Van Chiro", bp);
    other = await t.createBusiness(await t.newUser(), "Other");
    await t.db.query("insert into public.booking_pages (business_id, slug) values ($1, 'van-chiro'), ($2, 'other-biz') on conflict (business_id) do nothing", [biz, other]);
    await t.db.query("update public.booking_pages set slug = case when business_id = $1 then 'van-chiro' else 'other-biz' end where business_id in ($1, $2)", [biz, other]);
    await set(biz, { site_domain: "headaches.dralexadykun.com", site_domain_landing: "", site_domain_root: false, site_domain_status: "verified" });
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
    expect(await lookup("headaches.dralexadykun.com")).toMatchObject({ slug: "van-chiro", kind: "landing", landing_home: "headache" });
    expect(await lookup("go.dralexadykun.com")).toMatchObject({ kind: "landing" });
    await set(biz, { site_domain_status: "verified" });
    expect(await lookup("headaches.dralexadykun.com")).toMatchObject({ kind: "forward", forward_to: "go.dralexadykun.com" });
    expect(await lookup("dralexadykun.com")).toBeNull();
  });

  it("a business using the address now wins over one that used to", async () => {
    await set(other, { site_domain: "headaches.dralexadykun.com", site_domain_landing: "", site_domain_root: false, site_domain_status: "pending" });
    expect(await lookup("headaches.dralexadykun.com")).toMatchObject({ slug: "other-biz", kind: "landing" });
  });

  it("keeps at most ten old addresses", async () => {
    await expect(set(biz, { site_domain_forwards: Array.from({ length: 11 }, (_, i) => `l${i}.example.com`) })).rejects.toThrow(/check constraint/);
  });
});
