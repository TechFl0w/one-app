import { describe, expect, it } from "vitest";
import { Blueprint } from "@/schema/blueprint";
import { TEMPLATES } from "@/templates";
import { applyChangeSet } from "./changeSet";
import { publishOps } from "./siteDraft";
import { fillInput, readFill, readFilled, writtenSections, type FillGathered } from "./siteFill";
import { buildSite, setupDraft, startWords, designTheme, type SiteSetupChoice } from "./siteTemplates";

const contractor = () => TEMPLATES.find((t) => t.id === "contractor")!.build({ name: "History of Anything", timezone: "America/Winnipeg" }, {}).blueprint;
const commit = (bp: Blueprint, ops: unknown[]) => Blueprint.parse(applyChangeSet(bp, { baseVersion: bp.version, source: "ui", ops: ops as never }).blueprint);

const gathered = (over: Partial<FillGathered> = {}): FillGathered => ({
  business: { name: "History of Anything", type: "other", socials: ["https://youtube.com/@historyofanything"] },
  kinds: ["creator", "shop"],
  likely: "shop",
  allowed: ["about", "highlights", "photos", "work", "steps", "faq", "cta", "contact"],
  liveServices: false,
  services: [],
  tables: [
    { label: "Content", count: 14, people: false, fields: ["Title", "Live link", "Views"], records: [{ title: "The Godfather", values: { Views: "1200" }, photos: ["p1"] }] },
    { label: "Contacts", count: 40, people: true, fields: [], records: [] },
  ],
  photos: [
    { ref: "p1", path: "b1/tbl_content/x/godfather.jpg", name: "godfather.jpg", from: "Content: The Godfather" },
    { ref: "p2", path: "b1/tbl_shots/y/opening.jpg", name: "opening.jpg", from: "Shots: Opening" },
  ],
  ...over,
});

const answer = {
  kind: "creator",
  parts: ["about", "work", "photos", "steps", "contact", "team"],
  headline: "History of Anything",
  line: "Short history videos about films, places and things.",
  about: "I make short videos about the history behind films and everyday things.",
  about_photo: "p2",
  highlights: null,
  steps: null,
  reasons: null,
  services: [{ title: "Should not show", text: "No", photo: null }],
  faq: [],
  work: { title: "Latest videos", items: [{ title: "The Godfather", text: "How the film came to be.", photo: "p1" }, { title: "Made up", text: "x", photo: "p99" }] },
  cover: "p9",
  gallery: ["p1", "p2", "p1", "nope"],
  gallery_title: "Behind the videos",
  cta: { title: "Watch the latest", text: "New videos every week on the channel.", button: "Subscribe" },
};

describe("website fill from the business's records", () => {
  it("reads people's tables as a count only, and pictures by ref", () => {
    const text = fillInput(gathered());
    expect(text).toContain("Contacts (40 people; private, not shown)");
    expect(text).toContain("The Godfather — Views: 1200 [pictures p1]");
    expect(text).toContain("p2: Shots: Opening (opening.jpg)");
    expect(text).not.toContain("b1/tbl_shots");
  });

  it("keeps only parts the business can have, refs from the list, and parts that have words", () => {
    const fill = readFill(answer, gathered())!;
    expect(fill.kind).toBe("creator");
    // "team" can't work here and "steps" has no words: both left out.
    expect(fill.parts).toEqual(["about", "photos", "work", "contact"]);
    expect(fill.cover).toBeUndefined();
    expect(fill.gallery.map((g) => g.name)).toEqual(["godfather.jpg", "opening.jpg"]);
    expect(fill.lists.work).toHaveLength(2);
    expect(fill.lists.work[0].image?.path).toBe("b1/tbl_content/x/godfather.jpg");
    expect(fill.lists.work[1].image).toBeUndefined();
    expect(fill.lists.services.map((s) => s.title)).toEqual(["Should not show"]);
    expect(fill.filled.aboutImage?.name).toBe("opening.jpg");
    expect(fill.filled.written).toEqual(["about", "work"]);
  });

  it("writes no service cards when services are live from bookings, and won't pick a kind it can't have", () => {
    const fill = readFill({ ...answer, kind: "bookings" }, gathered({ liveServices: true }))!;
    expect(fill.lists.services).toEqual([]);
    expect(fill.kind).toBe("shop");
  });

  it("gives up (starter parts) on an answer it can't use", () => {
    expect(readFill(null, gathered())).toBeNull();
    expect(readFill({ parts: [], about: "" }, gathered())).toBeNull();
  });

  it("builds the AI's titles and words into the starter parts, and marks them for checking", () => {
    const bp = contractor();
    const fill = readFill({ ...answer, steps: { title: "From idea to video", items: [{ title: "Research", text: "Reading the sources." }] } }, gathered({ allowed: ["about", "highlights", "photos", "work", "steps", "faq", "cta", "contact"] }))!;
    const c: SiteSetupChoice = {
      template: "fresh",
      design: { accent: "#A4512F", background: "warm", fonts: "elegant", corners: "soft" },
      kind: fill.kind,
      parts: [...fill.parts, "steps", "cta"],
      words: fill.words,
      lists: fill.lists,
      gallery: fill.gallery.map((g) => ({ ...g, path: `${g.path.split("/")[0]}/site/a/${g.name}` })),
      filled: fill.filled,
    };
    const site = buildSite(bp, c);
    const by = (id: string) => site.sections.find((s) => s.id === id);
    expect(by("sec_work")).toMatchObject({ title: "Latest videos" });
    expect(by("sec_gallery")).toMatchObject({ title: "Behind the videos" });
    expect(by("sec_steps")).toMatchObject({ title: "From idea to video", numbered: true });
    expect(by("sec_about")).toMatchObject({ image: { name: "opening.jpg" } });
    expect(site.aiWords).toEqual(expect.arrayContaining(["sec_hero", "sec_about", "sec_work"]));
    // The site the setup makes is one the app accepts.
    const saved = commit(bp, [{ op: "setTheme", theme: designTheme(c.design, bp.theme) }, { op: "setSite", site }]);
    expect(saved.site?.aiWords).toEqual(site.aiWords);
  });

  it("the check mark ends when the owner publishes the draft", () => {
    let bp = commit(contractor(), [{ op: "setSite", site: { ...buildSite(contractor(), { template: "fresh", design: { accent: "#A4512F", background: "warm", fonts: "elegant", corners: "soft" }, kind: "shop", parts: ["about"], words: startWords(contractor(), "shop") }), enabled: true } }]);
    const built = { ...buildSite(bp, { template: "fresh", design: { accent: "#A4512F", background: "warm", fonts: "elegant", corners: "soft" }, kind: "shop", parts: ["about"], words: { headline: "H", line: "L", about: "A" }, filled: { written: ["about"] } }) };
    bp = commit(bp, [{ op: "setSiteDraft", draft: setupDraft(bp, built, bp.theme!) }]);
    expect(bp.site?.draft?.site.aiWords).toEqual(["sec_hero", "sec_about"]);
    bp = commit(bp, publishOps(bp));
    expect(bp.site?.aiWords).toBeUndefined();
  });

  it("checks the AI's words again when they come back from the browser", () => {
    const photo = (v: unknown) => {
      const p = v as { path?: string; name?: string } | null;
      return p?.path?.startsWith("b1/site/") ? { path: p.path, name: p.name ?? "photo" } : null;
    };
    const f = readFilled({ highlights: { title: "x".repeat(200), items: [{ title: "A", text: "B", image: { path: "b1/records/z/p.jpg", name: "p" } }] }, aboutImage: { path: "b1/site/a/x.jpg", name: "x" }, written: ["about", "bogus"] }, photo)!;
    expect(f.highlights?.title).toHaveLength(80);
    expect(f.highlights?.items[0].image).toBeUndefined();
    expect(f.aboutImage?.path).toBe("b1/site/a/x.jpg");
    expect(f.written).toEqual(["about"]);
    expect(readFilled("nope", photo)).toBeUndefined();
  });

  it("marks only sections that are on the page", () => {
    expect(writtenSections({ written: ["about", "faq"] }, ["sec_hero", "sec_about"])).toEqual(["sec_hero", "sec_about"]);
  });
});
