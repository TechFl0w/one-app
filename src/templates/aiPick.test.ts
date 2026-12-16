import { describe, expect, it } from "vitest";
import { cleanPick, PICK_SCHEMA, pickPrompt } from "./aiPick";
import { TEMPLATES } from ".";

describe("reading the owner's words with a model", () => {
  it("the instructions list every ready-made app and its options", () => {
    const p = pickPrompt();
    for (const t of TEMPLATES.filter((x) => x.id !== "blank")) expect(p).toContain(`## ${t.id}:`);
    expect(p).toContain("landscaping = Landscaping & gardens");
    expect(p).not.toContain("## blank");
    expect(p).toContain("extras chair_rent");
  });

  it("the reply can only name a ready-made app", () => {
    const ids = PICK_SCHEMA.properties.templateId.enum;
    expect(ids).toEqual(TEMPLATES.filter((x) => x.id !== "blank").map((x) => x.id));
    expect(ids).not.toContain("none");
  });

  it("keeps real answers and drops made-up ones", () => {
    expect(
      cleanPick({
        templateId: "projects",
        answers: [
          { question: "projects", values: ["OneApp", " Farm Hub ", "OneApp", ""] },
          { question: "extras", values: ["milestones", "teleport"] },
          { question: "nope", values: ["x"] },
        ],
        name: " Building Waves Tech ",
      }),
    ).toEqual({ templateId: "projects", answers: { projects: ["OneApp", "Farm Hub"], extras: ["milestones"] }, name: "Building Waves Tech" });
  });

  it("a choice must be one of the options", () => {
    expect(cleanPick({ templateId: "contractor", answers: [{ question: "trade", values: ["plumbing"] }], name: null })!.answers).toEqual({ trade: "plumbing" });
    expect(cleanPick({ templateId: "contractor", answers: [{ question: "trade", values: ["dentistry"] }], name: null })!.answers).toEqual({});
  });

  it("it always picks a real app: \"none\", unknown templates and junk mean no pick (never an empty plan)", () => {
    expect(cleanPick({ templateId: "none", answers: [], name: null })).toBeNull();
    expect(cleanPick({ templateId: "spaceship", answers: [], name: null })).toBeNull();
    expect(cleanPick({ templateId: "blank", answers: [], name: null })).toBeNull();
    expect(cleanPick(null)).toBeNull();
    expect(cleanPick("projects")).toBeNull();
  });

  it("whatever it picks builds", () => {
    for (const t of TEMPLATES.filter((x) => x.id !== "blank")) {
      const pick = cleanPick({ templateId: t.id, answers: t.questions.map((q) => ({ question: q.id, values: "options" in q ? q.options.map((o) => o.id) : ["A", "B"] })), name: null })!;
      expect(() => t.build({ name: "Co", timezone: "UTC" }, pick.answers)).not.toThrow();
    }
  });
});
