import { describe, expect, it } from "vitest";
import { demoBlueprint } from "@/demo/salon";
import type { Blueprint } from "@/schema/blueprint";
import { assessInput, groupFindings, groupsKey, mergeAssessment, rulesAssessment, verdictOf, type RawFinding } from "./integrityAssess";

const bp = structuredClone(demoBlueprint) as Blueprint;
const clients = bp.tables.find((t) => t.id === "tbl_clients")!;
clients.fields.push({ id: "fld_visits", label: "Visits", type: "rollup", via: "fld_x", aggregate: "count" } as never);
const NOW = new Date("2026-12-26T12:00:00Z");

const f = (kind: RawFinding["kind"], tableId: string | null, fieldId: string | null, detail: string, recordId: string | null = null): RawFinding => ({ kind, tableId, fieldId, recordId, detail });

describe("integrity assessment (built in)", () => {
  it("puts removed tables in one harmless group, named from the setup history", () => {
    const removed = new Map([
      ["tbl_rr_rooms", { label: "Rooms", removedAt: "2026-11-27T04:53:46Z" }],
      ["tbl_rr_rent", { label: "Rent payments", removedAt: "2026-11-27T04:53:46Z" }],
    ]);
    const groups = groupFindings([f("orphan_table", "tbl_rr_rooms", null, "5 records of a table that isn’t in the setup"), f("orphan_table", "tbl_rr_rent", null, "4 records of a table that isn’t in the setup")], bp, removed, NOW);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ severity: "fine", records: 9, title: "9 records kept from 2 removed tables" });
    expect(groups[0].explanation).toContain("“Rooms”, “Rent payments”");
    expect(groups[0].facts.join(" ")).toContain("29 days ago");
  });

  it("calls stored values in a calculated field harmless, other bad values worth a look, broken links action", () => {
    const groups = groupFindings(
      [
        f("bad_value", "tbl_clients", "fld_visits", "is calculated and cannot be set", "r1"),
        f("bad_value", "tbl_clients", "fld_visits", "is calculated and cannot be set", "r2"),
        f("bad_value", "tbl_clients", "fld_email", "must be text", "r3"),
        f("missing_file", "tbl_clients", "fld_email", "biz/tbl_clients/x/a.jpg", "r4"),
      ],
      bp,
      new Map(),
      NOW,
    );
    expect(groups.map((g) => [g.severity, g.records])).toEqual([
      ["action", 1],
      ["check", 1],
      ["fine", 2],
    ]);
    expect(groups.find((g) => g.severity === "fine")!.title).toContain("Visits");
    expect(verdictOf(groups)).toBe("action");
  });

  it("sends the model no record values: duplicate values and file names stay out", () => {
    const groups = groupFindings([f("duplicate", "tbl_clients", "fld_email", "2 records share “jo@example.com”"), f("unused_file", "tbl_clients", null, "biz/tbl_clients/x/secret-name.jpg")], bp, new Map(), NOW);
    const input = assessInput({ name: "Salon" }, groups);
    expect(input).not.toContain("jo@example.com");
    expect(input).not.toContain("secret-name");
    expect(groups.find((g) => g.kind === "duplicate")).toMatchObject({ severity: "check", records: 2 });
  });

  it("the key changes when the findings change", () => {
    const a = groupFindings([f("unused_file", "tbl_clients", null, "p1")], bp, new Map(), NOW);
    const b = groupFindings([f("unused_file", "tbl_clients", null, "p1"), f("unused_file", "tbl_clients", null, "p2")], bp, new Map(), NOW);
    expect(groupsKey(a)).not.toBe(groupsKey(b));
  });
});

describe("merging the AI's answer", () => {
  const groups = groupFindings([f("unused_file", "tbl_clients", null, "p1"), f("bad_value", "tbl_clients", "fld_email", "must be text", "r3")], bp, new Map(), NOW);
  const meta = { model: "m", costUsd: 0.001, at: NOW.toISOString() };

  it("uses the AI's words and severity, keeping built-in text for a group it missed", () => {
    const a = mergeAssessment(groups, { summary: "Nothing here needs action.", groups: [{ key: groups[0].key, severity: "fine", title: "T", explanation: "E", next_step: "N" }] }, meta);
    expect(a.by).toBe("ai");
    expect(a.groups.find((g) => g.key === groups[0].key)).toMatchObject({ title: "T", explanation: "E", nextStep: "N" });
    expect(a.groups.find((g) => g.key === groups[1].key)!.title).toBe(groups[1].title);
  });

  it("falls back to the built-in assessment when the answer is unusable", () => {
    expect(mergeAssessment(groups, { nope: true }, meta).by).toBe("rules");
    expect(mergeAssessment(groups, { summary: "x", groups: [{ key: "other", severity: "fine", title: "T", explanation: "E", next_step: "N" }] }, meta).by).toBe("rules");
    expect(rulesAssessment(groups, meta.at).summary).toMatch(/^Nothing is broken/);
  });

  it("ignores a severity it doesn't know", () => {
    const a = mergeAssessment(groups, { summary: "S", groups: [{ key: groups[0].key, severity: "panic", title: "T", explanation: "E", next_step: "N" }] }, meta);
    expect(a.groups.find((g) => g.key === groups[0].key)!.severity).toBe(groups[0].severity);
  });
});
