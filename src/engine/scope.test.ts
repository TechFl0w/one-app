import { describe, expect, it } from "vitest";
import { TEMPLATES } from "@/templates";
import { resolveSeed, type Seed } from "@/templates/types";
import { applyChangeSet } from "@/engine/changeSet";
import { loadBlockData } from "@/engine/blockData";
import { memoryStore } from "@/engine/store";
import type { Blueprint } from "@/schema/blueprint";
import { featuresToAdd, projectWork, WORK, workNames } from "@/modules/features";
import { autoScopeField, calendarLayers, scopeField, scopeFieldTo, scopesFromCookies } from "./scope";

const business = { name: "Rubenik Renovations", timezone: "America/Vancouver" };
const tpl = (id: string) => TEMPLATES.find((t) => t.id === id)!;
const contractor = tpl("contractor").build(business, { trade: "building", sample: "yes", crew: ["Dev"] });
const table = (bp: Blueprint, id: string) => bp.tables.find((t) => t.id === id)!;
const blockOf = (bp: Blueprint, pageId: string, type: string) => bp.pages.find((p) => p.id === pageId)!.layout.blocks.find((b) => b.type === type)!;

function rows(seed: Seed[]) {
  const ids = new Map<string, string>();
  return seed.map((s, i) => {
    const id = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    const row = { id, tableId: s.table, data: resolveSeed(s.data, ids), createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z" };
    if (s.ref) ids.set(s.ref, id);
    return row;
  });
}

/** A trades shop made before work days, renamed the way Rubenik's is (Projects, Build sites). */
function rubenik(): Blueprint {
  const bp = contractor.blueprint;
  const rename: Record<string, string> = { tbl_jobs: "Projects", tbl_sites: "Build sites" };
  return {
    ...bp,
    business: { ...bp.business, module: { id: "tailorwaves/trades", version: 1 } },
    tables: bp.tables.filter((t) => t.id !== WORK.table).map((t) => ({ ...t, label: rename[t.id] ?? t.label, fields: t.fields.filter((f) => f.id !== WORK.count) })),
    pages: bp.pages.map((p) => ({
      ...p,
      layout: {
        ...p.layout,
        blocks: p.layout.blocks
          .filter((b) => b.id !== WORK.block)
          .map((b) => {
            if (!b.options?.also) return b;
            const options = { ...b.options };
            delete options.also;
            return { ...b, options };
          }),
      },
    })),
  };
}

describe("build site switcher", () => {
  it("splits a trades shop's jobs board and schedule by site, not by client", () => {
    const bp = contractor.blueprint;
    expect(autoScopeField(bp, table(bp, "tbl_jobs"))?.id).toBe("fld_j_site");
    expect(scopeField(bp, blockOf(bp, "pg_jobs", "board"))?.target.id).toBe("tbl_sites");
    expect(scopeField(bp, blockOf(bp, "pg_schedule", "calendar"))?.field.id).toBe("fld_j_site");
  });

  it("splits a workshop's board by unit and a project's tasks by project", () => {
    const mech = tpl("mechanic").build(business, {}).blueprint;
    const board = mech.pages.flatMap((p) => p.layout.blocks).find((b) => b.type === "board" && b.source?.table === "tbl_jobs")!;
    expect(scopeField(mech, board)?.target.label).toMatch(/vehicle|unit/i);
    const projects = tpl("projects").build(business, {}).blueprint;
    const tasks = projects.pages.flatMap((p) => p.layout.blocks).find((b) => b.type === "board" && b.source?.table === "tbl_tasks" && !b.source.filters?.length)!;
    expect(scopeField(projects, tasks)?.target.id).toBe("tbl_projects");
  });

  it("never splits by a customer or a person, and stays off a record page's lists", () => {
    const salon = tpl("appointments").build(business, {}).blueprint;
    for (const b of salon.pages.flatMap((p) => p.layout.blocks)) if (b.type === "calendar" || b.type === "board") expect(scopeField(salon, b), b.id).toBeUndefined();
    const bp = contractor.blueprint;
    const siteJobs = bp.pages.find((p) => p.id === "pg_r_site")!.layout.blocks.find((b) => b.type === "table")!;
    expect(scopeField(bp, siteJobs)).toBeUndefined();
    // Tables only when asked; false turns a board's off.
    const quotes = blockOf(bp, "pg_quotes", "table");
    expect(scopeField(bp, quotes)).toBeUndefined();
    expect(scopeField(bp, { ...quotes, options: { ...quotes.options, scope: "fld_q_site" } })?.target.id).toBe("tbl_sites");
    const board = blockOf(bp, "pg_jobs", "board");
    expect(scopeField(bp, { ...board, options: { ...board.options, scope: false } })).toBeUndefined();
  });

  it("reads the kept picks from cookies and ignores anything else", () => {
    expect(scopesFromCookies([{ name: "tw_scope_tbl_sites", value: "abc-123" }, { name: "other", value: "x" }, { name: "tw_scope_bad table", value: "1" }, { name: "tw_scope_tbl_x", value: "a;b" }])).toEqual({ tbl_sites: "abc-123" });
  });

  it("narrows the board to the picked build site", async () => {
    const bp = contractor.blueprint;
    const store = memoryStore(rows(contractor.seed));
    const all = rows(contractor.seed);
    const maple = all.find((r) => r.tableId === "tbl_sites" && r.data.fld_s_address === "14 Maple Crescent")!;
    const data = await loadBlockData(blockOf(bp, "pg_jobs", "board"), bp, store, { extra: { filters: [{ field: "fld_j_site", op: "eq", value: maple.id }] } });
    if (data.kind !== "records") throw new Error(JSON.stringify(data));
    expect(data.records.length).toBe(1);
    expect(data.records.every((r) => r.data.fld_j_site === maple.id)).toBe(true);
  });
});

describe("jobs inside a project", () => {
  it("new trades shops have work days on the schedule and on the job's page", () => {
    const bp = contractor.blueprint;
    expect(projectWork.has(bp)).toBe(true);
    expect(featuresToAdd(bp)).toEqual([]);
    expect(table(bp, WORK.table).label).toBe("Visits");
    const layers = calendarLayers(bp, blockOf(bp, "pg_schedule", "calendar"));
    expect(layers.map((l) => [l.table.id, l.field.id, l.endField?.id])).toEqual([[WORK.table, WORK.day, WORK.end]]);
    expect(bp.pages.find((p) => p.recordOf === "tbl_jobs")!.layout.blocks.some((b) => b.id === WORK.block)).toBe(true);
  });

  it("a shop whose jobs are Projects is offered Jobs inside them, and adding gives the same setup", () => {
    const old = rubenik();
    expect(featuresToAdd(old).map((x) => x.feature.id)).toEqual(["project_work"]);
    expect(workNames(table(old, "tbl_jobs"))).toEqual({ many: "Jobs", one: "Job", parent: "Project" });
    const ops = projectWork.ops(old);
    if (typeof ops === "string") throw new Error(ops);
    const bp = applyChangeSet(old, { baseVersion: old.version, source: "ui", ops }).blueprint;
    const work = table(bp, WORK.table);
    expect(work.label).toBe("Jobs");
    expect(work.fields.find((f) => f.id === WORK.job)?.label).toBe("Project");
    expect(work.fields.find((f) => f.id === WORK.site)).toMatchObject({ label: "Build site", fill: { from: WORK.job, field: "fld_j_site" } });
    expect(featuresToAdd(bp)).toEqual([]);
    // The Schedule's build site switch reaches the jobs through their own site.
    expect(scopeFieldTo(work, "tbl_sites")?.id).toBe(WORK.site);
    // The project's page lists them right under its name, and nothing overlaps.
    const blocks = bp.pages.find((p) => p.recordOf === "tbl_jobs")!.layout.blocks;
    const list = blocks.find((b) => b.id === WORK.block)!;
    const hero = blocks.find((b) => b.options?.part === "hero")!;
    expect(list.y).toBe(hero.y + hero.h);
    for (const a of blocks) for (const b of blocks) if (a !== b && a.x < b.x + b.w && b.x < a.x + a.w) expect(a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} / ${b.id}`).toBe(true);
  });

  it("the schedule shows the week's work days beside the project start dates, each with its project", async () => {
    const bp = contractor.blueprint;
    const store = memoryStore(rows(contractor.seed));
    const cal = blockOf(bp, "pg_schedule", "calendar");
    const data = await loadBlockData(cal, bp, store, { calendar: { view: "month", anchor: (await import("./dates")).localToday(new Date(), bp.business.timezone) } });
    if (data.kind !== "records") throw new Error(JSON.stringify(data));
    const layer = data.layers?.[0];
    expect(layer?.table.id).toBe(WORK.table);
    const tidy = layer!.records.find((r) => r.data.fld_wd_title === "Finish and tidy up")!;
    expect(layer!.labels[tidy.data[WORK.job] as string]).toMatch(/2nd visit/);
    // With a build site picked, a layer can be narrowed too (and skipped when it can't say).
    const none = await loadBlockData(cal, bp, store, { calendar: { view: "month", anchor: (await import("./dates")).localToday(new Date(), bp.business.timezone) }, layerFilters: { [WORK.table]: null } });
    if (none.kind !== "records") throw new Error("records");
    expect(none.layers).toBeUndefined();
  });
});
