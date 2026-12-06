import { describe, expect, it } from "vitest";
import { connectorHealth, type RunSummary } from "./connectors";
import type { Connector } from "@/schema/blueprint";

const qb: Connector = {
  id: "con_quickbooks",
  label: "QuickBooks",
  app: "quickbooks",
  auth: { kind: "api_key", secret: "QUICKBOOKS", host: "quickbooks.api.intuit.com", header: "Authorization", prefix: "Bearer " },
  functions: ["fn_qb_pull", "fn_qb_push"],
};
const run = (functionId: string, status: RunSummary["status"], startedAt: string, error: string | null = null): RunSummary => ({ functionId, status, startedAt, error });

describe("connectorHealth", () => {
  it("asks for the key first", () => {
    expect(connectorHealth(qb, { savedKeys: new Set(), runs: [] }).health).toBe("attention");
  });
  it("is unfinished without code", () => {
    expect(connectorHealth({ ...qb, functions: [] }, { savedKeys: new Set(["QUICKBOOKS"]), runs: [] }).health).toBe("off");
  });
  it("follows the latest finished run of its own functions", () => {
    const keys = new Set(["QUICKBOOKS"]);
    expect(connectorHealth(qb, { savedKeys: keys, runs: [] })).toEqual({ health: "on", text: "Ready. It hasn’t run yet." });
    const failing = connectorHealth(qb, { savedKeys: keys, runs: [run("fn_qb_pull", "ok", "2026-12-01T10:00:00Z"), run("fn_qb_push", "error", "2026-12-01T11:00:00Z", "401 Unauthorized")] });
    expect(failing.health).toBe("attention");
    expect(failing.text).toContain("401");
    const fixed = connectorHealth(qb, { savedKeys: keys, runs: [run("fn_qb_push", "error", "2026-12-01T11:00:00Z"), run("fn_qb_pull", "ok", "2026-12-01T12:00:00Z"), run("fn_qb_pull", "running", "2026-12-01T13:00:00Z"), run("fn_other", "error", "2026-12-01T14:00:00Z")] });
    expect(fixed.health).toBe("on");
  });
  it("needs no key for webhook apps", () => {
    expect(connectorHealth({ ...qb, auth: { kind: "webhook" } }, { savedKeys: new Set(), runs: [] }).health).toBe("on");
  });
});
