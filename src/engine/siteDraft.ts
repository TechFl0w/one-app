import type { Blueprint, Component, Site, SiteContent, SiteDraft, SiteSection } from "@/schema/blueprint";
import type { Operation } from "@/schema/changeSet";
import { partsFor } from "./siteLibrary";
import { shortPageName } from "./siteNames";

/**
 * Website drafts (Website › draft). The owner changes the website without visitors seeing it,
 * looks over every page that changed next to the live one, then publishes it all in one change
 * set, so one undo puts the old site back. The draft lives in `site.draft`; the editors work on
 * a "virtual" blueprint (the draft laid over the live one) and their changes are folded back.
 */

/** What visitors see: the site without its draft. */
export function liveContent(site: Site): SiteContent {
  const { draft: _draft, ...live } = site;
  return live;
}

/** The blueprint without the website draft (for visitors' pages and the browser). */
export function withoutDraft(bp: Blueprint): Blueprint {
  return bp.site?.draft ? { ...bp, site: liveContent(bp.site) } : bp;
}

/** A new draft: a copy of the live site. */
export function startDraft(bp: Blueprint, now = new Date()): SiteDraft {
  if (!bp.site) throw new Error("Make the website first");
  return { site: structuredClone(liveContent(bp.site)), from: bp.version, rev: 1, started: now.toISOString() };
}

/** The blueprint as the draft would make it: what the editors show and change while drafting. */
export function draftBlueprint(bp: Blueprint): Blueprint {
  const d = bp.site?.draft;
  if (!d) return bp;
  const mine = new Map((d.components ?? []).map((c) => [c.id, c]));
  const components = (bp.components ?? []).map((c) => mine.get(c.id) ?? c);
  for (const c of d.components ?? []) if (!components.some((x) => x.id === c.id)) components.push(c);
  return { ...bp, site: structuredClone(d.site), components, ...(d.theme ? { theme: d.theme } : {}) };
}

/** JSON with object keys sorted, so the same thing written in another key order compares equal. */
function stable(x: unknown): string {
  return JSON.stringify(x ?? null, (_k, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v,
  );
}
const same = (a: unknown, b: unknown) => stable(a) === stable(b);

/** Folds an edited virtual blueprint back into the draft (only what differs from live is kept). */
export function draftFromVirtual(live: Blueprint, virtual: Blueprint, prev: SiteDraft): SiteDraft {
  if (!virtual.site) throw new Error("A draft can't remove the website");
  const liveById = new Map((live.components ?? []).map((c) => [c.id, c]));
  const components = (virtual.components ?? []).filter((c) => !same(liveById.get(c.id), c));
  const theme = !same(virtual.theme, live.theme) ? virtual.theme : undefined;
  return {
    site: liveContent(virtual.site as Site),
    ...(components.length ? { components } : {}),
    ...(theme ? { theme } : {}),
    from: prev.from,
    rev: prev.rev + 1,
    ...(prev.checked ? { checked: prev.checked } : {}),
    started: prev.started,
  };
}

/** Ops the website editors may send while drafting: the site and its pages, nothing else in the app. */
export const DRAFT_OPS = new Set<Operation["op"]>(["setSite", "putSitePage", "removeSitePage"]);

/** Fields that are settings, not content: changed live from Settings and kept on publish. */
const SETTINGS = ["enabled", "tracking", "favicon"] as const;

/** One change set that makes the draft live (and drops it). Empty when there's no draft. */
export function publishOps(bp: Blueprint): Operation[] {
  const d = bp.site?.draft;
  if (!bp.site || !d) return [];
  const next: Record<string, unknown> = { ...d.site };
  for (const k of SETTINGS) {
    if (bp.site[k] === undefined) delete next[k];
    else next[k] = bp.site[k];
  }
  // The "check these words" mark ends once the owner publishes what they checked.
  delete next.aiWords;
  const site = next as SiteContent;
  return [
    ...(d.components ?? []).map((component): Operation => ({ op: "putComponent", component })),
    ...(d.theme ? [{ op: "setTheme", theme: d.theme } as Operation] : []),
    { op: "setSite", site },
    { op: "setSiteDraft", draft: null },
  ];
}

/** A page of the site by key: "home" or a landing page's id. */
export type PageKey = string;

export interface DraftPage {
  key: PageKey;
  name: string;
  /** new: only in the draft; removed: only live; changed: looks different; same: no change. */
  status: "new" | "changed" | "removed" | "same";
  /** For a changed or new page: whether the owner looked it over since it last changed. */
  checked: boolean;
}

type Place = { title?: string; description?: string; sections: SiteSection[]; chrome?: string; slug?: string; noindex?: boolean; endsOn?: string; image?: unknown };

function placeOf(site: SiteContent, key: PageKey): Place | null {
  if (key === "home") return { title: site.title, description: site.description, sections: site.sections, chrome: site.chrome, image: site.image };
  return site.pages?.find((p) => p.id === key) ?? null;
}

/** The custom components a page shows, with the library parts they use. */
function componentsOn(bp: Blueprint, sections: SiteSection[]): Component[] {
  const byId = new Map((bp.components ?? []).map((c) => [c.id, c]));
  const out = new Map<string, Component>();
  for (const s of sections) {
    if (s.type !== "custom") continue;
    const c = byId.get(s.component);
    if (!c) continue;
    out.set(c.id, c);
    for (const p of partsFor(bp, c)) out.set(p.id, p);
  }
  return [...out.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/** A small fingerprint (32-bit FNV-1a) of everything that makes a page look the way it does. */
export function pageFingerprint(bp: Blueprint, key: PageKey): number {
  const site = bp.site;
  const place = site ? placeOf(site, key) : null;
  if (!site || !place) return 0;
  const look = [place, componentsOn(bp, place.sections).map((c) => [c.id, c.source, c.library ?? null]), site.style ?? null, bp.theme ?? null];
  // The template changes how every page looks (left out when unset, so older fingerprints still match).
  const text = stable(site.template ? [...look, site.template] : look);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** Every page in the draft and the live site, home first, then pages, then pages the draft removes. */
export function draftPages(bp: Blueprint): DraftPage[] {
  const d = bp.site?.draft;
  if (!bp.site || !d) return [];
  const virtual = draftBlueprint(bp);
  const live = liveContent(bp.site);
  const keys = ["home", ...(d.site.pages ?? []).map((p) => p.id)];
  const out: DraftPage[] = keys.map((key) => {
    const was = placeOf(live, key);
    const now = placeOf(d.site, key)!;
    const name = key === "home" ? "Home" : shortPageName(now.title ?? "", "Page");
    const status = !was ? "new" : pageFingerprint(bp, key) === pageFingerprint(virtual, key) ? "same" : "changed";
    return { key, name, status, checked: status === "same" || d.checked?.[key] === pageFingerprint(virtual, key) };
  });
  for (const p of live.pages ?? []) {
    if (!keys.includes(p.id)) out.push({ key: p.id, name: shortPageName(p.title, "Page"), status: "removed", checked: true });
  }
  return out;
}

/** True when there's something to publish and every changed or new page has been looked over. */
export function readyToPublish(bp: Blueprint): boolean {
  const pages = draftPages(bp);
  return pages.some((p) => p.status !== "same") || draftOtherChanges(bp).length > 0 ? pages.every((p) => p.checked) : false;
}

/** Changes that aren't one page: the style, the look, the contact form. */
export function draftOtherChanges(bp: Blueprint): string[] {
  const d = bp.site?.draft;
  if (!bp.site || !d) return [];
  const out: string[] = [];
  if (!same(d.site.style, bp.site.style)) out.push("The site’s style (colours, fonts, corners)");
  if (d.theme && !same(d.theme, bp.theme)) out.push("The booking page and website look");
  if ((d.site.template ?? "fresh") !== (bp.site.template ?? "fresh")) out.push("The website template (how every page is laid out)");
  if (!same(d.site.contact, bp.site.contact)) out.push("Where the contact form’s messages go");
  return out;
}

/** Marks a page as looked over, as it is in the draft now. */
export function checkPage(bp: Blueprint, key: PageKey): SiteDraft {
  const d = bp.site?.draft;
  if (!d) throw new Error("There's no draft");
  if (key !== "home" && !d.site.pages?.some((p) => p.id === key)) throw new Error("That page isn't in the draft");
  return { ...d, rev: d.rev + 1, checked: { ...d.checked, [key]: pageFingerprint(draftBlueprint(bp), key) } };
}

/** A saved change that changed the live website (draft-only changes aren't versions of the site). */
export function touchesSite(ops: unknown[]): boolean {
  return ops.some((o) => {
    const op = (o as { op?: string })?.op;
    return op === "setSite" || op === "putSitePage" || op === "removeSitePage";
  });
}

/** Ops that put the live website back the way it was in `old`: its pages and the website components they show. Settings (published or hidden, tracking, icon) stay as they are now. */
export function restoreSiteOps(current: Blueprint, old: Blueprint): Operation[] {
  if (!old.site) throw new Error("The website didn't exist then");
  const was = liveContent(old.site);
  const next: Record<string, unknown> = { ...was };
  for (const k of SETTINGS) {
    const now = current.site?.[k];
    if (now === undefined) delete next[k];
    else next[k] = now;
  }
  const currentById = new Map((current.components ?? []).map((c) => [c.id, c]));
  const used = new Map<string, Component>();
  for (const place of [was.sections, ...(was.pages ?? []).map((p) => p.sections)]) for (const c of componentsOn(old, place)) used.set(c.id, c);
  const ops: Operation[] = [...used.values()].filter((c) => !same(currentById.get(c.id), c)).map((component) => ({ op: "putComponent", component }));
  if (!current.site || !same(liveContent(current.site), next)) ops.push({ op: "setSite", site: next as SiteContent });
  return ops;
}

/** True when the live site's pages changed between two setups (settings and drafts aside): someone changed the live site while a draft was open. */
export function liveSiteChanged(then: Blueprint, now: Blueprint): boolean {
  const content = (b: Blueprint) => {
    if (!b.site) return null;
    const c: Record<string, unknown> = { ...liveContent(b.site) };
    for (const k of SETTINGS) delete c[k];
    return c;
  };
  return !same(content(then), content(now));
}
