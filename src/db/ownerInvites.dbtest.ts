/** Shop-owner invites: the owner takes over the shop and the free month starts when they accept. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

let t: TestDb;
let admin: string;
let shopOwner: string;
let someoneElse: string;

const hash = () => createHash("sha256").update(randomBytes(32)).digest("hex");

async function newShop(name: string) {
  return t.createBusiness(admin, name);
}
async function invite(biz: string, opts: { email?: string; keep?: "admin" | "none"; days?: number; expires?: string; role?: "owner" | "admin" | "staff" } = {}) {
  const h = hash();
  await t.db.query(
    `insert into public.owner_invites (business_id, email, token_hash, invited_by, keep_inviter_as, free_days, expires_at, role)
     values ($1, $2, $3, $4, $5, $6, coalesce($7::timestamptz, now() + interval '14 days'), $8)`,
    [biz, opts.email ?? "owner@shop.example", h, admin, opts.keep ?? "admin", opts.days ?? 30, opts.expires ?? null, opts.role ?? "owner"],
  );
  return h;
}
const accept = (h: string, uid: string, email = "owner@shop.example") =>
  t.db.query("select public.accept_owner_invite($1, $2, $3) as id", [h, uid, email]).then((r) => r.rows[0].id as string);
const roles = async (biz: string) =>
  Object.fromEntries((await t.db.query("select user_id, role from public.memberships where business_id = $1", [biz])).rows.map((r) => [r.user_id, r.role]));

describe.skipIf(!testDbUrl)("owner invites", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    [admin, shopOwner, someoneElse] = [await t.newUser(), await t.newUser(), await t.newUser()];
  });
  afterAll(async () => {
    await t?.close();
  });

  it("makes the invited person the owner, keeps the admin as admin, and starts the free month", async () => {
    const biz = await newShop("Clear Sight Optical");
    await t.db.query("insert into public.subscriptions (business_id, status, trial_end) values ($1, 'trial', now() + interval '2 days')", [biz]);
    const h = await invite(biz, { days: 30 });
    expect(await accept(h, shopOwner)).toBe(biz);
    expect(await roles(biz)).toEqual({ [admin]: "admin", [shopOwner]: "owner" });
    const sub = (await t.db.query("select status, trial_end > now() + interval '29 days' as month from public.subscriptions where business_id = $1", [biz])).rows[0];
    expect(sub).toEqual({ status: "trial", month: true });
    const audit = await t.db.query("select action from public.audit_log where business_id = $1 and action = 'owner.invite_accepted'", [biz]);
    expect(audit.rows).toHaveLength(1);
  });

  it("is safe to accept twice by the same person, but not by anyone else", async () => {
    const biz = await newShop("Twice");
    const h = await invite(biz);
    await accept(h, shopOwner);
    expect(await accept(h, shopOwner)).toBe(biz);
    await expect(accept(h, someoneElse)).rejects.toThrow(/already used/);
  });

  it("can hand the shop over completely", async () => {
    const biz = await newShop("Hand over");
    await accept(await invite(biz, { keep: "none" }), shopOwner);
    expect(await roles(biz)).toEqual({ [shopOwner]: "owner" });
  });

  it("leaves a paying subscription alone", async () => {
    const biz = await newShop("Paying");
    await t.db.query("insert into public.subscriptions (business_id, status, trial_end) values ($1, 'active', null)", [biz]);
    await accept(await invite(biz), shopOwner);
    expect((await t.db.query("select status, trial_end from public.subscriptions where business_id = $1", [biz])).rows[0]).toEqual({ status: "active", trial_end: null });
  });

  it("refuses the wrong email, an expired link and a cancelled one", async () => {
    const biz = await newShop("Refusals");
    const h = await invite(biz);
    await expect(accept(h, someoneElse, "other@shop.example")).rejects.toThrow(/wrong email/);
    await t.db.query("update public.owner_invites set revoked_at = now() where token_hash = $1", [h]);
    await expect(accept(h, shopOwner)).rejects.toThrow(/revoked/);
    const biz2 = await newShop("Expired");
    const old = await invite(biz2, { expires: new Date(Date.now() - 60_000).toISOString() });
    await expect(accept(old, shopOwner)).rejects.toThrow(/expired/);
    expect(await roles(biz2)).toEqual({ [admin]: "owner" });
  });

  it("allows one open invite per shop", async () => {
    const biz = await newShop("One open");
    await invite(biz);
    await expect(invite(biz, { email: "second@shop.example" })).rejects.toThrow(/duplicate key/);
  });

  it("adds a team invite's person with its role and leaves the owner and billing alone", async () => {
    const biz = await newShop("Team");
    const h = await invite(biz, { role: "staff", email: "staff@shop.example", days: 0 });
    expect(await accept(h, someoneElse, "staff@shop.example")).toBe(biz);
    expect(await roles(biz)).toEqual({ [admin]: "owner", [someoneElse]: "staff" });
    expect((await t.db.query("select count(*)::int as n from public.subscriptions where business_id = $1", [biz])).rows[0].n).toBe(0);
    const audit = await t.db.query("select action from public.audit_log where business_id = $1 and action = 'team.invite_accepted'", [biz]);
    expect(audit.rows).toHaveLength(1);
    expect(await accept(h, someoneElse, "staff@shop.example")).toBe(biz);
  });

  it("never demotes the owner through a team invite", async () => {
    const biz = await newShop("No demotion");
    await accept(await invite(biz, { role: "admin", email: "me@shop.example" }), admin, "me@shop.example");
    expect(await roles(biz)).toEqual({ [admin]: "owner" });
  });

  it("allows one open team invite per email alongside an owner handover", async () => {
    const biz = await newShop("Team open");
    await invite(biz);
    await invite(biz, { role: "staff", email: "a@shop.example" });
    await invite(biz, { role: "admin", email: "b@shop.example" });
    await expect(invite(biz, { role: "staff", email: "a@shop.example" })).rejects.toThrow(/duplicate key/);
  });

  it("is not reachable by signed-in users", async () => {
    const biz = await newShop("Locked");
    const h = await invite(biz);
    await t.as(admin, async (c) => {
      await expect(c.query("select * from public.owner_invites")).rejects.toThrow(/permission denied/);
    });
    await t.as(shopOwner, async (c) => {
      await expect(c.query("select public.accept_owner_invite($1, $2, 'owner@shop.example')", [h, shopOwner])).rejects.toThrow(/permission denied/);
    });
  });
});
