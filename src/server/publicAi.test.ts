import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
const { publicAiLeft, recordPublicAi, testing } = await import("./publicAi");

const now = new Date("2026-12-02T10:00:00Z");
afterEach(() => {
  testing.memory.clear();
  vi.unstubAllEnvs();
});

describe("public AI budget", () => {
  const s = testing.memoryStore;
  it("each visitor gets their own daily amount", async () => {
    vi.stubEnv("ONE_DEMO_AI_USD_PER_VISITOR", "0.5");
    expect(await publicAiLeft("demo", "a", s, now)).toBe(0.5);
    await recordPublicAi("demo", "a", 0.3, s, now);
    expect(await publicAiLeft("demo", "a", s, now)).toBeCloseTo(0.2);
    expect(await publicAiLeft("demo", "b", s, now)).toBe(0.5);
    // A new day starts fresh.
    expect(await publicAiLeft("demo", "a", s, new Date("2026-12-03T10:00:00Z"))).toBe(0.5);
  });
  it("everyone together stays under the daily budget", async () => {
    vi.stubEnv("ONE_PUBLIC_AI_USD_PER_DAY", "1");
    for (const v of ["a", "b", "c"]) await recordPublicAi("demo", v, 0.3, s, now);
    expect(await publicAiLeft("demo", "new", s, now)).toBeCloseTo(0.1);
    await recordPublicAi("pick", "d", 0.2, s, now);
    expect(await publicAiLeft("demo", "new", s, now)).toBe(0);
  });
  it("can't read usage → spends nothing", async () => {
    const broken = { rows: async () => { throw new Error("down"); }, add: async () => {} };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await publicAiLeft("demo", "a", broken, now)).toBe(0);
  });
});
