import { describe, expect, it } from "vitest";
import { Blueprint } from "@/schema/blueprint";
import { demoBlueprint } from "@/demo/salon";
import { TEMPLATES } from "@/templates";
import { allSiteSections, defaultSite, duplicateLandingPage, landingSlug, offerState, leadSource, newLandingPage, publishableSections, setSectionText, siteCode, siteData, sitePhotoPaths, withLandingSection, withSiteSection } from "./site";
import { applyChangeSet, undoChangeSet } from "./changeSet";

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

  it("a whole-page design replaces every section and hides Tailor Waves' top bar and footer", () => {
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

describe("landing pages (offers, posts and ads)", () => {
  const bp = { ...demoBlueprint, site: defaultSite(demoBlueprint) };
  const put = (b: typeof bp, page: ReturnType<typeof newLandingPage>) => applyChangeSet(b, { baseVersion: b.version, source: "ui", ops: [{ op: "putSitePage", page }] });

  it("a new one is made for one offer: headline, booking, contact form; its own address", () => {
    const page = newLandingPage(bp, { title: "Winter sale: 20% off gel nails!", offer: "Book before Dec 31." });
    expect(page).toMatchObject({ id: "lp_winter_sale_20_off_gel_nails", slug: "winter-sale-20-off-gel-nails", title: "Winter sale: 20% off gel nails!", description: "Book before Dec 31." });
    expect(page.sections.map((x) => x.type)).toEqual(["hero", "services", "contact"]);
    expect(page.sections[0]).toMatchObject({ cta: "book", subtitle: "Book before Dec 31." });
    const r = put(bp, page);
    expect(Blueprint.parse(r.blueprint).site?.pages).toHaveLength(1);
    // Undo takes it away again.
    const undone = undoChangeSet(r.blueprint, r.inverse);
    expect(undone.blueprint.site?.pages).toBeUndefined();
  });

  it("addresses never clash, and reserved ones are skipped", () => {
    const first = newLandingPage(bp, { title: "Spring offer" });
    const b2 = put(bp, first).blueprint as typeof bp;
    expect(landingSlug("Spring offer", b2)).toBe("spring-offer-2");
    expect(newLandingPage(b2, { title: "Spring offer" }).id).toBe("lp_spring_offer_2");
    expect(landingSlug("OG", bp)).toBe("og-2");
    expect(landingSlug("Café crème ☕", bp)).toBe("cafe-creme");
  });

  it("the website checks addresses and section ids across all its pages", () => {
    const a = newLandingPage(bp, { title: "Offer A" });
    const b2 = put(bp, a).blueprint as typeof bp;
    expect(() => put(b2, { ...newLandingPage(b2, { title: "Offer B" }), slug: a.slug })).toThrow(/already uses \/offer-a/);
    expect(() => put(bp, { ...a, slug: "book" })).toThrow(/reserved/);
    expect(() => put(bp, { ...a, sections: [{ id: "sec_hero", type: "hero", title: "x" }] })).toThrow(/already exis/);
    expect(() => applyChangeSet(demoBlueprint, { baseVersion: demoBlueprint.version, source: "ui", ops: [{ op: "putSitePage", page: a }] })).toThrow(/Make the website first/);
  });

  it("a design can be the whole landing page, and the site's photos and code include it", () => {
    const comp = { id: "cmp_offer", label: "Offer", source: "x", compiled: "y" };
    const page = withLandingSection({ ...bp, components: [comp] }, "cmp_offer", { page: "lp_xmas", slug: "xmas", pageTitle: "Christmas gift cards", section: "sec_xmas_page", wholePage: true, images: [{ path: "b/1/x.jpg", name: "x.jpg" }] });
    expect(page).toMatchObject({ id: "lp_xmas", slug: "xmas", title: "Christmas gift cards", chrome: "none", sections: [{ type: "custom", component: "cmp_offer" }] });
    const b2 = { ...bp, components: [comp], site: { ...bp.site, pages: [page] } };
    expect(Blueprint.parse(b2).site?.pages?.[0].id).toBe("lp_xmas");
    expect(allSiteSections(b2.site).map((x) => x.id)).toContain("sec_xmas_page");
    expect(sitePhotoPaths(b2, null)).toContain("b/1/x.jpg");
    expect(Object.keys(siteCode(b2, page.sections))).toEqual(["cmp_offer"]);
    expect(siteCode(b2)).toEqual({}); // the home page doesn't ship the landing page's code
  });

  it("leads say which page and which post or ad they came from", () => {
    expect(leadSource({ title: "Winter sale" }, { source: "instagram", medium: "social", campaign: "winter-sale" })).toBe("Winter sale page · instagram / social / winter-sale");
    expect(leadSource(null, { source: "google", campaign: "brand" })).toBe("Website · google / brand");
    expect(leadSource(null, {})).toBe("");
    expect(leadSource({ title: "X" }, { source: "<script>" })).toBe("X page · script");
  });
});

describe("landing page offers that end, and copies for the next campaign", () => {
  const bp = { ...demoBlueprint, site: defaultSite(demoBlueprint) };
  it("an offer ends after its last day in the business's time zone, worked out on every visit", () => {
    const page = { endsOn: "2026-12-31" };
    const tz = "America/Vancouver";
    expect(offerState(page, tz, new Date("2026-12-28T20:00:00Z"))).toEqual({ state: "open", daysLeft: 3 });
    expect(offerState(page, tz, new Date("2026-12-31T20:00:00Z"))).toEqual({ state: "open", daysLeft: 0 });
    // 3am UTC on Jan 1 is still Dec 31 in Vancouver: not over yet.
    expect(offerState(page, tz, new Date("2027-01-01T03:00:00Z")).state).toBe("open");
    expect(offerState(page, tz, new Date("2027-01-01T09:00:00Z")).state).toBe("ended");
    expect(offerState({}, tz).state).toBe("open");
  });

  it("a copy gets its own address and section ids, and no end date", () => {
    const page = { ...newLandingPage(bp, { title: "Spring offer" }), endsOn: "2026-04-30" };
    const b2 = { ...bp, site: { ...bp.site, pages: [page] } };
    const copy = duplicateLandingPage(b2, page);
    expect(copy).toMatchObject({ slug: "spring-offer-copy", title: "Spring offer (copy)" });
    expect(copy.endsOn).toBeUndefined();
    expect(copy.sections.map((x) => x.type)).toEqual(page.sections.map((x) => x.type));
    const r = applyChangeSet(b2, { baseVersion: b2.version, source: "ui", ops: [{ op: "putSitePage", page: copy }] });
    expect(Blueprint.parse(r.blueprint).site?.pages).toHaveLength(2);
    // A copy of the copy still fits.
    const b3 = r.blueprint as typeof b2;
    expect(() => applyChangeSet(b3, { baseVersion: b3.version, source: "ui", ops: [{ op: "putSitePage", page: duplicateLandingPage(b3, page) }] })).not.toThrow();
  });
});

describe("writing a custom section's code again", () => {
  it("keeps the owner's own words and photos", () => {
    const bp0 = applyChangeSet(demoBlueprint, { baseVersion: demoBlueprint.version, source: "ai", ops: [{ op: "putComponent", component: { id: "cmp_banner", label: "Banner", source: "x", compiled: "x" } }] }).blueprint;
    const first = withSiteSection(bp0, "cmp_banner", { section: "sec_banner" });
    const typed = { ...first, sections: first.sections.map((s) => (s.id === "sec_banner" && s.type === "custom" ? { ...s, content: { title: "Spring check-up deal" }, slots: { photo: { path: "b/site/a/p.jpg", name: "p.jpg" } }, order: { seasons: ["2", "1"] } } : s)) };
    const again = withSiteSection({ ...bp0, site: typed }, "cmp_banner", { section: "sec_banner" });
    expect(again.sections.find((s) => s.id === "sec_banner")).toMatchObject({ content: { title: "Spring check-up deal" }, slots: { photo: { name: "p.jpg" } }, order: { seasons: ["2", "1"] } });
  });
});

describe("repeating items in a custom section", () => {
  const custom = [{ id: "sec_seasons", type: "custom", component: "cmp_seasons" }, { id: "sec_hero", type: "hero" }] as unknown as Parameters<typeof setSectionText>[0];
  it("saves the owner's order, cleaned, and drops it when emptied", () => {
    const moved = setSectionText(custom, "sec_seasons", "order.seasons", "2,1,c1x1,bad,2");
    expect(moved[0]).toMatchObject({ order: { seasons: ["2", "1", "c1x1"] } });
    const back = setSectionText(moved, "sec_seasons", "order.seasons", "");
    expect(back[0]).not.toHaveProperty("order");
  });
  it("changes nothing on a section that isn't custom", () => {
    expect(setSectionText(custom, "sec_hero", "order.seasons", "2,1")[1]).not.toHaveProperty("order");
  });
  it("hands the order to the frame", () => {
    const d = siteData(demoBlueprint, null, {}, { booking: false, contact: false, currency: "CAD", order: { seasons: ["2", "1"] } });
    expect(d.order).toEqual({ seasons: ["2", "1"] });
  });
});
