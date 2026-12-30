/** Record files in Supabase Storage: each business's folder is readable and writable by its members only. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let alice: string;
let bob: string;
let salon: string;
let garage: string;

describe.skipIf(!testDbUrl)("record files", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    [alice, bob] = [await t.newUser(), await t.newUser()];
    salon = await t.createBusiness(alice, "Alice's Salon");
    garage = await t.createBusiness(bob, "Bob's Garage");
    await t.db.query("insert into storage.objects (bucket_id, name) values ('record-files', $1)", [`${garage}/tbl_photos/x/van.jpg`]);
  });
  afterAll(async () => {
    await t?.close();
  });

  it("is a private bucket", async () => {
    const r = await t.db.query("select public, file_size_limit from storage.buckets where id = 'record-files'");
    expect(r.rows).toEqual([{ public: false, file_size_limit: "2147483648" }]);
  });

  it("members upload into their own business's folder only", async () => {
    await t.as(alice, async (c) => {
      await c.query("insert into storage.objects (bucket_id, name) values ('record-files', $1)", [`${salon}/tbl_photos/a/chair.jpg`]);
    });
    await expect(t.as(alice, (c) => c.query("insert into storage.objects (bucket_id, name) values ('record-files', $1)", [`${garage}/tbl_photos/a/x.jpg`]))).rejects.toThrow(/row-level security/);
    await expect(t.as(alice, (c) => c.query("insert into storage.objects (bucket_id, name) values ('record-files', 'not-a-business/a/b/c.jpg')"))).rejects.toThrow(/row-level security/);
    await expect(t.as(null, (c) => c.query("insert into storage.objects (bucket_id, name) values ('record-files', $1)", [`${salon}/t/a/x.jpg`]))).rejects.toThrow();
  });

  it("nobody sees another business's files", async () => {
    await t.as(alice, async (c) => {
      const r = await c.query("select name from storage.objects where bucket_id = 'record-files'");
      expect(r.rows).toEqual([]);
    });
    await t.as(bob, async (c) => {
      const r = await c.query("select name from storage.objects where bucket_id = 'record-files'");
      expect(r.rows.map((x) => x.name)).toEqual([`${garage}/tbl_photos/x/van.jpg`]);
    });
  });
  it("business_pictures lists a member's own business's pictures only", async () => {
    await t.db.query("insert into storage.objects (bucket_id, name, metadata) values ('record-files', $1, '{\"mimetype\":\"application/pdf\"}'), ('record-files', $2, '{\"mimetype\":\"image/webp\"}')", [`${garage}/files/y/quote.pdf`, `${garage}/chat/z/shop`]);
    await t.as(bob, async (c) => {
      const r = await c.query("select path from public.business_pictures($1) order by path", [garage]);
      expect(r.rows.map((x) => x.path)).toEqual([`${garage}/chat/z/shop`, `${garage}/tbl_photos/x/van.jpg`]);
    });
    await t.as(alice, async (c) => {
      const r = await c.query("select path from public.business_pictures($1)", [garage]);
      expect(r.rows).toEqual([]);
    });
    await expect(t.as(null, (c) => c.query("select path from public.business_pictures($1)", [garage]))).rejects.toThrow();
  });
});
