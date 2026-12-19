import { describe, expect, it } from "vitest";
import { Blueprint } from "@/schema/blueprint";
import { TEMPLATES } from "@/templates";
import { applyChangeSet } from "./changeSet";
import { startDraft } from "./siteDraft";
import { siteForAssistant } from "./siteListEdit";
import { sitePageForAssistant, siteSectionOps, type SiteSectionEdit } from "./siteSectionEdit";
import { buildSite, startWords } from "./siteTemplates";

const photo = { path: "biz/site/1/needles.jpg", name: "needles.jpg" };

/** A clinic website with an Acupuncture page that opens with a photo. */
function built(): Blueprint {
  const bp = TEMPLATES.find((t) => t.id === "contractor")!.build({ name: "Denman Clinic", timezone: "America/Vancouver" }, {}).blueprint;
  const site = buildSite(bp, {
    template: "fresh",
    design: { accent: "#17694F", background: "warm", fonts: "elegant", corners: "soft" },
    kind: "shop",
    parts: ["about", "contact"],
    words: startWords(bp, "shop"),
    lists: { faq: [], work: [] },
  });
  const pages = [
    {
      id: "lp_acupuncture",
      slug: "acupuncture",
      title: "Acupuncture",
      sections: [
        { id: "sec_acu_hero", type: "hero" as const, title: "Acupuncture", subtitle: "", cta: "book" as const, image: photo },
        { id: "sec_acu_tcm", type: "about" as const, title: "Traditional Chinese Medicine", text: "A holistic system." },
      ],
    },
  ];
  return Blueprint.parse(applyChangeSet(bp, { baseVersion: bp.version, source: "ui", ops: [{ op: "setSite", site: { ...site, pages } }] }).blueprint);
}
const apply = (bp: Blueprint, e: SiteSectionEdit) => Blueprint.parse(applyChangeSet(bp, { baseVersion: bp.version, source: "ai", ops: siteSectionOps(bp, e).ops }).blueprint);
const acu = (bp: Blueprint) => bp.site!.pages!.find((p) => p.id === "lp_acupuncture")!;

describe("the assistant changing one section of the website", () => {
  it("changes only the words it was given, keeping the page's photo", () => {
    const after = apply(built(), { page: "lp_acupuncture", section: "sec_acu_tcm", set: { text: "New wording from the owner." } });
    expect(acu(after).sections[1]).toMatchObject({ id: "sec_acu_tcm", title: "Traditional Chinese Medicine", text: "New wording from the owner." });
    expect(acu(after).sections[0]).toMatchObject({ image: photo });
  });

  it("adds a credit line after a section, and removes and moves sections", () => {
    let bp = apply(built(), { page: "lp_acupuncture", add: { id: "sec_acu_credit", type: "banner", text: "Photo: Katherine Hanlon on Unsplash", tone: "neutral" }, after: "sec_acu_tcm" });
    expect(acu(bp).sections.map((s) => s.id)).toEqual(["sec_acu_hero", "sec_acu_tcm", "sec_acu_credit"]);
    bp = apply(bp, { page: "lp_acupuncture", section: "sec_acu_credit", move: "sec_acu_hero" });
    expect(acu(bp).sections.map((s) => s.id)).toEqual(["sec_acu_hero", "sec_acu_credit", "sec_acu_tcm"]);
    bp = apply(bp, { page: "lp_acupuncture", section: "sec_acu_credit", remove: true });
    expect(acu(bp).sections.map((s) => s.id)).toEqual(["sec_acu_hero", "sec_acu_tcm"]);
  });

  it("takes a field away with null, and refuses a section the schema doesn't allow", () => {
    const bp = built();
    const after = apply(bp, { page: "lp_acupuncture", section: "sec_acu_hero", set: { image: null } });
    expect(acu(after).sections[0]).not.toHaveProperty("image");
    expect(() => siteSectionOps(bp, { page: "lp_acupuncture", section: "sec_acu_tcm", set: { colour: "red" } })).toThrow(/isn't valid/);
    expect(() => siteSectionOps(bp, { page: "lp_acupuncture", section: "sec_acu_tcm", set: { type: "hero" } })).toThrow(/keeps its id and type/);
    expect(() => siteSectionOps(bp, { page: "lp_acupuncture", add: { id: "sec_acu_tcm", type: "banner", text: "x" } })).toThrow(/already on the website/);
    expect(() => siteSectionOps(bp, { page: "lp_nope", section: "sec_acu_tcm", set: { text: "x" } })).toThrow(/no page lp_nope/);
  });

  it("changes a home page section", () => {
    const bp = built();
    const hero = bp.site!.sections.find((s) => s.type === "hero")!;
    const after = apply(bp, { section: hero.id, set: { title: "Welcome to Denman" } });
    expect(after.site!.sections.find((s) => s.id === hero.id)).toMatchObject({ title: "Welcome to Denman" });
    expect(after.site!.pages).toEqual(bp.site!.pages);
  });

  it("goes in the draft when one is open; the live page stays", () => {
    let bp = built();
    bp = Blueprint.parse(applyChangeSet(bp, { baseVersion: bp.version, source: "ui", ops: [{ op: "setSiteDraft", draft: startDraft(bp) }] }).blueprint);
    expect(siteSectionOps(bp, { page: "lp_acupuncture", section: "sec_acu_tcm", set: { text: "Draft words." } }).inDraft).toBe(true);
    const after = apply(bp, { page: "lp_acupuncture", section: "sec_acu_tcm", set: { text: "Draft words." } });
    expect(acu(after).sections[1]).toMatchObject({ text: "A holistic system." });
    expect(after.site!.draft!.site.pages!.find((p) => p.id === "lp_acupuncture")!.sections[1]).toMatchObject({ text: "Draft words." });
  });
});

describe("read_site on a big website", () => {
  it("reads one page in full, and lists pages in short when the site is long", () => {
    const bp = built();
    expect(sitePageForAssistant(bp, "lp_acupuncture")).toMatchObject({ page: "lp_acupuncture", sections: [{ image: photo }, { text: "A holistic system." }] });
    const long = "Words. ".repeat(500);
    const big = Blueprint.parse(
      applyChangeSet(bp, {
        baseVersion: bp.version,
        source: "ui",
        ops: Array.from({ length: 12 }, (_, i) => ({ op: "putSitePage" as const, page: { id: `lp_p${i}`, slug: `p${i}`, title: `Page ${i}`, sections: [{ id: `sec_p${i}`, type: "about" as const, text: long.slice(0, 2900) }] } })),
      }).blueprint,
    );
    const read = siteForAssistant(big) as { site: { pages: { sections: unknown[] }[] }; pages_in_short?: string };
    expect(read.pages_in_short).toMatch(/read_site with page/);
    expect(read.site.pages[0].sections[0]).toBe("sec_acu_hero (hero: Acupuncture)");
    expect(JSON.stringify(read).length).toBeLessThan(20_000);
  });
});

describe("a whole-site change from the assistant", () => {
  it("never drops pages it left out; only removeSitePage takes one away", async () => {
    const { keepSitePages } = await import("@/agent/ownerTools");
    const bp = built();
    const { pages: _p, ...withoutPages } = bp.site!;
    void _p;
    const [kept] = keepSitePages(bp, [{ op: "setSite", site: { ...withoutPages, title: "New" } }]);
    const after = Blueprint.parse(applyChangeSet(bp, { baseVersion: bp.version, source: "ai", ops: [kept] }).blueprint);
    expect(after.site!.pages!.map((p) => p.id)).toEqual(["lp_acupuncture"]);
    expect(acu(after).sections[0]).toMatchObject({ image: photo });
    const ops = keepSitePages(bp, [{ op: "setSite", site: { ...withoutPages } }, { op: "removeSitePage", pageId: "lp_acupuncture" }]);
    expect((ops[0] as { site: { pages?: unknown[] } }).site.pages ?? []).toEqual([]);
  });
});
