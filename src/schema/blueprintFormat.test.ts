import { describe, expect, it } from "vitest";
import { BLUEPRINT_FORMAT, BlueprintFormatError, formatOf, upgradeBlueprint, UPGRADES } from "./blueprintFormat";
import { Blueprint } from "./blueprint";
import { TEMPLATES } from "@/templates";

const built = () => TEMPLATES[0].build({ name: "Biz", timezone: "UTC" }, {}).blueprint;

describe("blueprint format versions", () => {
  it("has one upgrade step for every format before the current one", () => {
    for (let f = 1; f < BLUEPRINT_FORMAT; f++) expect(typeof UPGRADES[f]).toBe("function");
    expect(Object.keys(UPGRADES).map(Number).every((f) => f < BLUEPRINT_FORMAT)).toBe(true);
  });

  it("treats a blueprint without a format as format 1", () => {
    expect(formatOf({})).toBe(1);
    expect(formatOf({ formatVersion: 3 })).toBe(3);
    expect(formatOf({ formatVersion: "2" })).toBe(1);
  });

  it("applies the steps in order and stamps the target format", () => {
    const steps = {
      1: (bp: Record<string, unknown>) => ({ ...bp, trail: ["1→2"] }),
      2: (bp: Record<string, unknown>) => ({ ...bp, trail: [...(bp.trail as string[]), "2→3"] }),
    };
    expect(upgradeBlueprint({ a: 1 }, steps, 3)).toEqual({ a: 1, trail: ["1→2", "2→3"], formatVersion: 3 });
    expect(upgradeBlueprint({ a: 1, formatVersion: 2, trail: [] }, steps, 3)).toEqual({ a: 1, trail: ["2→3"], formatVersion: 3 });
    expect(upgradeBlueprint({ a: 1, formatVersion: 3 }, steps, 3)).toEqual({ a: 1, formatVersion: 3 });
  });

  it("doesn't change the stored input", () => {
    const stored = { nested: { x: 1 } };
    upgradeBlueprint(stored, { 1: (bp) => ((bp.nested as { x: number }).x = 2, bp) }, 2);
    expect(stored).toEqual({ nested: { x: 1 } });
  });

  it("refuses a newer format and a gap in the steps", () => {
    expect(() => upgradeBlueprint({ formatVersion: 5 }, {}, 3)).toThrow(BlueprintFormatError);
    expect(() => upgradeBlueprint({}, { 1: (b) => b }, 3)).toThrow(/No upgrade from blueprint format 2/);
  });

  it("every parse upgrades and stamps the current format", () => {
    const bp = built();
    const { formatVersion: _f, ...old } = bp;
    void _f;
    expect(Blueprint.parse(old).formatVersion).toBe(BLUEPRINT_FORMAT);
  });

  it("a blueprint from a newer version of the app is a clear error, not a crash", () => {
    const r = Blueprint.safeParse({ ...built(), formatVersion: BLUEPRINT_FORMAT + 1 });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toMatch(/newer version of Tailor Waves/);
  });

  it("every template still parses in the current format", () => {
    for (const t of TEMPLATES) expect(Blueprint.safeParse(t.build({ name: "Biz", timezone: "UTC" }, {}).blueprint).success).toBe(true);
  });
});
