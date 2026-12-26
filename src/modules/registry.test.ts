import { describe, expect, it } from "vitest";
import { emptyBlueprint } from "@/schema/blueprint";
import { templateById, TEMPLATES } from "@/templates";
import { ownerToolDefinitions } from "@/agent/ownerTools";
import { MODULES, moduleById, moduleForTemplate, moduleOf, toolGroupsFor } from "./registry";

const biz = { name: "Test", timezone: "America/Vancouver" };

describe("industry modules", () => {
  it("has unique, well-formed ids and points at real templates", () => {
    expect(new Set(MODULES.map((m) => m.id)).size).toBe(MODULES.length);
    for (const m of MODULES) {
      expect(m.id).toMatch(/^[a-z0-9-]+\/[a-z0-9_-]+$/);
      expect(m.id.startsWith(`${m.author}/`)).toBe(true);
      if (m.template) expect(templateById(m.template.id), m.id).toBeDefined();
    }
  });

  it("stamps every built app with its module", () => {
    for (const t of TEMPLATES) {
      const { blueprint } = t.build(biz, {});
      expect(moduleById(blueprint.business.module?.id), t.id).toBeDefined();
    }
    expect(templateById("appointments")!.build(biz, { kind: "health" }).blueprint.business.module?.id).toBe("tailorwaves/chiro");
    expect(templateById("appointments")!.build(biz, { kind: "hair" }).blueprint.business.module?.id).toBe("tailorwaves/salon");
    expect(templateById("contractor")!.build(biz, {}).blueprint.business.module?.id).toBe("tailorwaves/trades");
    expect(moduleForTemplate("nope").id).toBe("tailorwaves/custom");
  });

  it("keeps the stored module, and guesses one for apps made before modules", () => {
    const stored = templateById("appointments")!.build(biz, { kind: "health" }).blueprint;
    expect(moduleOf(stored)).toEqual({ module: moduleById("tailorwaves/chiro"), inferred: false });

    const old = { ...stored, business: { ...stored.business, module: undefined, name: "Denman Chiropractic & Acupuncture" } };
    expect(moduleOf(old).module.id).toBe("tailorwaves/chiro");
    expect(moduleOf(old).inferred).toBe(true);
    expect(moduleOf({ ...old, business: { ...old.business, name: "Lola's Nails" }, tables: [] }).module.id).toBe("tailorwaves/salon");

    const farm = emptyBlueprint({ ...biz, type: "other" });
    farm.tables.push(
      { id: "tbl_equipment", label: "Equipment", fields: [{ id: "fld_eq_name", label: "Name", type: "text" }, { id: "fld_eq_serial", label: "Serial", type: "text" }] } as never,
      { id: "tbl_hours", label: "Hours", fields: [{ id: "fld_hr_machine", label: "Machine", type: "text" }, { id: "fld_hr_date", label: "Date", type: "date" }, { id: "fld_hr_hours", label: "Hours", type: "number" }] } as never,
    );
    expect(moduleOf(farm).module.id).toBe("tailorwaves/farm");
    expect(moduleOf(emptyBlueprint({ ...biz, type: "other" })).module.id).toBe("tailorwaves/custom");
    const trades = templateById("contractor")!.build({ ...biz, name: "Spine Chiro" }, {}).blueprint;
    expect(moduleOf({ ...trades, business: { ...trades.business, module: undefined } }).module.id).toBe("tailorwaves/chiro");
  });

  it("shows YouTube tools only to creators or businesses with a channel connected", () => {
    const clinic = templateById("appointments")!.build(biz, { kind: "health" }).blueprint;
    const names = (groups: ReturnType<typeof toolGroupsFor>) => ownerToolDefinitions({ groups }).map((t) => t.name);
    expect(names(toolGroupsFor(clinic)).some((n) => n.startsWith("youtube_"))).toBe(false);
    expect(names(toolGroupsFor(clinic, { youtube: true }))).toContain("youtube_overview");
    const creator = { ...clinic, business: { ...clinic.business, module: { id: "tailorwaves/creator", version: 1 } } };
    expect(names(toolGroupsFor(creator))).toContain("youtube_comments");
    // Without groups (tests, the demo) every tool is listed, as before.
    expect(ownerToolDefinitions().map((t) => t.name)).toContain("youtube_overview");
    expect(names(toolGroupsFor(clinic))).toContain("query_records");
  });
});
