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
  // A whole website or page sent as live plus one change (the style or icon forms, the editor,
  // an AI app that read the live site) takes only that change into a preview already open,
  // so what's waiting there isn't lost.
  const onDraft = mid.site?.draft ? siteOps.map((o) => rebaseOnDraft(o, liveContent(mid.site!), mid.site!.draft!.site)) : siteOps;
  const virtual = applyChangeSet(base, { baseVersion: base.version, source: cs.source, ops: onDraft }, { confirmed: true }).blueprint;
  const next = draftFromVirtual(mid, virtual, draft);
  // A change that leaves the website as it is opens no draft.
  if (!mid.site?.draft && !next.components && !next.theme && JSON.stringify(next.site) === JSON.stringify(liveContent(mid.site!)))
    return rest.length ? { changeSet: { ...cs, ops: rest }, drafted: false } : same;
  return { changeSet: { ...cs, ops: [...rest, { op: "setSiteDraft", draft: next }] }, drafted: true };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
type Section = Site["sections"][number];

/**
 * Sections as `sent`, merged onto the draft's: when `sent` was made from the live site (more of
 * its sections match the live ones than the draft's), only what it changed from the live site is
 * taken (a changed, added or removed section); the draft's own changes stay. When it was made
 * from the draft, it's taken as it is.
 */
export function mergeSections(live: Section[], draft: Section[], sent: Section[]): Section[] {
  const byId = (xs: Section[]) => new Map(xs.map((x) => [x.id, x]));
  const L = byId(live);
  const D = byId(draft);
  const differs = sent.filter((x) => D.has(x.id) && L.has(x.id) && !same(D.get(x.id), L.get(x.id)));
  const fromLive = differs.filter((x) => same(x, L.get(x.id))).length;
  const fromDraft = differs.filter((x) => same(x, D.get(x.id))).length;
  const draftOnly = draft.filter((x) => !L.has(x.id)).map((x) => x.id);
  const knowsDraft = sent.some((x) => draftOnly.includes(x.id)) || live.some((x) => !D.has(x.id) && !sent.some((y) => y.id === x.id));
  if (fromDraft > fromLive || (fromLive === 0 && knowsDraft)) return sent;
  const S = byId(sent);
  const out = draft.filter((x) => !(L.has(x.id) && !S.has(x.id))).map((x) => (L.has(x.id) && S.has(x.id) && !same(S.get(x.id), L.get(x.id)) ? S.get(x.id)! : x));
  // New sections go after the section they follow in what was sent.
  sent.forEach((x, i) => {
    if (L.has(x.id) || out.some((y) => y.id === x.id)) return;
    const before = sent.slice(0, i).reverse().find((y) => out.some((z) => z.id === y.id));
    const at = before ? out.findIndex((z) => z.id === before.id) + 1 : 0;
    out.splice(at, 0, x);
  });
  return out;
}

/** A website op sent as live-plus-a-change, rebased onto the open draft (see mergeSections). */
export function rebaseOnDraft(o: Operation, live: Omit<Site, "draft">, draft: Omit<Site, "draft">): Operation {
  if (o.op === "setSite" && o.site) {
    const sent = o.site as Record<string, unknown>;
    const l = live as Record<string, unknown>;
    const d = draft as Record<string, unknown>;
    const next: Record<string, unknown> = { ...d };
    for (const k of new Set([...Object.keys(sent), ...Object.keys(l), ...Object.keys(d)])) {
      if (k === "draft") continue;
      if (k === "sections") next.sections = mergeSections(live.sections, draft.sections, o.site.sections);
      else if (k === "pages") {
        const lp = live.pages ?? [];
        const dp = draft.pages ?? [];
        const sp = o.site.pages ?? [];
        const pages = mergeSections(lp as never, dp as never, sp as never) as unknown as NonNullable<Site["pages"]>;
        if (pages.length) next.pages = pages;
        else delete next.pages;
      } else if (!same(sent[k], l[k])) {
        if (sent[k] === undefined) delete next[k];
        else next[k] = sent[k];
      }
    }
    return { ...o, site: { ...(next as Site), ...(o.site.draft ? { draft: o.site.draft } : {}) } };
  }
  if (o.op === "putSitePage") {
    const lp = live.pages?.find((p) => p.id === o.page.id);
    const dp = draft.pages?.find((p) => p.id === o.page.id);
    if (!lp || !dp) return o;
    const page: Record<string, unknown> = { ...dp };
    for (const k of new Set([...Object.keys(o.page), ...Object.keys(lp)])) {
      if (k === "sections") page.sections = mergeSections(lp.sections, dp.sections, o.page.sections);
      else if (!same((o.page as Record<string, unknown>)[k], (lp as Record<string, unknown>)[k])) {
        const v = (o.page as Record<string, unknown>)[k];
        if (v === undefined) delete page[k];
        else page[k] = v;
      }
    }
    return { ...o, page: page as typeof o.page };
  }
  return o;
}
