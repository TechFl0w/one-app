import type { Blueprint, Site } from "@/schema/blueprint";
import type { ChangeSet, Operation } from "@/schema/changeSet";
import { applyChangeSet } from "./changeSet";
import { draftBlueprint, draftFromVirtual, liveContent, startDraft } from "./siteDraft";

/**
 * Preview first (website builder plan, part 1). Once a website is published, no change reaches
 * visitors until the owner publishes it: every change to the website's words, pages, lists or
 * website components goes into the website draft (started when there's none), whoever makes it
 * (the editors, the assistant, an AI app through the business's MCP server). It runs in the one
 * place every change goes through (server/blueprints commitChangeSet), so nothing can go around it.
 *
 * Stays live: a hidden website (no visitor sees it), settings (published or hidden, tracking, the
 * tab icon), undo and system changes, and changes that manage the draft itself (publish, drop).
 */

/** Ops that change what the website shows. putComponent only for website components. */
const SITE_OPS = new Set<Operation["op"]>(["setSite", "putSitePage", "removeSitePage", "setSiteList"]);

/** Settings: changed live, whatever the draft holds (publishOps keeps the live ones too). */
const SETTINGS = ["enabled", "tracking", "favicon"] as const;

/** The custom components a website shows (live and in the draft), its library parts, and those the site ops in this change show. */
export function websiteComponentIds(bp: Blueprint, ops: readonly Operation[] = []): Set<string> {
  const ids = new Set<string>();
  const add = (site: Pick<Site, "sections" | "pages"> | null | undefined) => {
    if (!site) return;
    for (const place of [site.sections ?? [], ...(site.pages ?? []).map((p) => p.sections)]) for (const s of place) if (s.type === "custom") ids.add(s.component);
  };
  add(bp.site);
  add(bp.site?.draft?.site);
  for (const c of bp.components ?? []) if (c.library) ids.add(c.id);
  for (const c of bp.site?.draft?.components ?? []) ids.add(c.id);
  for (const o of ops) {
    if (o.op === "setSite") add(o.site);
    else if (o.op === "putSitePage") add({ sections: o.page.sections });
    else if (o.op === "putComponent" && o.component.library) ids.add(o.component.id);
  }
  return ids;
}

/** True when changes to this website wait for the owner to publish them. */
export const changesWaitForPublish = (bp: Pick<Blueprint, "site">): boolean => !!bp.site?.enabled;

export interface RoutedChange {
  changeSet: ChangeSet;
  /** Some of the change went into the website draft instead of the live site. */
  drafted: boolean;
}

/**
 * The change as it should be saved: website changes on a published site go into its draft, the
 * rest applies as sent. Throws like applyChangeSet when the website part isn't a valid change.
 */
export function routeSiteChanges(current: Blueprint, cs: ChangeSet): RoutedChange {
  const same = { changeSet: cs, drafted: false };
  if (cs.source === "undo" || cs.source === "system") return same;
  if (!changesWaitForPublish(current)) return same;
  // Publishing or dropping the draft, or work on it that's already shaped as a draft.
  if (cs.ops.some((o) => o.op === "setSiteDraft")) return same;
  // Removing the website is its own decision (and confirmed as one).
  if (cs.ops.some((o) => o.op === "setSite" && !o.site)) return same;

  const webComponents = websiteComponentIds(current, cs.ops);
  const isSite = (o: Operation) => SITE_OPS.has(o.op) || (o.op === "putComponent" && webComponents.has(o.component.id));
  const siteOps = cs.ops.filter(isSite);
  if (!siteOps.length) return same;
  const rest = cs.ops.filter((o) => !isSite(o));

  // A setting changed alongside (hiding the site, tracking, the icon) still changes live.
  const live = liveContent(current.site!);
  const lastSet = [...siteOps].reverse().find((o): o is Extract<Operation, { op: "setSite" }> => o.op === "setSite");
  if (lastSet?.site) {
    const next: Record<string, unknown> = { ...live };
    let changed = false;
    for (const k of SETTINGS) {
      if (JSON.stringify(lastSet.site[k] ?? null) === JSON.stringify(live[k] ?? null)) continue;
      changed = true;
      if (lastSet.site[k] === undefined) delete next[k];
      else next[k] = lastSet.site[k];
    }
    if (changed) rest.push({ op: "setSite", site: next as Site });
  }

  // The rest first (a new table a website list reads, say), then the website part on the draft.
  const mid = rest.length ? applyChangeSet(current, { ...cs, ops: rest }, { confirmed: true }).blueprint : current;
  const draft = mid.site?.draft ?? startDraft(mid);
  const base = draftBlueprint({ ...mid, site: { ...mid.site!, draft } });
  const virtual = applyChangeSet(base, { baseVersion: base.version, source: cs.source, ops: siteOps }, { confirmed: true }).blueprint;
  const next = draftFromVirtual(mid, virtual, draft);
  // A change that leaves the website as it is opens no draft.
  if (!mid.site?.draft && !next.components && !next.theme && JSON.stringify(next.site) === JSON.stringify(liveContent(mid.site!)))
    return rest.length ? { changeSet: { ...cs, ops: rest }, drafted: false } : same;
  return { changeSet: { ...cs, ops: [...rest, { op: "setSiteDraft", draft: next }] }, drafted: true };
}
