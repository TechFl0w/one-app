import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { healthReport } from "./health";

const now = new Date("2026-12-08T12:00:00Z");
const ago = (s: number) => new Date(now.getTime() - s * 1000).toISOString();

function fakeDb(beats: { name: string; at: string }[], version: string | null, error?: string) {
  return {
    from: () => ({ select: async () => (error ? { data: null, error: { message: error } } : { data: beats, error: null }) }),
    rpc: async () => ({ data: version, error: null }),
  } as unknown as SupabaseClient;
}

describe("healthReport", () => {
  const fresh = [{ name: "automations", at: ago(60) }, { name: "integrity", at: ago(3600) }];

  it("is ok when the db answers, the schema is current and every job ran recently", async () => {
    const r = await healthReport(fakeDb(fresh, "20261230000000"), "20261230000000", now);
    expect(r.ok).toBe(true);
    expect(r.checks.heartbeats.automations).toEqual({ ok: true, lastAt: ago(60), lagSeconds: 60 });
  });

  it("fails when a job is late or never ran", async () => {
    const late = await healthReport(fakeDb([{ name: "automations", at: ago(3600) }, fresh[1]], null, undefined), null, now);
    expect(late.ok).toBe(false);
    expect(late.checks.heartbeats.automations.ok).toBe(false);
    const never = await healthReport(fakeDb([fresh[0]], null), null, now);
    expect(never.checks.heartbeats.integrity).toEqual({ ok: false, lastAt: null, lagSeconds: null });
  });

  it("fails when the database is behind the deployed code", async () => {
    const r = await healthReport(fakeDb(fresh, "20261229000000"), "20261230000000", now);
    expect(r.ok).toBe(false);
    expect(r.checks.schema).toEqual({ ok: false, expected: "20261230000000", actual: "20261229000000" });
    expect((await healthReport(fakeDb(fresh, "20270101000000"), "20261230000000", now)).checks.schema.ok).toBe(true);
  });

  it("fails when the database errors", async () => {
    const r = await healthReport(fakeDb([], null, "connection refused"), null, now);
    expect(r.ok).toBe(false);
    expect(r.checks.database).toEqual({ ok: false, error: "connection refused" });
  });
});
