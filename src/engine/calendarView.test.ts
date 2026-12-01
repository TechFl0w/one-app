import { describe, expect, it } from "vitest";
import { calendarPeriod, calendarState, stepAnchor } from "./calendarView";
import { isoDate } from "./dates";
import { loadBlockData } from "./blockData";
import { memoryStore } from "./store";
import { projectsTemplate } from "@/templates/projects";

const d = (s: string) => ({ year: +s.slice(0, 4), month: +s.slice(5, 7), day: +s.slice(8, 10) });

describe("calendar views", () => {
  it("a day, a Monday-first week, and the weeks that cover a month", () => {
    expect(calendarPeriod("day", d("2026-12-02"))).toEqual({ start: d("2026-12-02"), days: 1 });
    expect(calendarPeriod("week", d("2026-12-02"))).toEqual({ start: d("2026-11-30"), days: 7 });
    // December 2026: Tue 1st to Thu 31st → Mon Nov 30 to Sun Jan 3, five weeks.
    expect(calendarPeriod("month", d("2026-12-15"))).toEqual({ start: d("2026-11-30"), days: 35 });
    // February 2027 starts on a Monday and ends on a Sunday: exactly four weeks.
    expect(calendarPeriod("month", d("2027-02-10"))).toEqual({ start: d("2027-02-01"), days: 28 });
  });

  it("steps back and forward, across years", () => {
    expect(isoDate(stepAnchor("month", d("2026-12-31"), 1))).toBe("2027-01-01");
    expect(isoDate(stepAnchor("month", d("2026-01-15"), -1))).toBe("2025-12-01");
    expect(isoDate(stepAnchor("week", d("2026-12-02"), -1))).toBe("2026-11-25");
    expect(isoDate(stepAnchor("day", d("2026-12-31"), 1))).toBe("2027-01-01");
  });

  it("reads the address, falls back to the block's own view, ignores junk", () => {
    const block = { id: "blk_cal", type: "calendar" as const, x: 0, y: 0, w: 12, h: 8, options: { view: "month" } };
    const today = d("2026-12-02");
    expect(calendarState(block, {}, today)).toEqual({ view: "month", anchor: today });
    expect(calendarState(block, { "blk_cal.view": "day", "blk_cal.date": "2027-01-05" }, today)).toEqual({ view: "day", anchor: d("2027-01-05") });
    expect(calendarState(block, { "blk_cal.view": "year", "blk_cal.date": "2026-02-31" }, today)).toEqual({ view: "month", anchor: today });
  });

  it("loads just the stretch shown (project tasks by due date)", async () => {
    const { blueprint } = projectsTemplate.build({ name: "Co", timezone: "America/Vancouver" }, { projects: ["A"] });
    const block = blueprint.pages.find((p) => p.id === "pg_schedule")!.layout.blocks[0];
    const due = ["2026-11-29", "2026-11-30", "2026-12-02", "2026-12-31", "2027-01-03", "2027-01-04"];
    const store = memoryStore(due.map((day, i) => ({ id: `00000000-0000-4000-8000-00000000000${i}`, tableId: "tbl_tasks", data: { fld_t_title: day, fld_t_due: day }, createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z" })));
    const now = new Date("2026-12-02T18:00:00Z");
    const shown = async (view: "day" | "week" | "month", anchor: string) => {
      const data = await loadBlockData(block, blueprint, store, { now, calendar: { view, anchor: d(anchor) } });
      if (data.kind !== "records") throw new Error(JSON.stringify(data));
      return data.records.map((r) => r.data.fld_t_due).sort();
    };
    expect(await shown("day", "2026-12-02")).toEqual(["2026-12-02"]);
    expect(await shown("week", "2026-12-02")).toEqual(["2026-11-30", "2026-12-02"]);
    expect(await shown("month", "2026-12-10")).toEqual(["2026-11-30", "2026-12-02", "2026-12-31", "2027-01-03"]);
    expect(await shown("month", "2027-01-10")).toEqual(["2026-12-31", "2027-01-03", "2027-01-04"]);
  });
});
