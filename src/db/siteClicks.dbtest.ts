/** Website clicks: counted by the server only, read by owners and admins, labels capped per page and day. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let owner: string;
let staff: string;
let biz: string;

const click = (page: string, kind: string, label: string) => t.db.query("select public.count_site_click($1, $2, $3, $4)", [biz, page, kind, label]);

describe.skipIf(!testDbUrl)("site_page_clicks", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    [owner, staff] = [await t.newUser(), await t.newUser()];
    biz = await t.createBusiness(owner, "Van Chiro");
    await t.db.query("insert into public.memberships (business_id, user_id, role) values ($1, $2, 'staff')", [biz, staff]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it("adds up clicks per page, kind and label", async () => {
    await click("lp_headache", "book", "Book with Jane");
    await click("lp_headache", "book", "  Book   with Jane ");
    await click("lp_headache", "event", "Quiz started");
    const rows = (await t.db.query("select kind, label, clicks from public.site_page_clicks where business_id = $1 order by kind", [biz])).rows;
    expect(rows).toEqual([{ kind: "book", label: "Book with Jane", clicks: 2 }, { kind: "event", label: "Quiz started", clicks: 1 }]);
  });

  it("rejects unknown kinds and pages", async () => {
    await expect(click("lp_headache", "hack", "x")).rejects.toThrow(/check constraint/);
    await expect(click("../etc", "book", "x")).rejects.toThrow(/check constraint/);
  });

  it("keeps at most 100 labels per page a day; the rest count as Other", async () => {
    for (let i = 0; i < 110; i++) await click("lp_many", "section", `Link ${i}`);
    const r = (await t.db.query("select count(*)::int n, sum(clicks) filter (where label = 'Other')::int other from public.site_page_clicks where page_id = 'lp_many'")).rows[0];
    expect(r).toEqual({ n: 101, other: 10 });
  });

  it("owners read; staff and visitors can't read or write", async () => {
    await t.as(owner, async (c) => expect((await c.query("select * from public.site_page_clicks where page_id = 'lp_headache'")).rows).toHaveLength(2));
    await t.as(staff, async (c) => expect((await c.query("select * from public.site_page_clicks")).rows).toEqual([]));
    await expect(t.as(owner, (c) => c.query("select public.count_site_click($1, 'home', 'book', 'x')", [biz]))).rejects.toThrow(/permission denied/);
    await expect(t.as(owner, (c) => c.query("insert into public.site_page_clicks (business_id, page_id, day, kind, label) values ($1, 'home', current_date, 'book', 'x')", [biz]))).rejects.toThrow(/permission denied|row-level security/);
  });
});
