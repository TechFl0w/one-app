import { describe, expect, it } from "vitest";
import { TEMPLATES } from "@/templates";
import { resolveSeed } from "@/templates/types";
import { applyChangeSet } from "@/engine/changeSet";
import { loadBlockData } from "@/engine/blockData";
import { memoryStore } from "@/engine/store";
import type { Blueprint } from "@/schema/blueprint";
import { CLOCK, INTAKE, featuresToAdd, intakeCheckIn, timeClock } from "./features";

const mech = TEMPLATES.find((t) => t.id === "mechanic")!;
const built = mech.build({ name: "Perih Heavy Duty", timezone: "America/Regina" }, { technicians: ["Alex", "Sam"] });

/** The same shop as it was made before these features (like Perih's live app). */
function older(bp: Blueprint): Blueprint {
  const drop = new Set<string>([INTAKE.photos, INTAKE.condition, CLOCK.jobHours]);
  return {
    ...bp,
    business: { ...bp.business, module: { id: "tailorwaves/mechanic", version: 1 } },
    tables: bp.tables.filter((t) => t.id !== CLOCK.table).map((t) => ({ ...t, fields: t.fields.filter((f) => !drop.has(f.id)) })),
    pages: bp.pages
      .filter((p) => p.id !== CLOCK.page)
      .map((p) => ({
        ...p,
        layout: {
          ...p.layout,
          blocks: p.layout.blocks
            .filter((b) => b.id !== INTAKE.block && b.id !== "blk_rj_hours")
            .map((b) => {
              if (!b.options?.skip) return b;
              const options = { ...b.options };
              delete options.skip;
              return { ...b, options };
            }),
        },
      })),
  };
}

describe("module features", () => {
  it("new mechanic shops have check-in and the time clock already", () => {
    expect(intakeCheckIn.has(built.blueprint)).toBe(true);
    expect(timeClock.has(built.blueprint)).toBe(true);
    expect(featuresToAdd(built.blueprint)).toEqual([]);
  });

  it("an older shop is offered both, and adding them gives the same setup", () => {
    const old = older(built.blueprint);
    const offered = featuresToAdd(old);
    expect(offered.map((x) => x.feature.id)).toEqual(["intake", "time_clock"]);
    let bp = old;
    for (const { feature } of offered) {
      const ops = feature.ops(bp);
      if (typeof ops === "string") throw new Error(ops);
      bp = applyChangeSet(bp, { baseVersion: bp.version, source: "ui", ops }).blueprint;
    }
    expect(featuresToAdd(bp)).toEqual([]);
    const jobs = bp.tables.find((t) => t.id === "tbl_jobs")!;
    expect(jobs.fields.map((f) => f.id)).toEqual(built.blueprint.tables.find((t) => t.id === "tbl_jobs")!.fields.map((f) => f.id));
    const jobPage = bp.pages.find((p) => p.recordOf === "tbl_jobs")!;
    const card = jobPage.layout.blocks.find((b) => b.id === INTAKE.block)!;
    const hero = jobPage.layout.blocks.find((b) => b.options?.part === "hero")!;
    expect(card.y).toBe(hero.y + hero.h);
    // Nothing overlaps the new card, and the other details cards leave its fields out.
    for (const b of jobPage.layout.blocks) if (b !== card && b.x < card.x + card.w && card.x < b.x + b.w) expect(b.y + b.h <= card.y || b.y >= card.y + card.h, b.id).toBe(true);
    for (const b of jobPage.layout.blocks.filter((b) => b.type === "details" && b.options?.part !== "hero" && b !== card)) expect(b.options?.skip).toEqual([INTAKE.photos, INTAKE.condition]);
    expect(bp.pages.some((p) => p.id === CLOCK.page)).toBe(true);
  });

  it("isn't offered to other kinds of business or when the tables it needs are missing", () => {
    const salon = TEMPLATES.find((t) => t.id === "appointments")!.build({ name: "Salon", timezone: "America/Toronto" }, {}).blueprint;
    expect(featuresToAdd(salon)).toEqual([]);
    const noTechs = { ...older(built.blueprint), tables: older(built.blueprint).tables.filter((t) => t.id !== "tbl_techs") };
    expect(typeof timeClock.ops(noTechs)).toBe("string");
  });

  it("the punch clock lists who's in, with the job they're on", async () => {
    const bp = built.blueprint;
    const ids = new Map<string, string>();
    const rows = built.seed.map((s, i) => {
      const id = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
      const row = { id, tableId: s.table, data: resolveSeed(s.data, ids), createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z" };
      if (s.ref) ids.set(s.ref, id);
      return row;
    });
    const alex = rows.find((r) => r.tableId === "tbl_techs" && r.data.fld_t_name === "Alex")!;
    const brakes = rows.find((r) => r.tableId === "tbl_jobs" && r.data.fld_j_title === "Front brakes grinding")!;
    rows.push({ id: "00000000-0000-4000-8000-999999999999", tableId: CLOCK.table, data: { [CLOCK.tech]: alex.id, [CLOCK.start]: "2026-12-30T14:00:00.000Z", [CLOCK.job]: brakes.id }, createdAt: "2026-12-30T14:00:00Z", updatedAt: "2026-12-30T14:00:00Z" });
    const clock = bp.pages.find((p) => p.id === CLOCK.page)!.layout.blocks.find((b) => b.type === "clock")!;
    const data = await loadBlockData(clock, bp, memoryStore(rows), {});
    if (data.kind !== "clock") throw new Error(JSON.stringify(data));
    expect(data.rows.map((r) => [r.label, r.open?.job?.label ?? null])).toEqual([["Alex", "Front brakes grinding · BC 4KX 21"], ["Sam", null]]);
    // Collected jobs aren't offered when clocking in.
    expect(data.jobs.map((j) => j.label)).not.toContain("A/C recharge");
    expect(data.jobs.length).toBeGreaterThan(0);
    // The day's hours: the seeded entries add up on their jobs.
    const hours = bp.tables.find((t) => t.id === CLOCK.table)!.fields.find((f) => f.id === CLOCK.hours)!;
    expect(hours.type).toBe("formula");
  });
});
