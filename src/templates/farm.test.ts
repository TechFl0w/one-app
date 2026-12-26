import { describe, expect, it } from "vitest";
import { templateById } from ".";
import { guessTemplate } from "./guess";
import { farmTables } from "@/integrations/cnhFieldOps";
import { moduleOf } from "@/modules/registry";

const build = (answers: Record<string, string | string[]> = {}) => templateById("farm")!.build({ name: "Prairie Acres", timezone: "America/Winnipeg" }, answers);

describe("the farm template (the Farms module)", () => {
  it("builds fields, land, machines, the season plan, jobs, bins and staff, as a farm", () => {
    const { blueprint: bp, seed } = build();
    expect(bp.tables.map((t) => t.id)).toEqual(expect.arrayContaining(["tbl_fields", "tbl_quarters", "tbl_equipment", "tbl_hours", "tbl_plan", "tbl_ops", "tbl_bins", "tbl_parts", "tbl_staff", "tbl_crops"]));
    expect(bp.pages.map((p) => p.label)).toEqual(["Today", "Plan", "Fields", "Farm jobs", "Machines", "Grain", "Staff"]);
    expect(bp.business.module).toEqual({ id: "tailorwaves/farm", version: 1 });
    expect(moduleOf(bp)).toMatchObject({ module: { id: "tailorwaves/farm" }, inferred: false });
    // CNH FieldOps finds the machines and hours it syncs.
    expect(farmTables(bp)).not.toBeNull();
    expect(seed.filter((s) => s.table === "tbl_crops").map((s) => s.data)).toEqual([
      { fld_cr_name: "Wheat", fld_cr_sort: 1, fld_cr_lb: 60 },
      { fld_cr_name: "Canola", fld_cr_sort: 2, fld_cr_lb: 50 },
      { fld_cr_name: "Barley", fld_cr_sort: 3, fld_cr_lb: 48 },
    ]);
  });

  it("shows the season plan as a month calendar that spans multi-day jobs", () => {
    const plan = build().blueprint.pages.find((p) => p.id === "pg_plan")!;
    expect(plan.layout.blocks[0]).toMatchObject({ type: "calendar", source: { table: "tbl_plan", field: "fld_pl_start" }, options: { view: "month", endField: "fld_pl_end" } });
  });

  it("works out what's in each bin from the hauls in and out", () => {
    const bins = build().blueprint.tables.find((t) => t.id === "tbl_bins")!;
    expect(bins.fields.find((f) => f.id === "fld_bn_in")).toMatchObject({ type: "rollup", via: "fld_op_to_bin", field: "fld_op_haul_bu" });
    expect(bins.fields.find((f) => f.id === "fld_bn_out")).toMatchObject({ type: "rollup", via: "fld_op_from_bin" });
    expect(bins.fields.find((f) => f.id === "fld_bn_now")).toMatchObject({ type: "formula", expression: "round(max(fld_bn_start + fld_bn_in - fld_bn_out, 0), 1)" });
  });

  it("leaves out bins, repairs and hiring unless asked, and adds hiring when asked", () => {
    const bare = build({ extras: [] }).blueprint;
    expect(bare.tables.some((t) => ["tbl_bins", "tbl_parts", "tbl_openings"].includes(t.id))).toBe(false);
    expect(bare.tables.find((t) => t.id === "tbl_equipment")!.fields.some((f) => f.id === "fld_eq_down")).toBe(false);
    const hiring = build({ extras: ["hiring"] }).blueprint;
    expect(hiring.tables.map((t) => t.id)).toEqual(expect.arrayContaining(["tbl_openings", "tbl_applicants"]));
  });

  it("onboarding recognises a farm and the crops it grows", () => {
    expect(guessTemplate("We farm 3000 acres of wheat, canola and peas near Dauphin and hire two seasonal workers")).toEqual({ templateId: "farm", answers: { crops: ["Wheat", "Canola", "Peas"], extras: ["grain", "repairs", "hiring"] } });
    expect(guessTemplate("Grain farm, I need to track machines and repairs")?.templateId).toBe("farm");
    expect(guessTemplate("I run a pharmacy")?.templateId).not.toBe("farm");
  });
});

describe("record titles", () => {
  it("a planned job titled by its kind reads as the kind's name, not its code", async () => {
    const { recordLabel } = await import("@/engine/blockData");
    const plan = build().blueprint.tables.find((t) => t.id === "tbl_plan")!;
    const row = { id: "00000000-0000-4000-8000-000000000001", tableId: "tbl_plan", data: { fld_pl_type: "opt_op_seeding", fld_pl_start: "2027-05-01" }, createdAt: "", updatedAt: "" };
    expect(recordLabel(plan, row)).toBe("Seeding");
  });
  it("adds a haul or a repair from its own list, with only the fields it needs", () => {
    const bp = build({ extras: ["grain", "repairs"] }).blueprint;
    const blk = (id: string) => bp.pages.flatMap((p) => p.layout.blocks).find((b) => b.id === id)!;
    expect(blk("blk_hauls").options).toMatchObject({ addDefaults: { fld_op_type: "opt_op_haul" } });
    expect(blk("blk_hauls").options?.addFields).toContain("fld_op_haul_bu");
    expect(blk("blk_repairs").options).toMatchObject({ addDefaults: { fld_op_type: "opt_op_repair" } });
    const ops = bp.tables.find((t) => t.id === "tbl_ops")!.fields.map((f) => f.id);
    for (const id of ["blk_hauls", "blk_repairs", "blk_jobs"]) for (const f of blk(id).options?.addFields as string[]) expect(ops).toContain(f);
  });
});
