import { describe, expect, it } from "vitest";
import { Blueprint } from "@/schema/blueprint";
import { TEMPLATES } from "@/templates";
import { applyChangeSet } from "./changeSet";
import { startDraft } from "./siteDraft";
import { opsIntoDraft, siteForAssistant, siteListLines, siteListOps, type SiteListEdit } from "./siteListEdit";
import { buildSite, startWords } from "./siteTemplates";

const photo = { path: "biz/chat/1/panel.jpg", name: "panel.jpg" };

/** A contractor with a built website that has questions and one piece of recent work. */
function built(): Blueprint {
  const bp = TEMPLATES.find((t) => t.id === "contractor")!.build({ name: "Spark Electrics", timezone: "America/Vancouver" }, {}).blueprint;
  const site = buildSite(bp, {
    template: "classic",
    design: { accent: "#A4512F", background: "warm", fonts: "elegant", corners: "soft" },
    kind: "shop",
    parts: ["about", "work", "faq", "contact"],
    words: startWords(bp, "shop"),
    lists: { faq: [{ title: "Do you give quotes?", text: "Yes, free." }], work: [{ title: "Kitchen rewire", text: "Old kitchen.\n\nNew circuits.", image: photo }] },
  });
  return Blueprint.parse(applyChangeSet(bp, { baseVersion: bp.version, source: "ui", ops: [{ op: "setSite", site }] }).blueprint);
}
const apply = (bp: Blueprint, e: SiteListEdit) => Blueprint.parse(applyChangeSet(bp, { baseVersion: bp.version, source: "ai", ops: siteListOps(bp, e).ops }).blueprint);
const faqOf = (s: Blueprint["site"]) => s?.sections.find((x) => x.id === "sec_faq");

describe("the assistant changing a list on a built website", () => {
  it("adds a question live, keeping the others, when no draft is open", () => {
    const bp = built();
    expect(siteListOps(bp, { section: "sec_faq", items: [] }).inDraft).toBe(false);
    const after = apply(bp, { section: "sec_faq", items: [{ keep: 1 }, { title: "Where do you work?", text: "All over the Lower Mainland." }] });
    expect(faqOf(after.site)).toMatchObject({ items: [{ title: "Do you give quotes?" }, { title: "Where do you work?" }] });
  });

  it("puts the change in the draft when one is open, and visitors keep the live site", () => {
    let bp = built();
    bp = Blueprint.parse(applyChangeSet(bp, { baseVersion: bp.version, source: "ui", ops: [{ op: "setSiteDraft", draft: startDraft(bp) }] }).blueprint);
    const { inDraft } = siteListOps(bp, { section: "sec_faq", items: [] });
    expect(inDraft).toBe(true);
    const after = apply(bp, { section: "sec_faq", items: [{ title: "Where do you work?", text: "Everywhere." }] });
    expect(faqOf(after.site)).toMatchObject({ items: [{ title: "Do you give quotes?" }] });
    expect(faqOf(after.site?.draft?.site)).toMatchObject({ items: [{ title: "Where do you work?" }] });
    // The assistant sees the draft's lists.
    expect(siteListLines(after).join("\n")).toContain("as in the open draft");
    expect(siteListLines(after).join("\n")).toContain("1. Where do you work?");
  });

  it("adds a piece of recent work with a chat photo and keeps the story's paragraphs", () => {
    const bp = built();
    const work = bp.site!.sections.find((s) => s.type === "work")!;
    const pic = { path: "biz/chat/2/bath.jpg", name: "bath.jpg" };
    const after = apply(bp, { section: work.id, items: [{ keep: 1 }, { title: "Bathroom fan", text: "Damp bathroom.\n\nNew fan and timer.", image: pic }] });
    const items = after.site!.sections.find((s) => s.id === work.id);
    expect(items).toMatchObject({ items: [{ title: "Kitchen rewire", image: photo }, { title: "Bathroom fan", text: "Damp bathroom.\n\nNew fan and timer.", image: pic }] });
    expect(siteListLines(after).join("\n")).toContain("[photo]");
  });

  it("refuses what it can't do: an unknown section, a section that isn't a list, a bad keep, a long card, a photo from elsewhere", () => {
    const bp = built();
    const work = bp.site!.sections.find((s) => s.type === "work")!.id;
    expect(() => siteListOps(bp, { section: "sec_nope", items: [] })).toThrow("no section");
    expect(() => siteListOps(bp, { section: "sec_faq", items: [{ keep: 4 }] })).toThrow("no item 4");
    expect(() => siteListOps(bp, { section: "sec_faq", items: [{ title: "Q", text: "x".repeat(400) }] })).toThrow("300");
    expect(() => siteListOps(bp, { section: work, items: [{ title: "T", text: "S", image: { path: "../../etc", name: "x" } }] })).toThrow("photo");
    const notList = bp.site!.sections.find((s) => s.type !== "features" && s.type !== "work")!;
    expect(() => siteListOps(bp, { section: notList.id, items: [] })).toThrow("isn't a list");
  });

  it("puts the assistant's whole-site change in the open draft, and leaves other changes alone", () => {
    const bp0 = built();
    expect(opsIntoDraft(bp0, [{ op: "setSite", site: bp0.site! }])).toBeNull();
    const bp = Blueprint.parse(applyChangeSet(bp0, { baseVersion: bp0.version, source: "ui", ops: [{ op: "setSiteDraft", draft: startDraft(bp0) }] }).blueprint);
    const read = siteForAssistant(bp);
    expect(read).toMatchObject({ in_draft: true });
    const site = (read as { site: NonNullable<Blueprint["site"]> }).site;
    expect(faqOf(site)).toMatchObject({ items: [{ title: "Do you give quotes?" }] });
    const ops = opsIntoDraft(bp, [{ op: "setSite", site: { ...site, title: "Spark Electrics, Burnaby" } }]);
    expect(ops?.[0].op).toBe("setSiteDraft");
    const after = Blueprint.parse(applyChangeSet(bp, { baseVersion: bp.version, source: "ai", ops: ops! }).blueprint);
    expect(after.site?.title).toBe(bp.site?.title);
    expect(after.site?.draft?.site.title).toBe("Spark Electrics, Burnaby");
    expect(opsIntoDraft(bp, [{ op: "setSite", site }, { op: "updateBusiness", business: bp.business }] as never)).toBeNull();
  });
});
