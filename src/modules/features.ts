import type { Blueprint, Block, Field, Page, Table } from "@/schema/blueprint";
import type { Operation } from "@/schema/changeSet";
import { moduleOf } from "./registry";
import { singular } from "@/lib/words";
import { applyChangeSet } from "@/engine/changeSet";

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


// ---------- work days inside a job or project ----------

export const WORK = {
  table: "tbl_workdays",
  title: "fld_wd_title",
  job: "fld_wd_job",
  site: "fld_wd_site",
  day: "fld_wd_day",
  end: "fld_wd_end",
  crew: "fld_wd_crew",
  notes: "fld_wd_notes",
  count: "fld_j_workdays",
  block: "blk_rj_workdays",
} as const;

/** What the days inside a job are called: a shop whose jobs are "Projects" books jobs into them; a shop with "Jobs" books visits. */
export const workNames = (parent: Table) => {
  const many = /^jobs?$/i.test(parent.label.trim()) ? "Visits" : "Jobs";
  return { many, one: singular(many), parent: singular(parent.label) };
};

/**
 * Work days inside a job or project: a renovation is one project with many jobs (demo day, framing,
 * drywall, a second visit), each on its own day with its own crew. They sit on the Schedule beside
 * the projects' start dates, with the project they belong to, and the project's page lists them.
 * Each one copies its project's build site, so the build site picked above the Schedule narrows them too.
 */
export const projectWork: ModuleFeature = {
  id: "project_work",
  label: "Jobs and visits inside a project",
  description: "Split a project into the days the crew works on it (demo, framing, a second visit). Each one is on the Schedule with its project, and you add them from the Schedule or the project's page.",
  has: (bp) => !!table(bp, WORK.table),
  ops(bp) {
    const jobs = table(bp, "tbl_jobs");
    if (!jobs) return "This app has no jobs or projects to plan work days in.";
    if (!fresh(bp, WORK.table) || !fresh(bp, WORK.count) || !fresh(bp, WORK.block)) return "Work days are already here.";
    const names = workNames(jobs);
    const sites = table(bp, "tbl_sites");
    const jobSite = jobs.fields.find((f) => f.type === "link" && f.to === sites?.id && !f.multiple);
    const crew = table(bp, "tbl_crew");
    const fields: Field[] = [
      { id: WORK.title, label: names.one, type: "text", required: true, description: `What gets done that day, like "Framing" or "Second coat".` },
      { id: WORK.job, label: names.parent, type: "link", to: jobs.id, required: true },
      // Copied from the project when it's picked, so the build site switch narrows these too.
      ...(sites ? [{ id: WORK.site, label: singular(sites.label), type: "link", to: sites.id, ...(jobSite ? { fill: { from: WORK.job, field: jobSite.id } } : {}) } as Field] : []),
      { id: WORK.day, label: "Day", type: "date", required: true },
      { id: WORK.end, label: "Until", type: "date", description: "The last day, for work over several days." },
      ...(crew ? [{ id: WORK.crew, label: crew.label, type: "link", to: crew.id, multiple: true } as Field] : []),
      { id: WORK.notes, label: "Notes", type: "long_text" },
    ];
    const work: Table = { id: WORK.table, label: names.many, primaryField: WORK.title, openIn: "modal", fields };
    const ops: Operation[] = [
      { op: "addTable", table: work },
      { op: "addField", tableId: jobs.id, field: { id: WORK.count, label: names.many, type: "rollup", from: WORK.table, via: WORK.job, field: WORK.title, agg: "count" } as Field },
    ];
    // The Schedule shows them beside the projects' start dates.
    for (const p of bp.pages) {
      if (p.recordOf) continue;
      for (const b of p.layout.blocks) {
        if (b.type !== "calendar" || b.source?.table !== jobs.id) continue;
        const also = [...(Array.isArray(b.options?.also) ? (b.options!.also as unknown[]) : []), { table: WORK.table, field: WORK.day, endField: WORK.end }];
        ops.push({ op: "updateBlock", pageId: p.id, block: { ...b, options: { ...b.options, also } } });
      }
    }
    // The project's page lists its work days right under its name, with Add right there;
    // everything below moves down to make room.
    const page = recordPageOf(bp, jobs.id);
    if (page) {
      const blocks = page.layout.blocks;
      const hero = blocks.find((b) => b.type === "details" && b.options?.part === "hero");
      const top = hero ? hero.y + hero.h : 0;
      const h = 3;
      for (const b of blocks) if (b.y >= top) ops.push({ op: "moveBlock", pageId: page.id, blockId: b.id, x: b.x, y: b.y + h });
      ops.push({
        op: "addBlock",
        pageId: page.id,
        block: { id: WORK.block, type: "table", x: 0, y: top, w: 12, h, source: { table: WORK.table, filters: [{ field: WORK.job, op: "eq", value: "@record" }], sort: [{ field: WORK.day, dir: "asc" }] }, options: { title: names.many, columns: [WORK.day, WORK.title, ...(crew ? [WORK.crew] : []), WORK.end] } },
      });
    }
    return ops;
  },
};

const BY_MODULE: Record<string, readonly ModuleFeature[]> = {
  "tailorwaves/mechanic": [intakeCheckIn, timeClock],
  "tailorwaves/trades": [projectWork],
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

/** A template's setup with these features added, exactly as Settings adds them to an older shop. */
export function withFeatures(bp: Blueprint, features: ModuleFeature[], templateId: string): Blueprint {
  let out = bp;
  for (const f of features) {
    const ops = f.ops(out);
    if (typeof ops === "string") throw new Error(`${templateId} template: ${f.id}: ${ops}`);
    out = { ...applyChangeSet(out, { baseVersion: out.version, source: "system", ops }, { confirmed: true }).blueprint, version: 1 };
  }
  return out;
}
