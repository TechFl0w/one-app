import { describe, expect, it } from "vitest";
import { Blueprint } from "@/schema/blueprint";
import { demoBlueprint } from "@/demo/salon";
import { TEMPLATES } from "@/templates";
import { defaultSite, publishableSections, setSectionText, siteCode, siteData, withSiteSection } from "./site";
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

describe("custom website sections (any design)", () => {
  const comp = { id: "cmp_landing", label: "Landing page", source: "export default function L() { return null }", compiled: "module.exports.default = () => null", css: ".x{}" };
  const other = { id: "cmp_dash", label: "Dashboard", source: "x", compiled: "secret app screen" };
  const bp = { ...demoBlueprint, components: [comp, other], site: defaultSite(demoBlueprint) };
  const apply = (site: ReturnType<typeof withSiteSection>) => applyChangeSet(bp, { baseVersion: bp.version, source: "ai", ops: [{ op: "setSite", site }] }).blueprint;

  it("a whole-page design replaces every section and hides One App's top bar and footer", () => {
    const site = withSiteSection(bp, "cmp_landing", { section: "sec_page", wholePage: true, fonts: ["Space Grotesk"] });
    expect(site.sections).toEqual([{ id: "sec_page", type: "custom", component: "cmp_landing", fonts: ["Space Grotesk"] }]);
    expect(site.chrome).toBe("none");
    expect(site.contact).toEqual(bp.site.contact); // the form still adds leads
    expect(Blueprint.parse(apply(site)).site?.sections).toHaveLength(1);
  });

  it("one section can sit among the standard ones, and rewriting it keeps its photos", () => {
    const site = withSiteSection(bp, "cmp_landing", { section: "sec_steps", after: "sec_hero", images: [{ path: "b/1/a.jpg", name: "a.jpg" }] });
    expect(site.sections.map((s) => s.id)).toEqual(["sec_hero", "sec_steps", "sec_services", "sec_team", "sec_hours", "sec_contact"]);
    expect(site.chrome).toBeUndefined();
    const again = withSiteSection({ ...bp, site }, "cmp_landing", { section: "sec_steps" }, { tone: "dark" });
    expect(again.sections[1]).toMatchObject({ type: "custom", images: [{ path: "b/1/a.jpg" }], props: { tone: "dark" } });
    expect(again.sections).toHaveLength(6);
  });

  it("a section must show a component that exists", () => {
    const site = withSiteSection(bp, "cmp_missing", { section: "sec_x" });
    expect(() => apply(site)).toThrow(/unknown component cmp_missing/);
  });

  it("visitors only get the code the site shows, never the app's other screens", () => {
    const site = withSiteSection(bp, "cmp_landing", { section: "sec_page", wholePage: true });
    expect(siteCode({ ...bp, site })).toEqual({ cmp_landing: { compiled: comp.compiled, css: ".x{}", label: "Landing page" } });
    expect(siteCode(bp)).toEqual({});
  });

  it("a section sees what the public site shows: details, services, team, hours and its photos", () => {
    const cat = { services: [{ id: "s1", name: "Gel manicure", price: 45, durationMin: 60, photo: "p/s1.jpg", practitionerIds: null }], practitioners: [{ id: "t1", name: "Mia" }] };
    const d = siteData({ ...bp, business: { ...bp.business, phone: "604-555-0100" } }, cat, { "p/s1.jpg": "https://x/s1", "b/1/a.jpg": "https://x/a" }, { booking: true, contact: true, currency: "CAD", images: [{ path: "b/1/a.jpg" }, { path: "b/1/missing.jpg" }] });
    expect(d.business).toMatchObject({ name: bp.business.name, phone: "604-555-0100" });
    expect(d.services).toEqual([{ id: "s1", name: "Gel manicure", price: 45, durationMin: 60, photo: "https://x/s1" }]);
    expect(d.team).toEqual([{ id: "t1", name: "Mia" }]);
    expect(d.images).toEqual(["https://x/a"]);
    expect(d.hours?.mon?.[0]).toMatchObject({ start: expect.any(String), end: expect.any(String) });
    expect(d).toMatchObject({ booking: true, contact: true, currency: "CAD" });
  });
});
