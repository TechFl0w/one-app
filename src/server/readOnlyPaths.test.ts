/**
 * Every write path refuses a read-only business before it touches the database or an outside
 * service. The guard itself is tested in billing.test.ts; here it's a stub that always refuses.
 */
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("./billing", async () => {
  const { ReadOnlyError } = await import("@/billing/entitlements");
  const refuse = async () => {
    throw new ReadOnlyError();
  };
  return { assertWritable: refuse, assertFeature: refuse, getEntitlements: async () => ({ readOnly: true }), lockedBusinesses: async () => new Set() };
});
const { ReadOnlyError } = await import("@/billing/entitlements");

/** A client that fails the test if anything uses it. */
const untouchable = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : () => { throw new Error(`database used: ${String(k)}`); }) }) as never;
const BIZ = "11111111-1111-4111-8111-111111111111";
const REC = "22222222-2222-4222-8222-222222222222";

describe("read-only business", () => {
  it("can't create, change or delete records", async () => {
    const r = await import("./records");
    await expect(r.createRecord(untouchable, BIZ, "tbl_x", {})).rejects.toBeInstanceOf(ReadOnlyError);
    await expect(r.updateRecord(untouchable, BIZ, "tbl_x", REC, {})).rejects.toBeInstanceOf(ReadOnlyError);
    await expect(r.deleteRecord(untouchable, BIZ, "tbl_x", REC, { confirmed: true })).rejects.toBeInstanceOf(ReadOnlyError);
  });

  it("can't change its setup (UI, assistant, undo and restore all commit through one place)", async () => {
    const { demoBlueprint } = await import("@/demo/salon");
    let rpc = 0;
    const reads = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { json: demoBlueprint }, error: null }) }) }) }),
      rpc: () => {
        rpc++;
        throw new Error("committed");
      },
    };
    const b = await import("./blueprints");
    const op = { op: "updateBusiness", business: { name: "Renamed" } };
    await expect(b.commitChangeSet(reads as never, BIZ, { baseVersion: demoBlueprint.version, source: "ui", summary: "x", ops: [op] })).rejects.toBeInstanceOf(ReadOnlyError);
    expect(rpc).toBe(0);
  });

  it("sends no messages and connects no WhatsApp line or domain", async () => {
    const email = await import("./email");
    expect(await email.sendEmail(untouchable, { businessId: BIZ } as never, { to: "a@b.co", subject: "s", text: "t", key: "k" })).toEqual({ sent: false, reason: expect.stringMatching(/read-only/) });
    const wa = await import("./whatsapp");
    await expect(wa.sendWhatsApp(untouchable, BIZ, "+16045551234", { body: "hi" }, { author: "owner" })).rejects.toBeInstanceOf(ReadOnlyError);
    await expect(wa.sendSms(untouchable, BIZ, "+16045551234", "hi")).rejects.toBeInstanceOf(ReadOnlyError);
    await expect(wa.buyNumber(untouchable, BIZ, "+16045551234", "Main")).rejects.toBeInstanceOf(ReadOnlyError);
    const site = await import("./siteDomain");
    await expect(site.connectSiteDomain(untouchable, BIZ, { domain: "example.com", landing: "go", root: true })).rejects.toBeInstanceOf(ReadOnlyError);
  });
});
