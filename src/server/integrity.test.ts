import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./blueprints", () => ({ upgradeStoredBlueprints: async () => ({ upgraded: 0, failed: [] }) }));
import { integrityTick } from "./integrity";

const NOW = new Date("2026-12-08T09:17:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

function fakeAdmin(failing: string[] = []) {
  const calls: string[] = [];
  const rows: Record<string, unknown[]> = {
    businesses: [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }],
    integrity_checks: [
      { business_id: "a", checked_at: hoursAgo(30) },
      { business_id: "b", checked_at: hoursAgo(2) },
      { business_id: "c", checked_at: hoursAgo(48) },
    ],
  };
  const admin = {
    from: (t: string) => ({ select: () => ({ limit: async () => ({ data: rows[t], error: null }) }) }),
    rpc: async (_fn: string, args: { p_business_id: string }) => {
      calls.push(args.p_business_id);
      return failing.includes(args.p_business_id) ? { data: null, error: { message: "boom" } } : { data: 2, error: null };
    },
  };
  return { admin: admin as never, calls };
}

describe("nightly integrity check", () => {
  it("checks never-checked businesses first, then the oldest; skips ones checked today", async () => {
    const { admin, calls } = fakeAdmin();
    const r = await integrityTick(admin, { now: NOW });
    expect(calls).toEqual(["d", "c", "a"]);
    expect(r).toMatchObject({ checked: 3, findings: 6, remaining: 0, failed: [] });
  });

  it("one failing business doesn't stop the others", async () => {
    const { admin, calls } = fakeAdmin(["c"]);
    const r = await integrityTick(admin, { now: NOW });
    expect(calls).toEqual(["d", "c", "a"]);
    expect(r).toMatchObject({ checked: 2, failed: ["c"] });
  });

  it("Run check now (force) checks every business, also ones checked today", async () => {
    const { admin, calls } = fakeAdmin();
    await integrityTick(admin, { now: NOW, force: true });
    expect(calls).toEqual(["d", "c", "a", "b"]);
  });
});
