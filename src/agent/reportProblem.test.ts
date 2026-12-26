import { describe, expect, it } from "vitest";
import { executeOwnerTool } from "./ownerTools";
import { emptyBlueprint } from "@/schema/blueprint";
import type { OwnerBackend } from "./types";

const bp = emptyBlueprint({ name: "Van Chiro", type: "other", timezone: "America/Vancouver" } as Parameters<typeof emptyBlueprint>[0]);

describe("report_problem", () => {
  it("passes the problem to the Tailor Waves team and tells the owner", async () => {
    const filed: unknown[] = [];
    const backend = { blueprint: async () => bp, reportProblem: async (p: unknown) => void filed.push(p) } as unknown as OwnerBackend;
    const r = await executeOwnerTool("report_problem", { title: "Tab icon shows an N", detail: "The website tab still shows another site's icon after a hard refresh." }, backend, {}, () => "x");
    expect(r).toEqual({ kind: "result", value: { ok: true, tell_owner: "I've passed this on to the Tailor Waves team." } });
    expect(filed).toEqual([{ title: "Tab icon shows an N", detail: "The website tab still shows another site's icon after a hard refresh." }]);
  });

  it("says so where problems can't be passed on (the demo)", async () => {
    const backend = { blueprint: async () => bp } as unknown as OwnerBackend;
    const r = await executeOwnerTool("report_problem", { title: "Broken", detail: "Something is broken here." }, backend, {}, () => "x");
    expect(r.kind).toBe("result");
    expect(JSON.stringify(r)).toContain("can't be passed on");
  });
});
