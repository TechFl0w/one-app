import { describe, expect, it } from "vitest";
import { Blueprint } from "@/schema/blueprint";
import type { Operation } from "@/schema/changeSet";
import { demoBlueprint } from "@/demo/salon";
import { applyChangeSet, undoChangeSet } from "./changeSet";
import { defaultSite } from "./site";
import { checkPage, draftBlueprint, draftFromVirtual, draftOtherChanges, draftPages, publishOps, readyToPublish, liveSiteChanged, restoreSiteOps, startDraft, touchesSite, withoutDraft } from "./siteDraft";

const apply = (bp: Blueprint, ...ops: Operation[]) => applyChangeSet(bp, { baseVersion: bp.version, source: "ui", ops }).blueprint;
const withSite = () => apply(demoBlueprint, { op: "setSite", site: { ...defaultSite(demoBlueprint), enabled: true } });

/** Starts a draft, then makes `ops` in it the way the Website screens do. */
function drafted(bp: Blueprint, ...ops: Operation[]): Blueprint {
  let b = bp.site?.draft ? bp : apply(bp, { op: "setSiteDraft", draft: startDraft(bp, new Date("2026-12-15T00:00:00Z")) });
  if (!ops.length) return b;
  const virtual = applyChangeSet(draftBlueprint(b), { baseVersion: b.version, source: "ui", ops }).blueprint;
  b = apply(b, { op: "setSiteDraft", draft: draftFromVirtual(b, virtual, b.site!.draft!) });
  return Blueprint.parse(b);
}

describe("website drafts", () => {
  it("a change in the draft leaves the live site as it is", () => {
    const bp = withSite();
    const b = drafted(bp, { op: "setSite", site: { ...bp.site!, title: "New title" } });
    expect(b.site!.title).toBe(bp.site!.title);
    expect(b.site!.draft!.site.title).toBe("New title");
    expect(withoutDraft(b).site).not.toHaveProperty("draft");
    expect(draftBlueprint(b).site!.title).toBe("New title");
  });

  it("changing the live site keeps the draft", () => {
    const b = drafted(withSite());
    const after = apply(b, { op: "setSite", site: { ...withoutDraft(b).site!, enabled: false } });
    expect(after.site!.draft).toEqual(b.site!.draft);
  });

  it("lists changed pages, and a page needs a look before publishing", () => {
    const bp = withSite();
    const b = drafted(bp, { op: "setSite", site: { ...bp.site!, sections: bp.site!.sections.slice(0, 2) } });
    expect(draftPages(b)).toEqual([{ key: "home", name: "Home", status: "changed", checked: false }]);
    expect(readyToPublish(b)).toBe(false);
    const checked = apply(b, { op: "setSiteDraft", draft: checkPage(b, "home") });
    expect(draftPages(checked)[0].checked).toBe(true);
    expect(readyToPublish(checked)).toBe(true);
    // Changed again after the look: it needs another one.
    const again = drafted(checked, { op: "setSite", site: { ...draftBlueprint(checked).site!, sections: bp.site!.sections.slice(0, 1) } });
    expect(draftPages(again)[0].checked).toBe(false);
  });

  it("a style change touches every page and is listed", () => {
    const bp = withSite();
    const b = drafted(bp, { op: "setSite", site: { ...bp.site!, style: { colors: { brand: "#123456" } } } });
    expect(draftPages(b)[0].status).toBe("changed");
    expect(draftOtherChanges(b)).toEqual(["The site’s style (colours, fonts, corners)"]);
  });

  it("a draft with no changes has nothing to publish", () => {
    expect(readyToPublish(drafted(withSite()))).toBe(false);
  });

  it("publishing makes the draft live in one change, keeps the settings, and one undo puts it back", () => {
    const bp = withSite();
    const b0 = drafted(bp, { op: "setSite", site: { ...bp.site!, title: "Drafted" } });
    // Hidden from Settings while the draft was open: publishing doesn't show it again.
    const b = apply(b0, { op: "setSite", site: { ...withoutDraft(b0).site!, enabled: false } });
    const r = applyChangeSet(b, { baseVersion: b.version, source: "ui", ops: publishOps(b) });
    expect(r.blueprint.site!.title).toBe("Drafted");
    expect(r.blueprint.site!.enabled).toBe(false);
    expect(r.blueprint.site!.draft).toBeUndefined();
    const undone = undoChangeSet(r.blueprint, r.inverse).blueprint;
    expect(undone.site!.title).toBe(bp.site!.title);
    expect(undone.site!.draft!.site.title).toBe("Drafted");
  });

  it("dropping the draft leaves the live site", () => {
    const bp = withSite();
    const b = drafted(bp, { op: "setSite", site: { ...bp.site!, title: "Drafted" } });
    const dropped = apply(b, { op: "setSiteDraft", draft: null });
    expect(dropped.site).toEqual(bp.site);
  });

  it("an older version comes back as one change, keeping today's settings and the draft", () => {
    const v1 = withSite();
    const v2 = apply(v1, { op: "setSite", site: { ...v1.site!, title: "Newer", enabled: false } });
    const drafting = drafted(v2);
    const ops = restoreSiteOps(drafting, v1);
    const back = apply(drafting, ...ops);
    expect(back.site!.title).toBe(v1.site!.title);
    expect(back.site!.enabled).toBe(false);
    expect(back.site!.draft).toEqual(drafting.site!.draft);
    expect(restoreSiteOps(back, v1)).toEqual([]);
  });

  it("only live changes count as versions of the site", () => {
    expect(touchesSite([{ op: "setSiteDraft", draft: null }])).toBe(false);
    expect(touchesSite([{ op: "putComponent" }, { op: "setSite" }, { op: "setSiteDraft" }])).toBe(true);
  });

  it("tells when the live site changed while drafting, not when only settings or the draft did", () => {
    const v1 = withSite();
    const hidden = apply(drafted(v1), { op: "setSite", site: { ...v1.site!, enabled: false } });
    expect(liveSiteChanged(v1, hidden)).toBe(false);
    const edited = apply(hidden, { op: "setSite", site: { ...withoutDraft(hidden).site!, title: "Changed live" } });
    expect(liveSiteChanged(v1, edited)).toBe(true);
  });
});
