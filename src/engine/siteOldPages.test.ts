import { describe, expect, it } from "vitest";
import { oldSitePages, pageKind, readPage, cleanImport } from "./siteImport";
import { buildSite, replaceHome, recommendedTemplate, templateFor } from "./siteTemplates";
import { DEFAULT_PARTS, likelyKind } from "./siteStart";
import { applyChangeSet } from "./changeSet";
import { STANDARD_PAGES, asOnePage, layoutOf, plannedPages, withLayout } from "./siteOldPages";
import { templateById } from "@/templates";
import type { Blueprint } from "@/schema/blueprint";

const html = (title: string, nav: string) => `<html><head><title>${title}</title><meta name="description" content="${title} description"></head><body><header><nav>${nav}</nav></header><p>Words</p></body></html>`;
const NAV = `<a href="/">Home</a><a href="/services/">Services</a><a href="/gallery/">Gallery</a><a href="/testimonials/">Testimonials</a><a href="/blog/">Blog</a><a href="/contact/">Contact</a>`;

describe("oldSitePages", () => {
  it("reads the menu: one page of each kind, in order, with its address and search words", () => {
    const home = readPage(html("Beacon", NAV), "https://beacon.example/");
    const services = readPage(html("Landscaping Services | Beacon", NAV), "https://beacon.example/services/");
    expect(oldSitePages(home, [home, services])).toEqual([
      { kind: "services", label: "Services", slug: "services", title: "Landscaping Services | Beacon", description: "Landscaping Services | Beacon description" },
      { kind: "work", label: "Gallery", slug: "gallery" },
      { kind: "reviews", label: "Testimonials", slug: "testimonials" },
      { kind: "contact", label: "Contact", slug: "contact" },
    ]);
  });
  it("names kinds from the menu words first, then the address", () => {
    expect(pageKind("/p/12", "What clients say")).toBe("reviews");
    expect(pageKind("/our-projects", "")).toBe("work");
    expect(pageKind("/get-a-quote", "Get a quote")).toBe("contact");
    expect(pageKind("/shop", "Shop")).toBeNull();
  });
  it("keeps only clean pages coming back from the browser", () => {
    const imp = cleanImport({ url: "https://beaconlandscaping.ca/", pages: [{ kind: "services", label: "Services", slug: "services" }, { kind: "services", label: "Again", slug: "again" }, { kind: "evil", label: "X", slug: "x" }, { kind: "work", label: "Work", slug: "../etc" }] });
    expect(imp?.pages).toEqual([{ kind: "services", label: "Services", slug: "services" }]);
  });
});

describe("buildSite with the old site's pages", () => {
  const bp = { ...templateById("contractor")!.build({ name: "Beacon", timezone: "UTC" }, {}).blueprint, version: 1 } as Blueprint;
  const kind = likelyKind(bp);
  const template = recommendedTemplate(kind);
  const services = Array.from({ length: 8 }, (_, i) => ({ title: `Service ${i + 1}`, text: "What we do" }));
  const choice = {
    template,
    kind,
    design: templateFor(template).design,
    parts: DEFAULT_PARTS[kind],
    words: { headline: "Beacon", line: "Gardens", about: "First paragraph.\n\nSecond paragraph." },
    gallery: Array.from({ length: 10 }, (_, i) => ({ path: `b/site/x${i}/p${i}.jpg`, name: `p${i}.jpg` })),
    extra: { services, reviews: [{ text: "Great work.", name: "Ann" }, { text: "Lovely garden.", name: "Bo" }] },
    pages: [
      { kind: "services" as const, label: "Services", slug: "services", title: "Landscaping Services | Beacon", description: "All our services" },
      { kind: "work" as const, label: "Gallery", slug: "gallery" },
      { kind: "reviews" as const, label: "Testimonials", slug: "testimonials" },
      { kind: "contact" as const, label: "Contact", slug: "contact" },
    ],
  };
  const site = buildSite(bp, choice);

  it("makes a page for each, in the menu, at the old address", () => {
    expect(site.pages?.map((p) => [p.slug, p.menu, p.title])).toEqual([
      ["services", "Services", "Landscaping Services | Beacon"],
      ["gallery", "Gallery", "Gallery"],
      ["testimonials", "Testimonials", "Testimonials"],
      ["contact", "Contact", "Contact"],
    ]);
    expect(site.pages?.[0].description).toBe("All our services");
  });

  it("puts everything on the page and links the home section to it", () => {
    const svcPage = site.pages!.find((p) => p.slug === "services")!;
    const onPage = svcPage.sections.find((s) => s.type === "features");
    expect(onPage?.type === "features" && onPage.items.length).toBe(8);
    const home = site.sections.find((s) => s.id === "sec_offer");
    expect(home && "page" in home && home.page).toBe(svcPage.id);
    const gallery = site.sections.find((s) => s.type === "gallery");
    expect(gallery && "page" in gallery && gallery.page).toBe(site.pages!.find((p) => p.slug === "gallery")!.id);
    expect(site.sections.some((s) => s.type === "reviews")).toBe(true);
    // The contact page has its form once.
    expect(site.pages!.find((p) => p.slug === "contact")!.sections.filter((s) => s.type === "contact")).toHaveLength(1);
  });

  it("is a valid website, with no section id used twice", () => {
    const ids = [...site.sections, ...(site.pages ?? []).flatMap((p) => p.sections)].map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(() => applyChangeSet(bp, { baseVersion: 1, source: "ui", summary: "x", ops: [{ op: "setSite", site }] })).not.toThrow();
  });

  it("starting again replaces the pages it made, keeping their ids", () => {
    const withSite = { ...bp, site: { ...site, enabled: true } } as Blueprint;
    const again = buildSite(withSite, choice);
    expect(again.pages?.map((p) => p.id)).toEqual(site.pages?.map((p) => p.id));
    const merged = replaceHome(withSite.site!, again);
    expect(merged.pages).toHaveLength(4);
  });

  it("keeps everything on the home page when no pages are picked", () => {
    const one = buildSite(bp, { ...choice, pages: [] });
    expect(one.pages).toBeUndefined();
    expect(one.sections.every((s) => !("page" in s) || !s.page)).toBe(true);
  });

  it("switches between one page and a full website, keeping the owner's own pages", () => {
    const own = { id: "lp_offer", slug: "spring-offer", title: "Spring offer", sections: [{ id: "sec_offer_hero", type: "hero", subtitle: "", cta: "contact" }] } as unknown as NonNullable<typeof site.pages>[number];
    const full = { ...site, pages: [...(site.pages ?? []), own] };
    expect(layoutOf(full)).toBe("pages");
    const one = asOnePage(full);
    expect(layoutOf(one)).toBe("one");
    expect(one.pages?.map((p) => p.slug)).toEqual(["spring-offer"]);
    expect(one.sections.every((s) => !("page" in s) || !s.page)).toBe(true);
    const back = withLayout({ ...bp, site: one }, one, "pages");
    expect(back.pages?.map((p) => p.slug)).toEqual(["services", "our-work", "reviews", "about", "questions", "contact", "spring-offer"].filter((x) => back.pages!.some((p) => p.slug === x)));
    expect(back.pages?.at(-1)?.slug).toBe("spring-offer");
    expect(back.pages!.length).toBeGreaterThan(3);
    const ids = [...back.sections, ...(back.pages ?? []).flatMap((p) => p.sections)].map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(() => applyChangeSet(bp, { baseVersion: 1, source: "ui", summary: "x", ops: [{ op: "setSite", site: back }] })).not.toThrow();
  });

  it("plans the old site's pages, else the usual ones, and none for one page", () => {
    expect(plannedPages("one", choice.pages)).toEqual([]);
    expect(plannedPages("pages", choice.pages)).toBe(choice.pages);
    expect(plannedPages("pages", [])).toBe(STANDARD_PAGES);
  });

  it("doesn't start every site with an empty \"Where we work\"", () => {
    expect(site.sections.some((s) => s.id === "sec_area")).toBe(false);
  });
});
