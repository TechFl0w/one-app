import { describe, expect, it } from "vitest";
import { Blueprint, SiteSection } from "@/schema/blueprint";
import type { Operation } from "@/schema/changeSet";
import { TEMPLATES } from "@/templates";
import { applyChangeSet } from "./changeSet";
import { startDraft } from "./siteDraft";
import { siteListLines, siteListOps } from "./siteListEdit";
import { linkSitePageOps, makeSitePageOps } from "./sitePageEdit";
import { blankPage, menuPages, pageFor, pageLinkOf, pageSource, withoutLinksTo, withPageLink } from "./sitePages";

const photo = { path: "biz/chat/1/panel.jpg", name: "panel.jpg" };

/** An electrician with service cards and recent work on the home page. */
function built(): Blueprint {
  const bp = TEMPLATES.find((t) => t.id === "contractor")!.build({ name: "Spark Electrics", timezone: "America/Vancouver" }, {}).blueprint;
  const sections: SiteSection[] = [
    { id: "sec_hero", type: "hero", title: "Spark Electrics" },
    { id: "sec_cards", type: "features", title: "What we do", items: [{ title: "Home wiring", text: "New circuits and rewires." }, { title: "Panel upgrades", text: "100A to 200A." }] },
    { id: "sec_faq", type: "features", questions: true, items: [{ title: "Do you quote?", text: "Yes." }] },
    { id: "sec_work", type: "work", title: "Recent work", intro: "Jobs around town", items: [{ title: "Kitchen rewire", text: "Old kitchen.\n\nNew circuits.", image: photo }] },
  ];
  return Blueprint.parse(applyChangeSet(bp, { baseVersion: bp.version, source: "ui", ops: [{ op: "setSite", site: { enabled: true, sections } }] }).blueprint);
}
const apply = (bp: Blueprint, ops: Operation[]) => Blueprint.parse(applyChangeSet(bp, { baseVersion: bp.version, source: "ai", ops }).blueprint);
const sec = (bp: Blueprint, id: string) => bp.site!.sections.find((s) => s.id === id);

describe("website pages for services and work", () => {
  it("makes a page from a card with only its own words, and links the card to it", () => {
    const bp = built();
    const src = pageSource(bp.site!.sections, { section: "sec_cards", item: 0 })!;
    expect(src).toEqual({ kind: "card", title: "Home wiring", text: "New circuits and rewires." });
    const page = pageFor(bp, src, { menu: true });
    expect(page).toMatchObject({ id: "lp_home_wiring", slug: "home-wiring", title: "Home wiring", menu: "Home wiring", description: "New circuits and rewires." });
    expect(page.sections.map((s) => s.type)).toEqual(expect.arrayContaining(["hero", "about", "cta"]));
    const sections = withPageLink(bp.site!.sections, { section: "sec_cards", item: 0 }, page.id);
    expect(pageLinkOf(sections, { section: "sec_cards", item: 0 })).toBe("lp_home_wiring");
    expect(pageLinkOf(sections, { section: "sec_cards", item: 1 })).toBeUndefined();
    // The whole thing is a valid website, with section ids unique across it.
    const after = apply(bp, [{ op: "setSite", site: { ...bp.site!, sections } }, { op: "putSitePage", page }]);
    const ids = [...after.site!.sections, ...after.site!.pages!.flatMap((p) => p.sections)].map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(menuPages(after.site)).toEqual([{ id: "lp_home_wiring", slug: "home-wiring", label: "Home wiring" }]);
  });

  it("makes a page for one piece of work with its photo, and one with all the work", () => {
    const bp = built();
    const one = pageFor(bp, pageSource(bp.site!.sections, { section: "sec_work", item: 0 })!);
    expect(one.sections[0]).toMatchObject({ type: "hero", title: "Kitchen rewire", image: photo });
    expect(one.sections[1]).toMatchObject({ type: "about", title: "The project", text: "Old kitchen.\n\nNew circuits." });
    expect(one.menu).toBeUndefined();
    const all = pageFor(bp, pageSource(bp.site!.sections, { section: "sec_work" })!, { menu: true });
    expect(all).toMatchObject({ title: "Recent work", menu: "Our work" });
    expect(all.sections[0]).toMatchObject({ type: "work", title: "Recent work", intro: "Jobs around town", items: [{ title: "Kitchen rewire" }] });
    const linked = withPageLink(bp.site!.sections, { section: "sec_work" }, all.id);
    expect(sec({ ...bp, site: { ...bp.site!, sections: linked } }, "sec_work")).toMatchObject({ page: all.id });
  });

  it("can't link questions, and a link to a deleted page goes away", () => {
    const bp = built();
    expect(pageSource(bp.site!.sections, { section: "sec_faq", item: 0 })).toBeNull();
    let sections = withPageLink(bp.site!.sections, { section: "sec_cards", item: 1 }, "lp_panels");
    sections = withPageLink(sections, { section: "sec_work", item: 0 }, "lp_panels");
    sections = withPageLink(sections, { section: "sec_work" }, "lp_all");
    const clean = withoutLinksTo(sections, "lp_panels");
    expect(pageLinkOf(clean, { section: "sec_cards", item: 1 })).toBeUndefined();
    expect(pageLinkOf(clean, { section: "sec_work", item: 0 })).toBeUndefined();
    expect(pageLinkOf(clean, { section: "sec_work" })).toBe("lp_all");
    expect(() => withPageLink(bp.site!.sections, { section: "sec_gone", item: 0 }, "lp_x")).toThrow(/isn't on this page/);
  });

  it("links a service by its id, and a blank page has no made-up words", () => {
    const bp = built();
    const services: SiteSection = { id: "sec_services", type: "services" };
    const sections = withPageLink([services], { section: "sec_services", service: "rec_1" }, "lp_wiring");
    expect(sections[0]).toEqual({ id: "sec_services", type: "services", pages: { rec_1: "lp_wiring" } });
    expect(withPageLink(sections, { section: "sec_services", service: "rec_1" }, null)[0]).toEqual(services);
    const blank = blankPage(bp, "Areas we cover", true);
    expect(blank).toMatchObject({ title: "Areas we cover", menu: "Areas we cover" });
    expect(blank.description).toBeUndefined();
    expect(blank.sections.some((s) => s.type === "about")).toBe(false);
  });
});

describe("the assistant adding and linking pages", () => {
  it("adds a page for a card and links it, live when no draft is open", () => {
    const bp = built();
    const { ops, inDraft, page } = makeSitePageOps(bp, { title: "Panel upgrades", from: { section: "sec_cards", item: 2 } });
    expect(inDraft).toBe(false);
    const after = apply(bp, ops);
    expect(after.site!.pages!.map((p) => p.id)).toEqual([page.id]);
    expect(sec(after, "sec_cards")).toMatchObject({ items: [{ title: "Home wiring" }, { title: "Panel upgrades", page: page.id }] });
    expect(siteListLines(after).join("\n")).toContain(`2. Panel upgrades: 100A to 200A. → ${page.id}`);
  });

  it("puts the page in the draft when one is open", () => {
    let bp = built();
    bp = apply(bp, [{ op: "setSiteDraft", draft: startDraft(bp) }]);
    const { ops, inDraft, page } = makeSitePageOps(bp, { title: "Our work", from: { section: "sec_work" }, menu: "Projects" });
    expect(inDraft).toBe(true);
    const after = apply(bp, ops);
    expect(after.site!.pages ?? []).toEqual([]);
    expect(after.site!.draft!.site.pages![0]).toMatchObject({ id: page.id, menu: "Projects" });
    expect(after.site!.draft!.site.sections.find((s) => s.id === "sec_work")).toMatchObject({ page: page.id });
  });

  it("links to an existing page, unlinks, and refuses what doesn't exist", () => {
    const bp = built();
    const made = apply(bp, makeSitePageOps(bp, { title: "About us", menu: true }).ops);
    expect(made.site!.pages![0]).toMatchObject({ title: "About us", menu: "About us" });
    const linked = apply(made, linkSitePageOps(made, { section: "sec_cards", item: 1, page: made.site!.pages![0].id }).ops);
    expect(sec(linked, "sec_cards")).toMatchObject({ items: [{ page: made.site!.pages![0].id }, {}] });
    const unlinked = apply(linked, linkSitePageOps(linked, { section: "sec_cards", item: 1, page: null }).ops);
    expect(pageLinkOf(unlinked.site!.sections, { section: "sec_cards", item: 0 })).toBeUndefined();
    expect(() => linkSitePageOps(made, { section: "sec_cards", item: 1, page: "lp_nope" })).toThrow(/no page lp_nope/);
    expect(() => linkSitePageOps(made, { section: "sec_faq", item: 1, page: made.site!.pages![0].id })).toThrow(/Questions/);
    expect(() => makeSitePageOps(bp, { title: "X", from: { section: "sec_cards", item: 9 } })).toThrow(/no card 9/);
  });

  it("finds a service by its name for its page", () => {
    const bp = built();
    const withServices = apply(bp, [{ op: "setSite", site: { ...bp.site!, sections: [...bp.site!.sections, { id: "sec_services", type: "services" }] } }]);
    const services = [{ id: "rec_wire", name: "Home wiring", description: "Full rewires." }];
    const { ops, page } = makeSitePageOps(withServices, { title: "Home wiring", from: { section: "sec_services", service: "home wiring" } }, services);
    const after = apply(withServices, ops);
    expect(sec(after, "sec_services")).toMatchObject({ pages: { rec_wire: page.id } });
    expect(page.sections.find((s) => s.type === "about")).toMatchObject({ text: "Full rewires." });
    expect(() => makeSitePageOps(withServices, { title: "X", from: { section: "sec_services", service: "Solar" } }, services)).toThrow(/no bookable service/);
  });

  it("keeps a card's page link when the assistant rewrites that card's text", () => {
    const bp = built();
    const linked = apply(bp, makeSitePageOps(bp, { title: "Panel upgrades", from: { section: "sec_cards", item: 2 } }).ops);
    const id = linked.site!.pages![0].id;
    const after = apply(linked, siteListOps(linked, { section: "sec_cards", items: [{ keep: 1 }, { title: "Panel upgrades", text: "Up to 200A, permits included." }] }).ops);
    expect(sec(after, "sec_cards")).toMatchObject({ items: [{}, { text: "Up to 200A, permits included.", page: id }] });
  });
});
