import { describe, expect, it } from "vitest";
import { Blueprint } from "@/schema/blueprint";
import { TEMPLATES } from "@/templates";
import { applyChangeSet } from "./changeSet";
import { setSectionText } from "./site";
import { siteFacts } from "./siteFacts";
import { siteForAssistant } from "./siteListEdit";
import { siteOutline, siteOutlineLines } from "./siteOutline";
import { buildSite, startWords } from "./siteTemplates";

/** A business that quotes, with a contact form and nothing else filled in: like a brand new landscaper. */
function quoting(): Blueprint {
  const made = TEMPLATES.find((t) => t.id === "contractor")!.build({ name: "Spark Electrics", timezone: "America/Vancouver" }, {}).blueprint;
  const bp = Blueprint.parse({ ...made, scheduling: undefined, business: { ...made.business, address: undefined, phone: undefined } });
  const site = buildSite(bp, {
    template: "fresh",
    design: { accent: "#17694F", background: "white", fonts: "modern", corners: "soft" },
    kind: "shop",
    parts: ["about", "faq", "contact"],
    words: startWords(bp, "shop"),
    lists: { faq: [{ title: "Do you give quotes?", text: "Yes, free." }] },
  });
  return Blueprint.parse(applyChangeSet(bp, { baseVersion: bp.version, source: "ui", ops: [{ op: "setSite", site }] }).blueprint);
}
const heroId = (bp: Blueprint) => bp.site!.sections.find((s) => s.type === "hero")!.id;

describe("the facts under a website's opening", () => {
  it("shows only what the business has, and says what would fill the rest", () => {
    const bp = quoting();
    const { shown, gaps } = siteFacts(bp, bp.site!.sections, { booking: false, contact: !!bp.site!.contact });
    expect(shown).toEqual([{ id: "book", label: "Quotes", value: "Ask online" }]);
    expect(gaps.map((g) => [g.id, g.why])).toEqual([["place", "missing"], ["open", "missing"], ["call", "missing"]]);
    expect(gaps.find((g) => g.id === "call")?.fill).toContain("phone");
  });

  it("can be hidden and shown again in place, in a fixed order", () => {
    const bp = quoting();
    const id = heroId(bp);
    let sections = setSectionText(bp.site!.sections, id, "fact.call", "hide");
    sections = setSectionText(sections, id, "fact.place", "hide");
    expect(sections.find((s) => s.id === id)).toMatchObject({ hideFacts: ["place", "call"] });
    sections = setSectionText(sections, id, "fact.book", "hide");
    expect(siteFacts(bp, sections, { booking: false, contact: true }).shown).toEqual([]);
    expect(siteFacts(bp, sections, { booking: false, contact: true }).gaps.find((g) => g.id === "book")?.why).toBe("hidden");
    for (const f of ["place", "call", "book"] as const) sections = setSectionText(sections, id, `fact.${f}`, "show");
    expect(sections.find((s) => s.id === id)).not.toHaveProperty("hideFacts");
  });

  it("ignores a fact key on a section that isn't the opening", () => {
    const bp = quoting();
    const faq = bp.site!.sections.find((s) => s.type === "features")!;
    expect(setSectionText(bp.site!.sections, faq.id, "fact.book", "hide")).toEqual(bp.site!.sections);
  });
});

describe("the assistant's picture of the website", () => {
  it("names the half-empty strip under the opening so it can match the owner's words to it", () => {
    const bp = quoting();
    const o = siteOutline(bp, bp.site!.sections, bp.site!.template, { booking: false, contact: true });
    expect(o.facts_under_opening).toEqual(["Quotes: Ask online"]);
    const strip = o.parts.find((p) => p.part.startsWith("the facts under the opening"))!;
    expect(strip.issues.join(" ")).toContain("1 fact of 4");
    expect(strip.issues.join(" ")).toContain('"Call" missing');
    expect(siteOutlineLines(bp).join("\n")).toContain("Facts under the opening: Quotes: Ask online");
  });

  it("gives read_site the outline with how to hide a fact", () => {
    const out = siteForAssistant(quoting()) as { page_outline: ReturnType<typeof siteOutline> };
    expect(out.page_outline.parts[0].part).toBe("the opening (top of the page)");
    expect(out.page_outline.notes.join(" ")).toContain("hideFacts");
  });

  it("flags a card row with a single card", () => {
    const bp = quoting();
    const sections = [...bp.site!.sections, { id: "sec_why", type: "features" as const, title: "Why us", items: [{ title: "Clear quotes", text: "Know the price first." }] }];
    const o = siteOutline(bp, sections, "fresh", { booking: false, contact: true });
    expect(o.parts.find((p) => p.id === "sec_why")?.issues).toContain("only 1 card, so the row looks half empty");
  });
});
