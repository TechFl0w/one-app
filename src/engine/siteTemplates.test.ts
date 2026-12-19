import { describe, expect, it } from "vitest";
import { Blueprint, Theme } from "@/schema/blueprint";
import { demoBlueprint } from "@/demo/salon";
import { TEMPLATES } from "@/templates";
import { applyChangeSet } from "./changeSet";
import { draftOtherChanges, draftPages, publishOps } from "./siteDraft";
import {
  SITE_TEMPLATES,
  aboutText,
  buildSite,
  designFrom,
  designTheme,
  readableAccent,
  recommendedTemplate,
  setupDraft,
  siteLayout,
  startWords,
  whiteContrast,
  type SiteSetupChoice,
} from "./siteTemplates";

const contractor = () => TEMPLATES.find((t) => t.id === "contractor")!.build({ name: "Green Edge", timezone: "America/Vancouver" }, {}).blueprint;
const choice = (bp: Blueprint, over: Partial<SiteSetupChoice> = {}): SiteSetupChoice => ({
  template: "classic",
  design: { accent: "#A4512F", background: "warm", fonts: "elegant", corners: "soft" },
  kind: "bookings",
  parts: ["services", "team", "about", "hours", "contact"],
  words: startWords(bp, "bookings", ["Cut", "Colour", "Blow-dry", "Treatment"]),
  ...over,
});
const commit = (bp: Blueprint, ops: unknown[]) => Blueprint.parse(applyChangeSet(bp, { baseVersion: bp.version, source: "ui", ops: ops as never }).blueprint);

describe("website templates", () => {
  it("every template gives a valid theme and a site the app accepts", () => {
    for (const t of SITE_TEMPLATES) {
      const site = buildSite(demoBlueprint, choice(demoBlueprint, { template: t.id, design: t.design }));
      const theme = designTheme(t.design, { menu: "top" });
      expect(Theme.parse(theme)).toMatchObject({ menu: "top" });
      const bp = commit(demoBlueprint, [{ op: "setTheme", theme }, { op: "setSite", site }]);
      expect(bp.site?.template).toBe(t.id);
      expect(siteLayout(bp.site)).toEqual(t.layout);
    }
  });
  it("a site without a template keeps the original look", () => {
    expect(siteLayout(undefined)).toEqual(SITE_TEMPLATES[0].layout);
    expect(siteLayout({})).toMatchObject({ hero: "photo", services: "cards", nav: "float" });
  });
  it("suggests a template by what the website is for", () => {
    expect(recommendedTemplate("bookings")).toBe("fresh");
    expect(recommendedTemplate("creator")).toBe("editorial");
    expect(recommendedTemplate("shop")).toBe("studio");
  });
});

describe("building the website", () => {
  it("is never an empty shell: the owner's words, the live parts in the template's order, hidden until published", () => {
    const site = buildSite(demoBlueprint, choice(demoBlueprint));
    expect(site.enabled).toBe(false);
    expect(site.sections.map((s) => s.type)).toEqual(["hero", "about", "services", "team", "hours", "contact"]);
    expect(site.sections[0]).toMatchObject({ type: "hero", title: demoBlueprint.business.name, cta: "book" });
    const about = site.sections.find((s) => s.type === "about");
    expect(about && "text" in about && about.text).toContain("cut, colour and blow-dry, and more");
    expect(site.contact).toBeDefined();
  });
  it("leaves out parts with nothing behind them, lists a trade's services without bookings, and puts photos after the About text", () => {
    const bp = contractor();
    const photo = (n: number) => ({ path: `${"b".repeat(8)}/site/${n}/p.jpg`, name: "p.jpg" });
    const site = buildSite(bp, choice(bp, { kind: "shop", parts: ["about", "services", "team", "contact"], gallery: [photo(1), photo(2)], cover: photo(3), words: startWords(bp, "shop") }));
    expect(site.sections.map((s) => s.type)).toEqual(["hero", "about", "gallery", "features", "contact"]);
    expect(site.sections[3]).toMatchObject({ id: "sec_offer", title: "Our services" });
    expect(site.sections[0]).toMatchObject({ image: photo(3), cta: "contact" });
    expect(site.image).toEqual(photo(3));
  });
  it("starts with a line that fits the kind of site when the business type gives none", () => {
    const bp = { ...demoBlueprint, business: { ...demoBlueprint.business, type: "appointments", name: "QA Glow" } };
    expect(startWords(bp, "bookings").line).toBe("Book your next visit online in a minute.");
    expect(startWords(bp, "shop").line).toBe("Come by, call, or send us a question.");
    const salon = { ...bp, business: { ...bp.business, name: "Glow Hair" } };
    expect(startWords(salon, "bookings").line).toMatch(/book in a minute/i);
  });
  it("starting again keeps the words of the website that exists", () => {
    const built = buildSite(demoBlueprint, choice(demoBlueprint, { words: { headline: "Glow", line: "Calm cuts.", about: "Our story." } }));
    const bp = { ...demoBlueprint, site: built };
    expect(startWords(bp, "bookings")).toEqual({ headline: "Glow", line: "Calm cuts.", about: "Our story." });
  });

  it("tidies the words and falls back to the business name for an empty headline", () => {
    const site = buildSite(demoBlueprint, choice(demoBlueprint, { words: { headline: "   ", line: "  Fresh   cuts \n daily ", about: "Line one\n\n\n\nLine two" } }));
    expect(site.sections[0]).toMatchObject({ title: demoBlueprint.business.name, subtitle: "Fresh cuts daily" });
    const about = site.sections.find((s) => s.type === "about");
    expect(about && "text" in about && about.text).toBe("Line one\n\nLine two");
  });
});

describe("the first About text", () => {
  it("is made from the app's own details, with nothing invented", () => {
    const t = aboutText(demoBlueprint, "bookings", ["Cut", "Colour"]);
    expect(t).toBe(`Welcome to ${demoBlueprint.business.name}. We offer cut and colour. Book online any time, or send us a question and we’ll get back to you.`);
    expect(t).not.toMatch(/\d|award|years|best/i);
  });
  it("speaks for one person on a creator's site", () => {
    expect(aboutText(contractor(), "creator")).toMatch(/^Hi, and welcome to Green Edge\. Send me a message and I’ll get back to you\.$/);
  });
});

describe("the design", () => {
  it("keeps white button text readable on any colour", () => {
    for (const hex of ["#FFE066", "#A0E7E5", "#FFFFFF", "#17694F"]) expect(whiteContrast(readableAccent(hex))).toBeGreaterThanOrEqual(4.5);
    expect(readableAccent("#17694F")).toBe("#17694F");
  });
  it("starts from the colours a business already has", () => {
    const t = designTheme({ accent: "#2C5AA8", background: "stone", fonts: "warm", corners: "round" }, undefined);
    expect(designFrom(t, SITE_TEMPLATES[0].design)).toEqual({ accent: "#2C5AA8", background: "stone", fonts: "warm", corners: "round" });
    expect(designFrom(undefined, SITE_TEMPLATES[1].design)).toEqual(SITE_TEMPLATES[1].design);
  });
});

describe("text colour and buttons while designing", () => {
  it("keeps a picked text colour readable and saves the button shape as the website's style", () => {
    const t = designTheme({ accent: "#2C5AA8", background: "white", fonts: "warm", corners: "round", text: "#FFE066" }, undefined);
    expect(t.colors?.ink).toBeDefined();
    expect(t.colors?.ink).not.toBe("#FFE066");
    const plain = designTheme({ accent: "#2C5AA8", background: "white", fonts: "warm", corners: "round" }, undefined);
    expect(plain.colors?.ink).not.toBe(t.colors?.ink);
    const site = buildSite(demoBlueprint, choice(demoBlueprint, { design: { accent: "#A4512F", background: "warm", fonts: "elegant", corners: "soft", buttons: "pill" } }));
    expect(site.style).toEqual({ buttons: "pill" });
    expect(buildSite(demoBlueprint, choice(demoBlueprint)).style).toBeUndefined();
  });
});

describe("starting again on a live website", () => {
  it("goes into a draft: the live site stays, landing pages and settings are kept, and publishing makes it live", () => {
    const live = commit(demoBlueprint, [{ op: "setSite", site: { ...buildSite(demoBlueprint, choice(demoBlueprint, { template: "fresh" })), enabled: true, favicon: { path: "x/site/1/i.png", name: "i.png" } } }]);
    const theme = designTheme({ accent: "#6B3A5B", background: "white", fonts: "modern", corners: "square" }, live.theme);
    const draft = setupDraft(live, buildSite(live, choice(live, { template: "bold" })), theme, new Date("2026-12-16T00:00:00Z"));
    const bp = commit(live, [{ op: "setSiteDraft", draft }]);
    expect(bp.site?.template).toBe("fresh");
    expect(bp.site?.draft?.site).toMatchObject({ template: "bold", enabled: true, favicon: { name: "i.png" } });
    expect(draftOtherChanges(bp)).toEqual(expect.arrayContaining(["The booking page and website look", "The website template (how every page is laid out)"]));
    expect(draftPages(bp).find((p) => p.key === "home")?.status).toBe("changed");
    const out = commit(bp, publishOps(bp));
    expect(out.site?.template).toBe("bold");
    expect(out.site?.draft).toBeUndefined();
    expect(out.theme?.colors?.accent).toBe("#6B3A5B");
  });
  it("builds the parts that fit but weren't picked, hidden, so the owner can show them on the page", () => {
    const site = buildSite(demoBlueprint, choice(demoBlueprint, { parts: ["services", "about", "contact"], hidden: ["team", "hours", "about"] }));
    const byType = (t: string) => site.sections.filter((x) => x.type === t);
    expect(byType("team")[0]?.hidden).toBe(true);
    expect(byType("hours")[0]?.hidden).toBe(true);
    // A picked part stays shown even when it is also listed as hidden.
    expect(byType("about")[0]?.hidden).toBeUndefined();
    expect(byType("services")[0]?.hidden).toBeUndefined();
    const bp = commit(demoBlueprint, [{ op: "setSite", site }]);
    expect(bp.site?.sections.filter((x) => x.hidden).length).toBe(2);
  });
});
