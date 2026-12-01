import { describe, expect, it } from "vitest";
import { Blueprint } from "@/schema/blueprint";
import { demoBlueprint } from "@/demo/salon";
import { TEMPLATES } from "@/templates";
import { defaultSite, publishableSections, setSectionText } from "./site";
import { applyChangeSet } from "./changeSet";

describe("default website", () => {
  it("a salon gets booking, services, team, hours and a contact form that adds clients", () => {
    const site = defaultSite(demoBlueprint);
    expect(site.sections.map((s) => s.type)).toEqual(["hero", "services", "team", "hours", "contact"]);
    expect(site.sections[0]).toMatchObject({ cta: "book", title: demoBlueprint.business.name });
    expect(site.contact?.table).toBe(demoBlueprint.scheduling!.clients.table);
    // It's a valid part of the blueprint, set through a change set (and undoable).
    const r = applyChangeSet(demoBlueprint, { baseVersion: demoBlueprint.version, source: "ui", ops: [{ op: "setSite", site }] });
    expect(Blueprint.parse(r.blueprint).site?.sections).toHaveLength(5);
  });
  it("a contractor without booking asks for a quote", () => {
    const bp = TEMPLATES.find((t) => t.id === "contractor")!.build({ name: "Green Edge", timezone: "America/Vancouver" }, {}).blueprint;
    const site = defaultSite(bp);
    expect(site.sections.map((s) => s.type)).toEqual(["hero", "contact"]);
    expect(site.sections[0]).toMatchObject({ cta: "contact" });
  });
});

describe("editing website words in place", () => {
  const sections = [
    { id: "sec_hero", type: "hero", title: "Polished", subtitle: "Nails, done right" },
    { id: "sec_services", type: "services", title: "Services" },
    { id: "sec_about", type: "about", text: "We opened in 2019." },
    { id: "sec_reviews", type: "reviews", quotes: [{ text: "Lovely", name: "Ava" }] },
  ] as const satisfies readonly unknown[];
  const start = [...sections] as unknown as Parameters<typeof setSectionText>[0];

  it("changes only the word typed over, trimmed", () => {
    const next = setSectionText(start, "sec_hero", "title", "  Polished Nail Bar \n");
    expect(next[0]).toMatchObject({ title: "Polished Nail Bar", subtitle: "Nails, done right" });
    expect(next.slice(1)).toEqual(start.slice(1));
    expect(setSectionText(start, "sec_reviews", "quote.0.name", "Ava T")[3]).toMatchObject({ quotes: [{ text: "Lovely", name: "Ava T" }] });
    // Paragraphs survive in the about text; titles stay on one line.
    expect(setSectionText(start, "sec_about", "text", "Line one\n\nLine two")[2]).toMatchObject({ text: "Line one\n\nLine two" });
    expect(setSectionText(start, "sec_hero", "subtitle", "a\nb")[0]).toMatchObject({ subtitle: "a b" });
  });

  it("clearing an optional line removes it; limits hold", () => {
    expect(setSectionText(start, "sec_hero", "subtitle", "  ")[0]).not.toHaveProperty("subtitle");
    expect(setSectionText(start, "sec_services", "intro", "x".repeat(900))[1]).toMatchObject({ intro: "x".repeat(500) });
  });

  it("ignores keys a section doesn't have", () => {
    expect(setSectionText(start, "sec_services", "text", "nope")).toEqual(start);
    expect(setSectionText(start, "sec_hero", "intro", "nope")).toEqual(start);
    expect(setSectionText(start, "sec_reviews", "quote.5.text", "nope")).toEqual(start);
    expect(setSectionText(start, "sec_missing", "title", "nope")).toEqual(start);
  });

  it("the result is still a valid site; blank parts aren't published", () => {
    const blankAbout = setSectionText(start, "sec_about", "text", " ");
    const bp = Blueprint.parse({ ...demoBlueprint, site: { enabled: true, sections: publishableSections(blankAbout) } });
    expect(bp.site!.sections.map((x) => x.id)).toEqual(["sec_hero", "sec_services", "sec_reviews"]);
  });
});
