import type { Blueprint, Block, Field, Page, Table } from "@/schema/blueprint";
import type { Operation } from "@/schema/changeSet";
import { moduleOf } from "./registry";

/**
 * Features a module brings that a shop made before them can add in one tap (Settings › More for
 * your shop), and that new shops get from the template. Each one knows whether the app already has
 * it, whether it fits (the tables it builds on are there), and the setup changes that add it, so
 * new and existing shops end up with the same thing. Adding one is an ordinary setup change: it
 * shows in Activity and can be undone.
 */
export interface ModuleFeature {
  id: string;
  label: string;
  description: string;
  /** Already in the app. */
  has(bp: Blueprint): boolean;
  /** The setup changes that add it, or why it can't be added to this app. */
  ops(bp: Blueprint): Operation[] | string;
}

const table = (bp: Blueprint, id: string) => bp.tables.find((t) => t.id === id);
const recordPageOf = (bp: Blueprint, tableId: string) => bp.pages.find((p) => p.recordOf === tableId);
const fresh = (bp: Blueprint, id: string) => !bp.tables.some((t) => t.id === id || t.fields.some((f) => f.id === id)) && !bp.pages.some((p) => p.id === id || p.layout.blocks.some((b) => b.id === id));
const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

// ---------- intake check-in ----------

export const INTAKE = { photos: "fld_j_checkin_photos", condition: "fld_j_condition", block: "blk_rj_checkin" } as const;

/**
 * Check-in: when a unit comes in, photos of how it arrived and a note of damage and missing or
 * removed parts, on the job. The job's page shows them in their own card right under the job's
 * name, where the technician looks first.
 */
export const intakeCheckIn: ModuleFeature = {
  id: "intake",
  label: "Check-in photos and condition",
  description: "Photos of each unit as it comes in and a note of damage and missing or removed parts, shown to the technician on the job.",
  has: (bp) => !!table(bp, "tbl_jobs")?.fields.some((f) => f.id === INTAKE.photos),
  ops(bp) {
    const jobs = table(bp, "tbl_jobs");
    if (!jobs) return "This app has no jobs list to check units in on.";
    if (!fresh(bp, INTAKE.photos) || !fresh(bp, INTAKE.condition)) return "Check-in fields are already here.";
    const fields: Field[] = [
      { id: INTAKE.photos, label: "Check-in photos", type: "file", multiple: true, description: "How the unit came in: all four sides, the dash and anything damaged." } as Field,
      { id: INTAKE.condition, label: "Damage & missing parts", type: "long_text", description: "Dents, cracks, leaks, warning lights, and parts missing or removed when it came in." },
    ];
    // Just after the job's main details (before photos and totals), so the form asks it early.
    const after = Math.max(...["fld_j_mileage", "fld_j_concern", "fld_j_booked"].map((id) => jobs.fields.findIndex((f) => f.id === id)));
    const ops: Operation[] = fields.map((field, i) => ({ op: "addField", tableId: jobs.id, field, ...(after >= 0 ? { index: after + 1 + i } : {}) }));
    const page = recordPageOf(bp, jobs.id);
    if (page) ops.push(...checkInCardOps(page));
    return ops;
  },
};

/** The check-in card under the job's hero; everything below moves down to make room. */
function checkInCardOps(page: Page): Operation[] {
  const blocks = page.layout.blocks;
  const hero = blocks.find((b) => b.type === "details" && b.options?.part === "hero");
  const top = hero ? hero.y + hero.h : 0;
  const h = 4;
  const card: Block = { id: INTAKE.block, type: "details", x: 0, y: top, w: 12, h, source: { table: "tbl_jobs" }, options: { part: "fields", title: "Check-in: how it came in", fields: [INTAKE.photos, INTAKE.condition] } };
  const ops: Operation[] = [];
  for (const b of blocks) if (b.y >= top) ops.push({ op: "moveBlock", pageId: page.id, blockId: b.id, x: b.x, y: b.y + h });
  ops.push({ op: "addBlock", pageId: page.id, block: card });
  // The other details cards leave these two out, so they show once.
  for (const b of blocks) {
    if (b.type !== "details" || b.options?.part === "hero") continue;
    const skip = [...new Set([...ids(b.options?.skip), INTAKE.photos, INTAKE.condition])];
    ops.push({ op: "updateBlock", pageId: page.id, block: { ...b, y: b.y >= top ? b.y + h : b.y, options: { ...b.options, skip } } });
  }
  return ops;
}

// ---------- time clock ----------

export const CLOCK = {
  table: "tbl_time",
  tech: "fld_tc_tech",
  job: "fld_tc_job",
  start: "fld_tc_in",
  end: "fld_tc_out",
  hours: "fld_tc_hours",
  note: "fld_tc_note",
  jobHours: "fld_j_hours_worked",
  page: "pg_time",
} as const;

/**
 * Time clock: technicians clock in and out (on their phone or a shop tablet), optionally on a job;
 * the Time clock page shows who's in now and any day's hours on a calendar, one column per person.
 * Each job adds up the hours worked on it.
 */
export const timeClock: ModuleFeature = {
  id: "time_clock",
  label: "Time clock and hours by day",
  description: "Technicians clock in and out from a phone or a shop tablet, on a job if they like. Pick any day to see who worked, when, and on what.",
  has: (bp) => !!table(bp, CLOCK.table),
  ops(bp) {
    const techs = table(bp, "tbl_techs");
    const jobs = table(bp, "tbl_jobs");
    if (!techs || !jobs) return "This app has no technicians and jobs to clock hours against.";
    if (!fresh(bp, CLOCK.table) || !fresh(bp, CLOCK.page) || !fresh(bp, CLOCK.jobHours)) return "A time clock is already here.";
    const active = techs.fields.find((f) => f.type === "checkbox" && /works here|active/i.test(f.label));
    const open = jobs.fields.find((f) => f.id === "fld_j_stage" && f.type === "status");
    const collected = open && "options" in open ? open.options.find((o) => /collected|closed|done/i.test(o.label)) : undefined;
    const entries: Table = {
      id: CLOCK.table,
      label: "Time entries",
      primaryField: CLOCK.tech,
      fields: [
        { id: CLOCK.tech, label: techs.label === "Technicians" ? "Technician" : "Who", type: "link", to: techs.id, required: true },
        { id: CLOCK.start, label: "Clocked in", type: "datetime", required: true },
        { id: CLOCK.end, label: "Clocked out", type: "datetime" },
        { id: CLOCK.job, label: "Job", type: "link", to: jobs.id },
        { id: CLOCK.hours, label: "Hours", type: "formula", expression: `round(hours(${CLOCK.start}, ${CLOCK.end}), 2)`, format: "number" },
        { id: CLOCK.note, label: "Note", type: "text" },
      ],
    } as Table;
    const menuOrder = Math.max(0, ...bp.pages.filter((p) => !p.recordOf).map((p) => p.menuOrder)) + 1;
    const page: Page = {
      id: CLOCK.page,
      label: "Time clock",
      icon: "clock",
      menuOrder,
      hidden: false,
      layout: {
        columns: 12,
        blocks: [
          {
            id: "blk_tc_clock",
            type: "clock",
            x: 0, y: 0, w: 12, h: 4,
            source: { table: CLOCK.table },
            options: { title: "Clock in or out", person: CLOCK.tech, start: CLOCK.start, end: CLOCK.end, job: CLOCK.job, ...(active ? { active: active.id } : {}), ...(open && collected ? { jobFilters: [{ field: open.id, op: "neq", value: collected.id }] } : {}) },
          },
          { id: "blk_tc_day", type: "calendar", x: 0, y: 4, w: 12, h: 8, source: { table: CLOCK.table, field: CLOCK.start, groupBy: CLOCK.tech }, options: { title: "Hours by day", view: "day", endField: CLOCK.end, openEnded: true, startHour: 6, endHour: 20 } },
          { id: "blk_tc_list", type: "table", x: 0, y: 12, w: 12, h: 5, source: { table: CLOCK.table, sort: [{ field: CLOCK.start, dir: "desc" }] }, options: { title: "All hours", columns: [CLOCK.tech, CLOCK.job, CLOCK.start, CLOCK.end, CLOCK.hours] } },
        ],
      },
    };
    const ops: Operation[] = [
      { op: "addTable", table: entries },
      { op: "addField", tableId: jobs.id, field: { id: CLOCK.jobHours, label: "Hours worked", type: "rollup", from: CLOCK.table, via: CLOCK.job, field: CLOCK.hours, agg: "sum" } as Field },
      { op: "addPage", page },
    ];
    // A job's page lists the hours clocked on it.
    const jobPage = recordPageOf(bp, jobs.id);
    if (jobPage) {
      const bottom = Math.max(0, ...jobPage.layout.blocks.map((b) => b.y + b.h));
      ops.push({ op: "addBlock", pageId: jobPage.id, block: { id: "blk_rj_hours", type: "table", x: 0, y: bottom, w: 12, h: 3, source: { table: CLOCK.table, filters: [{ field: CLOCK.job, op: "eq", value: "@record" }], sort: [{ field: CLOCK.start, dir: "desc" }] }, options: { title: "Hours worked", columns: [CLOCK.tech, CLOCK.start, CLOCK.end, CLOCK.hours] } } });
    }
    return ops;
  },
};

const BY_MODULE: Record<string, readonly ModuleFeature[]> = {
  "tailorwaves/mechanic": [intakeCheckIn, timeClock],
};

/** Features of this app's module it doesn't have yet and that fit it. */
export function featuresToAdd(bp: Blueprint): { feature: ModuleFeature; ops: Operation[] }[] {
  const m = moduleOf(bp).module;
  return (BY_MODULE[m.id] ?? [])
    .filter((f) => !f.has(bp))
    .map((feature) => ({ feature, ops: feature.ops(bp) }))
    .filter((x): x is { feature: ModuleFeature; ops: Operation[] } => Array.isArray(x.ops));
}

export const featureById = (id: string) => Object.values(BY_MODULE).flat().find((f) => f.id === id);
