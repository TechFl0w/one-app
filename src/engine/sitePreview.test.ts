import { describe, expect, it } from "vitest";
import { Blueprint } from "@/schema/blueprint";
import type { ChangeSet, Operation } from "@/schema/changeSet";
import { demoBlueprint } from "@/demo/salon";
import { applyChangeSet } from "./changeSet";
import { defaultSite } from "./site";
import { draftBlueprint, publishOps, withoutDraft } from "./siteDraft";
import { routeSiteChanges, websiteComponentIds } from "./sitePreview";

const apply = (bp: Blueprint, ...ops: Operation[]) => applyChangeSet(bp, { baseVersion: bp.version, source: "ui", ops }).blueprint;
const cs = (bp: Blueprint, ops: Operation[], source: ChangeSet["source"] = "ai"): ChangeSet => ({ baseVersion: bp.version, source, ops });
/** What commitChangeSet saves: the change routed, then applied. */
const save = (bp: Blueprint, ops: Operation[], source: ChangeSet["source"] = "ai") => {
  const r = routeSiteChanges(bp, cs(bp, ops, source));
  return { bp: Blueprint.parse(applyChangeSet(bp, r.changeSet, { confirmed: true }).blueprint), drafted: r.drafted };
};

const page = { id: "cmp_page_home", label: "Home page", source: "export default function H() { return null }", compiled: "module.exports.default = () => null" };
const screen = { id: "cmp_dash", label: "Dashboard", source: "x", compiled: "app screen" };
const published = () => {
  const b = apply(demoBlueprint, { op: "putComponent", component: page }, { op: "putComponent", component: screen });
  return apply(b, { op: "setSite", site: { ...defaultSite(b), enabled: true, sections: [{ id: "sec_page", type: "custom", component: "cmp_page_home" }] } });
};

describe("preview first: a published website changes only when the owner publishes", () => {
  it("puts the assistant's words change in a new draft and leaves the live site", () => {
    const bp = published();
    const { bp: after, drafted } = save(bp, [{ op: "setSite", site: { ...bp.site!, title: "New title" } }]);
    expect(drafted).toBe(true);
    expect(after.site!.title).toBe(bp.site!.title);
    expect(draftBlueprint(after).site!.title).toBe("New title");
  });

  it("puts a custom page's code change in the draft, so the live page stays as it was", () => {
    const bp = published();
    const { bp: after, drafted } = save(bp, [{ op: "putComponent", component: { ...page, compiled: "new code" } }]);
    expect(drafted).toBe(true);
    expect(after.components!.find((c) => c.id === page.id)!.compiled).toBe(page.compiled);
    expect(draftBlueprint(after).components!.find((c) => c.id === page.id)!.compiled).toBe("new code");
    // Publishing makes it live.
    const live = apply(after, ...publishOps(after));
    expect(live.components!.find((c) => c.id === page.id)!.compiled).toBe("new code");
    expect(live.site!.draft).toBeUndefined();
  });

  it("changes app screens live in the same change", () => {
    const bp = published();
    const { bp: after } = save(bp, [
      { op: "putComponent", component: { ...screen, compiled: "new screen" } },
      { op: "putComponent", component: { ...page, compiled: "new page" } },
    ]);
    expect(after.components!.find((c) => c.id === screen.id)!.compiled).toBe("new screen");
    expect(after.components!.find((c) => c.id === page.id)!.compiled).toBe(page.compiled);
    expect(websiteComponentIds(bp).has(screen.id)).toBe(false);
  });

  it("adds to the draft that's already open", () => {
    const bp = published();
    const one = save(bp, [{ op: "setSite", site: { ...bp.site!, title: "One" } }]).bp;
    const two = save(one, [{ op: "setSite", site: { ...draftBlueprint(one).site!, description: "Two" } }]).bp;
    expect(draftBlueprint(two).site!.title).toBe("One");
    expect(draftBlueprint(two).site!.description).toBe("Two");
    expect(two.site!.title).toBe(bp.site!.title);
  });

  it("hides the website live, while its words wait in the draft", () => {
    const bp = published();
    const { bp: after } = save(bp, [{ op: "setSite", site: { ...bp.site!, enabled: false, title: "Hidden title" } }], "ui");
    expect(after.site!.enabled).toBe(false);
    expect(after.site!.title).toBe(bp.site!.title);
    expect(draftBlueprint(after).site!.title).toBe("Hidden title");
  });

  it("changes a hidden website straight away", () => {
    const bp = apply(published(), { op: "setSite", site: { ...withoutDraft(published()).site!, enabled: false } });
    const { bp: after, drafted } = save(bp, [{ op: "setSite", site: { ...bp.site!, title: "New title" } }]);
    expect(drafted).toBe(false);
    expect(after.site!.title).toBe("New title");
  });

  it("leaves undo, publishing and system changes as they are", () => {
    const bp = published();
    const set: Operation = { op: "setSite", site: { ...bp.site!, title: "Undo" } };
    expect(routeSiteChanges(bp, cs(bp, [set], "undo")).drafted).toBe(false);
    expect(routeSiteChanges(bp, cs(bp, [set], "system")).drafted).toBe(false);
    const open = save(bp, [set]).bp;
    expect(routeSiteChanges(open, cs(open, publishOps(open), "ui")).drafted).toBe(false);
  });

  it("opens no draft for a change that leaves the website as it is", () => {
    const bp = published();
    const { bp: after, drafted } = save(bp, [{ op: "setSite", site: bp.site! }]);
    expect(drafted).toBe(false);
    expect(after.site!.draft).toBeUndefined();
  });

  it("puts a new landing page in the draft", () => {
    const bp = published();
    const { bp: after } = save(bp, [{ op: "putSitePage", page: { id: "lp_offer", slug: "offer", title: "Offer", sections: [{ id: "sec_o", type: "hero" }] } }]);
    expect(after.site!.pages ?? []).toHaveLength(0);
    expect(draftBlueprint(after).site!.pages!.map((p) => p.id)).toEqual(["lp_offer"]);
  });
});

describe("a change made from the live site keeps what's waiting in the preview", () => {
  const twoSections = () => {
    const b = published();
    return apply(b, { op: "setSite", site: { ...b.site!, sections: [{ id: "sec_about", type: "about", title: "About us", text: "Hi" }, { id: "sec_why", type: "features", title: "Why choose us", items: [] }] } });
  };

  it("a style or icon sent as live plus one change doesn't undo the preview's words", () => {
    const bp = twoSections();
    const one = save(bp, [{ op: "setSite", site: { ...bp.site!, sections: bp.site!.sections.map((s) => (s.id === "sec_why" ? { ...s, title: "Why pick us" } : s)) } }]).bp;
    // The style form sends the live site with the new style.
    const two = save(one, [{ op: "setSite", site: { ...one.site!, style: { buttons: "pill" } } }]).bp;
    const view = draftBlueprint(two).site!;
    expect(view.sections.find((s) => s.id === "sec_why")?.title).toBe("Why pick us");
    expect(view.style).toEqual({ buttons: "pill" });
    expect(two.site!.sections.find((s) => s.id === "sec_why")?.title).toBe("Why choose us");
  });

  it("a section added from the live site joins the preview's changes, in its place", () => {
    const bp = twoSections();
    const one = save(bp, [{ op: "setSite", site: { ...bp.site!, sections: bp.site!.sections.map((s) => (s.id === "sec_about" ? { ...s, title: "About our crew" } : s)) } }]).bp;
    const banner = { id: "sec_banner", type: "banner" as const, text: "Spring special" };
    const two = save(one, [{ op: "setSite", site: { ...one.site!, sections: [one.site!.sections[0], banner, one.site!.sections[1]] } }]).bp;
    const view = draftBlueprint(two).site!;
    expect(view.sections.map((s) => s.id)).toEqual(["sec_about", "sec_banner", "sec_why"]);
    expect(view.sections[0].title).toBe("About our crew");
  });

  it("a change made from the preview's own version is taken as it is (a removal included)", () => {
    const bp = twoSections();
    const about = { ...bp.site!.sections[0], title: "About our crew" };
    const one = save(bp, [{ op: "setSite", site: { ...bp.site!, sections: [about, bp.site!.sections[1], { id: "sec_new", type: "banner", text: "New" }] } }]).bp;
    const view = draftBlueprint(one).site!;
    const two = save(one, [{ op: "setSite", site: { ...view, sections: view.sections.filter((s) => s.id !== "sec_new") } }]).bp;
    expect(draftBlueprint(two).site!.sections.map((s) => s.id)).toEqual(["sec_about", "sec_why"]);
    expect(draftBlueprint(two).site!.sections[0].title).toBe("About our crew");
  });
});
