import { describe, expect, it } from "vitest";
import type { Blueprint } from "@/schema/blueprint";
import { clockInValues, clockOutValues, clockRows, clockSpec, workedText } from "./timeClock";
import { compiledFormula, evaluateFormula } from "./formula";

const bp = {
  tables: [
    { id: "tbl_staff", label: "Crew", primaryField: "fld_s_name", fields: [{ id: "fld_s_name", label: "Name", type: "text" }, { id: "fld_s_on", label: "Active", type: "checkbox" }] },
    { id: "tbl_jobs", label: "Jobs", primaryField: "fld_j_name", fields: [{ id: "fld_j_name", label: "Job", type: "text" }] },
    {
      id: "tbl_hours",
      label: "Hours",
      primaryField: "fld_h_who",
      fields: [
        { id: "fld_h_who", label: "Who", type: "link", to: "tbl_staff" },
        { id: "fld_h_job", label: "Job", type: "link", to: "tbl_jobs" },
        { id: "fld_h_start", label: "Start", type: "datetime" },
        { id: "fld_h_end", label: "End", type: "datetime" },
      ],
    },
  ],
} as unknown as Blueprint;

describe("time clock", () => {
  const spec = clockSpec(bp, { source: { table: "tbl_hours" } });
  if (typeof spec === "string") throw new Error(spec);

  it("finds who, when in, when out and the job by what they are", () => {
    expect([spec.person.id, spec.start.id, spec.end.id, spec.job?.id, spec.active?.id]).toEqual(["fld_h_who", "fld_h_start", "fld_h_end", "fld_h_job", "fld_s_on"]);
  });

  it("says what's missing for a table that can't be a clock", () => {
    expect(clockSpec(bp, { source: { table: "tbl_jobs" } })).toMatch(/two date-and-time fields/);
    expect(clockSpec(bp, { source: { table: "tbl_nope" } })).toMatch(/Pick the table/);
  });

  it("shows each person in or out, from their newest open entry", () => {
    const rows = clockRows(spec, [{ id: "a", label: "Alex" }, { id: "b", label: "Bea" }], [
      { id: "e1", data: { fld_h_who: "a", fld_h_start: "2026-12-30T13:00:00Z", fld_h_job: "j1" } },
      { id: "e0", data: { fld_h_who: "a", fld_h_start: "2026-12-29T13:00:00Z" } },
      { id: "e2", data: { fld_h_who: "b", fld_h_start: "2026-12-30T13:00:00Z", fld_h_end: "2026-12-30T17:00:00Z" } },
    ], { j1: "Brakes on Unit 101" });
    expect(rows).toEqual([
      { id: "a", label: "Alex", open: { entryId: "e1", since: "2026-12-30T13:00:00Z", job: { id: "j1", label: "Brakes on Unit 101" } } },
      { id: "b", label: "Bea" },
    ]);
  });

  it("writes clock-in and clock-out values", () => {
    const now = new Date("2026-12-30T15:04:00Z");
    expect(clockInValues(spec, "a", now, "j1")).toEqual({ fld_h_who: "a", fld_h_start: "2026-12-30T15:04:00.000Z", fld_h_job: "j1" });
    expect(clockInValues(spec, "a", now)).toEqual({ fld_h_who: "a", fld_h_start: "2026-12-30T15:04:00.000Z" });
    expect(clockOutValues(spec, now)).toEqual({ fld_h_end: "2026-12-30T15:04:00.000Z" });
  });

  it("counts time on the clock", () => {
    expect(workedText("2026-12-30T13:00:00Z", new Date("2026-12-30T15:05:30Z"))).toBe("2 h 05 min");
    expect(workedText("2026-12-30T13:00:00Z", new Date("2026-12-30T13:35:00Z"))).toBe("35 min");
  });

  it("hours() in formulas: time between two date-time fields", () => {
    const f = compiledFormula("round(hours(fld_in, fld_out), 2)");
    if (f instanceof Error) throw f;
    expect(evaluateFormula(f, { fld_in: "2026-12-30T13:00:00.000Z", fld_out: "2026-12-30T21:30:00.000Z" })).toBe(8.5);
    expect(evaluateFormula(f, { fld_in: "2026-12-30T13:00:00.000Z" })).toBeNull();
    expect(compiledFormula("hours(fld_in, 3)")).toBeInstanceOf(Error);
  });
});
