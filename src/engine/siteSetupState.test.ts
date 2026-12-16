import { describe, expect, it } from "vitest";
import { Blueprint } from "@/schema/blueprint";
import { TEMPLATES } from "@/templates";
import { applyChangeSet } from "./changeSet";
import { publishableSections, setSectionText, sitePhotoPaths } from "./site";
import { applySiteSetupEdit, readSiteSetup, siteSetupNote, type SiteSetupState } from "./siteSetupState";
import { readLists, startLists } from "./siteStart";
import { buildSite, startWords, type SiteSetupChoice } from "./siteTemplates";

const contractor = () => TEMPLATES.find((t) => t.id === "contractor")!.build({ name: "Spark Electrics", timezone: "America/Vancouver" }, {}).blueprint;
const choice = (bp: Blueprint, over: Partial<SiteSetupChoice> = {}): SiteSetupChoice => ({
  template: "classic",
  design: { accent: "#A4512F", background: "warm", fonts: "elegant", corners: "soft" },
  kind: "shop",
  parts: ["about", "services", "faq", "contact"],
  words: startWords(bp, "shop"),
  ...over,
});
const photo = { path: "biz/site/1/kitchen.jpg", name: "kitchen.jpg" };
const state = (over: Partial<SiteSetupState> = {}): SiteSetupState => ({
  step: 3,
  words: { headline: "Spark Electrics", line: "Wiring done right.", about: "" },
  parts: ["about", "faq"],
  available: ["about", "services", "faq", "work", "contact"],
  lists: { faq: [{ title: "Do you give quotes?", text: "Yes." }], services: [{ title: "Rewiring", text: "Old homes too." }], work: [] },
  liveServices: false,
  ...over,
});

describe("the owner's own lists in the website setup", () => {
  it("starts from the field's common questions and service cards, and no recent work", () => {
    const l = startLists(contractor());
    expect(l.faq.length).toBeGreaterThan(0);
    expect(l.services.length).toBeGreaterThan(0);
    expect(l.work).toEqual([]);
  });

  it("builds the questions, service cards and recent work the owner wrote, and the app accepts the site", () => {
    const bp = contractor();
    const lists = {
      faq: [{ title: "Where do you work?", text: "All over the Lower Mainland." }, { title: "  ", text: "" }],
      services: [{ title: "Panel upgrades", text: "100A to 200A." }],
      work: [{ title: "Kitchen rewire", text: "An old kitchen in Burnaby.\n\nNew circuits and lights.", image: photo }],
    };
    const site = buildSite(bp, choice(bp, { parts: ["about", "services", "work", "faq", "contact"], lists }));
    expect(site.sections.find((s) => s.id === "sec_faq")).toMatchObject({ type: "features", questions: true, items: [{ title: "Where do you work?" }] });
    expect(site.sections.find((s) => s.id === "sec_offer")).toMatchObject({ items: [{ title: "Panel upgrades", text: "100A to 200A." }] });
    const work = site.sections.find((s) => s.type === "work");
    expect(work).toMatchObject({ title: "Recent work", items: [{ title: "Kitchen rewire", image: photo }] });
    // The story keeps its paragraphs.
    expect(work?.type === "work" && work.items[0].text).toBe("An old kitchen in Burnaby.\n\nNew circuits and lights.");
    expect(site.sections.findIndex((s) => s.type === "work")).toBeLessThan(site.sections.findIndex((s) => s.id === "sec_faq"));
    const after = Blueprint.parse(applyChangeSet(bp, { baseVersion: bp.version, source: "ui", ops: [{ op: "setSite", site }] }).blueprint);
    expect(sitePhotoPaths(after, null)).toContain(photo.path);
  });

  it("leaves a part off when the owner removed every item, and Recent work off until there's a piece", () => {
    const bp = contractor();
    const site = buildSite(bp, choice(bp, { parts: ["about", "faq", "work", "contact"], lists: { faq: [], work: [] } }));
    expect(site.sections.some((s) => s.id === "sec_faq")).toBe(false);
    expect(site.sections.some((s) => s.type === "work")).toBe(false);
    // Without lists, the stock questions stay as before.
    expect(buildSite(bp, choice(bp)).sections.some((s) => s.id === "sec_faq")).toBe(true);
  });

  it("checks what the browser sends: text only, 12 at most, and only photos the business owns", () => {
    const own = (v: unknown) => ((v as { path?: string })?.path === photo.path ? photo : null);
    const raw = { faq: Array.from({ length: 20 }, (_, i) => ({ title: `Q${i}`, text: "A", extra: "x" })), work: [{ title: "Job", text: "Story", image: { path: "other/site/x.jpg", name: "x" } }, { title: "Job 2", text: "", image: photo }], services: "nope" };
    const l = readLists(raw, own)!;
    expect(l.faq).toHaveLength(12);
    expect(l.faq![0]).toEqual({ title: "Q0", text: "A" });
    expect(l.work).toEqual([{ title: "Job", text: "Story" }, { title: "Job 2", text: "", image: photo }]);
    expect(l.services).toBeUndefined();
    expect(readLists(null, own)).toBeUndefined();
  });
});

describe("the assistant and the open website setup", () => {
  it("replaces lists whole, ticks the part it filled, and ignores parts that can't work", () => {
    const next = applySiteSetupEdit(state(), { faq: [...state().lists.faq, { title: "Where do you work?", text: "Lower Mainland." }], work: [{ title: "Panel", text: "200A." }], add_parts: ["team"], remove_parts: ["about"] });
    expect(next.lists.faq).toHaveLength(2);
    expect(next.parts).toEqual(["work", "faq"]);
    expect(next.lists.services).toEqual(state().lists.services);
    expect(applySiteSetupEdit(state({ liveServices: true }), { services: [] }).lists.services).toEqual(state().lists.services);
    expect(applySiteSetupEdit(state(), { headline: "Bright homes" }).words).toMatchObject({ headline: "Bright homes", line: "Wiring done right." });
  });

  it("tells the assistant the setup is open, not missing, and ignores a malformed one", () => {
    const note = siteSetupNote(state());
    expect(note).toContain("step 3 of 3 (Words and parts)");
    expect(note).toContain("never say there's no website");
    expect(note).toContain("Do you give quotes?");
    expect(readSiteSetup(state())).toEqual(state());
    expect(readSiteSetup({ ...state(), parts: ["nope"] })).toBeUndefined();
    expect(readSiteSetup("x")).toBeUndefined();
  });
});

describe("recent work on a built website", () => {
  const work = { id: "sec_work", type: "work" as const, title: "Recent work", items: [{ title: "Kitchen", text: "Old story", image: photo }, { title: "", text: "" }] };
  it("edits a story in place, keeping its paragraphs", () => {
    const [s] = setSectionText([work], "sec_work", "item.0.text", "New story.\n\n\n\nSecond part.");
    expect(s.type === "work" && s.items[0]).toEqual({ title: "Kitchen", text: "New story.\n\nSecond part.", image: photo });
  });
  it("publishes without blank pieces, and drops the section when none are left", () => {
    expect(publishableSections([work])[0]).toMatchObject({ items: [{ title: "Kitchen" }] });
    expect(publishableSections([{ ...work, items: [{ title: " ", text: "" }] }])).toEqual([]);
  });
});
