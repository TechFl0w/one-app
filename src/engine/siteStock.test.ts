import { describe, expect, it } from "vitest";
import { Blueprint } from "@/schema/blueprint";
import { demoBlueprint } from "@/demo/salon";
import { TEMPLATES } from "@/templates";
import { applyChangeSet } from "./changeSet";
import { publishableSections, setSectionText, sitePhotoPaths, tagline } from "./site";
import { pageOrder } from "./siteStart";
import { STOCK_SETS, cityOf, isStockPath, stockPhotoUrls, stockSetFor } from "./siteStock";
import { buildSite, startWords, type SiteSetupChoice } from "./siteTemplates";

const contractor = () => TEMPLATES.find((t) => t.id === "contractor")!.build({ name: "Green Edge", timezone: "America/Vancouver" }, {}).blueprint;
const named = (bp: Blueprint, name: string, type = bp.business.type) => ({ ...bp, business: { ...bp.business, name, type } });
const commit = (bp: Blueprint, ops: unknown[]) => Blueprint.parse(applyChangeSet(bp, { baseVersion: bp.version, source: "ui", ops: ops as never }).blueprint);

describe("stock photos and words by kind of business", () => {
  it("matches whole words, so an electrician called Spark isn't a spa", () => {
    const spark = named(contractor(), "Spark Electrics", "appointments");
    expect(stockSetFor(spark).id).toBe("electric");
    expect(tagline(spark)).toBe("Safe, reliable electrical work, with clear quotes.");
    expect(tagline(spark)).not.toMatch(/treat yourself/i);
    expect(stockSetFor(named(demoBlueprint, "Harbour Day Spa", "appointments")).id).toBe("beauty");
  });
  it("knows clinics, salons, mechanics and the rest, by name first and then by the app's template", () => {
    expect(stockSetFor(named(demoBlueprint, "Align Chiropractic", "appointments")).id).toBe("clinic");
    expect(stockSetFor(demoBlueprint).id).toBe("beauty"); // Polished Nail Bar
    expect(stockSetFor(named(demoBlueprint, "Glow Hair", "appointments")).id).toBe("hair");
    expect(stockSetFor(named(contractor(), "Green Edge")).id).toBe("trades");
    expect(stockSetFor(named(contractor(), "Bright Wire Electrical")).id).toBe("electric");
    expect(stockSetFor(named(contractor(), "Pipe Pros Plumbing")).id).toBe("trades");
    expect(stockSetFor(named(contractor(), "Green Edge Landscaping")).id).toBe("garden");
    expect(stockSetFor(named(contractor(), "Joe's", "mechanic")).id).toBe("auto");
    expect(stockSetFor(named(contractor(), "Clear View", "glasses_shop")).id).toBe("eyewear");
    expect(stockSetFor(named(contractor(), "QA Studio 7", "appointments")).id).toBe("creative");
    expect(stockSetFor(named(contractor(), "Acme", "projects")).id).toBe("general");
  });
  it("leaves the booking words off the line when the business doesn't take bookings", () => {
    const clinic = named(contractor(), "Align Chiropractic");
    expect(clinic.scheduling).toBeUndefined();
    expect(tagline(clinic)).toBe("Feel better and move with ease.");
    expect(tagline(named(demoBlueprint, "Align Chiropractic"))).toMatch(/Book your visit online/);
  });
  it("every set has its photos, three points and two steps; photo paths turn into addresses", () => {
    for (const s of STOCK_SETS) {
      expect(s.gallery).toHaveLength(4);
      expect(s.points).toHaveLength(3);
      expect(s.steps).toHaveLength(2);
      expect(s.line.length).toBeLessThanOrEqual(300);
      for (const x of [...(s.services ?? []), ...(s.faq ?? []), ...(s.reasons?.items ?? [])]) {
        expect(x.title.length).toBeLessThanOrEqual(80);
        expect(x.text.length).toBeLessThanOrEqual(300);
      }
      expect((s.services ?? []).length).toBeLessThanOrEqual(6);
      expect((s.reasons?.items ?? []).length).toBeLessThanOrEqual(6);
    }
    const urls = stockPhotoUrls(["stock:photo-1768507423533-b87b62769758", "b/1/x.jpg", "stock:nope", undefined]);
    expect(Object.keys(urls)).toEqual(["stock:photo-1768507423533-b87b62769758"]);
    expect(urls["stock:photo-1768507423533-b87b62769758"]).toMatch(/^https:\/\/images\.unsplash\.com\/photo-1768507423533-b87b62769758\?/);
    expect(isStockPath("stock:nope")).toBe(false);
  });
});

describe("a fuller website from a template", () => {
  const all = (bp: Blueprint, kind: SiteSetupChoice["kind"]): SiteSetupChoice => ({
    template: "fresh",
    design: { accent: "#0E7490", background: "white", fonts: "clean", corners: "round" },
    kind,
    parts: ["about", "services", "highlights", "team", "photos", "steps", "hours", "cta", "contact"],
    words: startWords(bp, kind),
  });
  it("a clinic gets an opening photo, points, photos, steps and a closing button, all valid", () => {
    const bp = named(demoBlueprint, "Align Chiropractic", "appointments");
    const site = buildSite(bp, all(bp, "bookings"));
    expect(site.sections.map((s) => s.type)).toEqual(["hero", "services", "team", "about", "features", "gallery", "features", "hours", "cta", "contact"]);
    expect(site.sections[0]).toMatchObject({ image: { path: expect.stringMatching(/^stock:/) }, cta: "book" });
    const steps = site.sections.find((s) => s.type === "features" && s.numbered);
    expect(steps).toMatchObject({ title: "How it works", items: [{ title: "Book online" }, { title: "Your assessment" }, { title: "Start feeling better" }] });
    expect(site.sections.find((s) => s.type === "cta")).toMatchObject({ title: "Ready to feel better?", cta: "book" });
    const saved = commit(bp, [{ op: "setSite", site }]);
    expect(saved.site?.sections).toHaveLength(10);
    const paths = sitePhotoPaths(saved, null).filter(isStockPath);
    expect(paths.length).toBeGreaterThanOrEqual(6);
  });
  it("a trade without bookings asks for a quote instead of booking, and says us, not me", () => {
    const bp = named(contractor(), "Spark Electrics");
    const site = buildSite(bp, all(bp, "shop"));
    expect(site.sections.map((s) => s.type)).toEqual(["hero", "features", "about", "features", "gallery", "features", "cta", "contact"]);
    expect(site.sections[1]).toMatchObject({ title: "Our services", items: expect.arrayContaining([{ title: "Panel upgrades", text: expect.any(String) }, { title: "EV chargers", text: expect.any(String) }]) });
    expect(site.sections.find((s) => s.type === "about")).toMatchObject({ title: "About us" });
    expect(site.sections.find((s) => s.type === "contact")).toMatchObject({ title: "Ask for a quote" });
    expect(site.sections[0]).toMatchObject({ subtitle: "Safe, reliable electrical work, with clear quotes.", cta: "contact" });
  });
  it("the owner's own photos replace the stock ones", () => {
    const bp = contractor();
    const photo = (n: number) => ({ path: `${"b".repeat(8)}/site/${n}/p.jpg`, name: "p.jpg" });
    const site = buildSite(bp, { ...all(bp, "shop"), cover: photo(9), gallery: [photo(1), photo(2)] });
    expect(site.sections[0]).toMatchObject({ image: photo(9) });
    expect(site.sections.find((s) => s.type === "gallery")).toMatchObject({ images: [photo(1), photo(2)] });
  });
  it("a business with a main photo of its own keeps it at the top", () => {
    const bp = { ...contractor(), business: { ...contractor().business, cover: { path: "b/1/cover.jpg", name: "c.jpg" } } };
    const site = buildSite(bp, all(bp, "shop"));
    expect(site.sections[0]).not.toHaveProperty("image");
  });
  it("an electrician with every part gets services, why us, where it works and questions, all valid", () => {
    const bp = { ...named(contractor(), "Spark Electrics"), business: { ...named(contractor(), "Spark Electrics").business, address: "4521 Fraser Street\nVancouver BC V5V 4G8" } };
    const parts = ["about", "services", "reasons", "highlights", "team", "photos", "steps", "area", "hours", "faq", "cta", "contact"] as SiteSetupChoice["parts"];
    const site = buildSite(bp, { ...all(bp, "shop"), parts });
    const titles = site.sections.map((s) => s.title);
    expect(titles).toEqual(expect.arrayContaining(["Our services", "Why choose us", "Recent work", "How it works", "Where we work", "Questions people ask", "Ask for a quote"]));
    expect(site.sections.find((s) => s.id === "sec_area")).toMatchObject({ intro: expect.stringMatching(/^Based in Vancouver/), items: [] });
    expect(site.sections.find((s) => s.id === "sec_reasons")).toBeUndefined();
    const saved = commit(bp, [{ op: "setSite", site }]);
    expect(publishableSections(saved.site!.sections).some((s) => s.id === "sec_area")).toBe(true);
  });
  it("a chiropractor gets its booked services, common reasons for a visit and first-visit questions", () => {
    const bp = named(demoBlueprint, "Align Chiropractic", "appointments");
    const parts = ["about", "services", "reasons", "highlights", "team", "photos", "steps", "area", "hours", "faq", "cta", "contact"] as SiteSetupChoice["parts"];
    const site = buildSite(bp, { ...all(bp, "bookings"), parts });
    expect(site.sections.find((s) => s.type === "services")).toBeDefined();
    expect(site.sections.find((s) => s.id === "sec_reasons")).toMatchObject({ title: "Common reasons people visit", items: expect.arrayContaining([{ title: "Back pain", text: expect.any(String) }]) });
    expect(site.sections.find((s) => s.id === "sec_faq")).toMatchObject({ questions: true, items: expect.arrayContaining([{ title: "What happens on my first visit?", text: expect.any(String) }]) });
    expect(site.sections.find((s) => s.id === "sec_area")).toBeUndefined();
    expect(commit(bp, [{ op: "setSite", site }]).site?.sections.length).toBe(site.sections.length);
  });
  it("reads the town from an address", () => {
    expect(cityOf("4521 Fraser Street\nVancouver BC V5V 4G8")).toBe("Vancouver");
    expect(cityOf("2150 Main St, Vancouver, BC")).toBe("Vancouver");
    expect(cityOf("12 King St W, Toronto, ON M5H 1A1")).toBe("Toronto");
    expect(cityOf("somewhere")).toBeUndefined();
    expect(cityOf(undefined)).toBeUndefined();
  });
  it("puts points and photos after About, steps before hours, the button above the form", () => {
    expect(pageOrder(["services", "team", "about", "hours", "contact"])).toEqual(["services", "reasons", "team", "about", "highlights", "photos", "work", "steps", "area", "hours", "faq", "cta", "contact"]);
    expect(pageOrder(["about", "services", "team", "contact", "hours"])).toEqual(["about", "highlights", "photos", "work", "services", "reasons", "team", "steps", "area", "faq", "cta", "contact", "hours"]);
  });
});

describe("editing points in place", () => {
  it("changes one point's words and leaves blank points off the live page", () => {
    const sections = [{ id: "sec_points", type: "features" as const, title: "What to expect", items: [{ title: "A", text: "a" }, { title: "B", text: "b" }] }];
    const next = setSectionText(sections, "sec_points", "item.1.title", "  Better   B ");
    expect(next[0]).toMatchObject({ items: [{ title: "A" }, { title: "Better B", text: "b" }] });
    const blank = setSectionText(setSectionText(next, "sec_points", "item.0.title", ""), "sec_points", "item.0.text", "");
    expect(publishableSections(blank)[0]).toMatchObject({ items: [{ title: "Better B" }] });
    expect(setSectionText(sections, "sec_points", "item.7.title", "x")).toEqual(sections);
  });
});
