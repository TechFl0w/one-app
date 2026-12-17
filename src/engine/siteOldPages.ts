import type { Blueprint, Site, SitePage, SiteSection } from "@/schema/blueprint";
import type { OldPage, OldPageKind } from "@/engine/siteImport";
import { allSiteSections, landingId, landingSlug } from "@/engine/site";
import { pageFor, withoutLinksTo } from "@/engine/sitePages";

/**
 * The pages of the owner's current website, made again on the new one: Services, Our work,
 * Testimonials, About, Team, Questions and Contact each get a page of their own in the menu, with
 * the old page's name, address and search words. The home page keeps a short version of each (a few
 * services, photos or reviews, the first paragraph of the story) with a "See all" link to its page.
 * Nothing is made up: a page is only made from a part the home page already has.
 */

/** The home section a page of this kind is made from (null: the home page has none, so no page). */
function sourceOf(sections: SiteSection[], kind: OldPageKind): SiteSection | null {
  const shown = sections.filter((s) => !s.hidden);
  const find = (f: (s: SiteSection) => boolean) => shown.find(f) ?? null;
  switch (kind) {
    case "services":
      return find((s) => s.type === "services") ?? find((s) => s.id === "sec_offer");
    case "work":
      return find((s) => s.type === "gallery") ?? find((s) => s.type === "work");
    case "reviews":
      return find((s) => s.type === "reviews");
    case "about":
      return find((s) => s.type === "about");
    case "team":
      return find((s) => s.type === "team") ?? find((s) => s.id === "sec_people");
    case "faq":
      return find((s) => s.type === "features" && !!s.questions);
    case "contact":
      return find((s) => s.type === "contact") ?? find((s) => s.type === "hours");
  }
}

/** The parts of a page besides its source: the people on the About page, the hours beside the contact form. */
function companions(sections: SiteSection[], src: SiteSection, kind: OldPageKind, made: Set<OldPageKind>): SiteSection[] {
  const shown = sections.filter((s) => !s.hidden && s.id !== src.id);
  if (kind === "about" && !made.has("team")) return shown.filter((s) => s.id === "sec_people" || s.type === "team");
  if (kind === "contact") return shown.filter((s) => s.type === "hours" || s.type === "contact");
  return [];
}

/** Takes the "See all" link off a copy (a page doesn't link to itself). */
function bare(s: SiteSection, id: string): SiteSection {
  const copy = structuredClone(s) as SiteSection & { page?: string };
  delete copy.page;
  delete copy.hidden;
  return { ...copy, id } as SiteSection;
}

const LINKS: OldPageKind[] = ["services", "work", "reviews", "about", "faq"];

type Photo = { path: string; name: string };
/** A page to make: one of their old site's (or a standard one), with its top picture copied into the business's folder. */
export type PlannedPage = OldPage & { photo?: Photo };
/** A service as a row on the services page: its photo, its words and its points. */
export type ServiceRow = { title: string; text: string; image?: Photo; points?: string[] };

/** Photos of the business to open pages that have none of their own: the gallery's, then the cover. */
function spareImages(site: Site, sections: SiteSection[]): Photo[] {
  const hero = sections.find((s) => s.type === "hero");
  const used = new Set([hero?.type === "hero" ? hero.image?.path : undefined].filter(Boolean));
  const out: Photo[] = [];
  for (const s of sections) if (s.type === "gallery") for (const im of s.images) if (!used.has(im.path) && !out.some((x) => x.path === im.path)) out.push(im);
  if (!out.length && site.image) out.push(site.image);
  return out;
}

/** What opens a page: the old page's own heading, line and picture (else its menu name, search words and a photo of the business). */
function pageHero(shell: SiteSection, old: PlannedPage, photo: Photo | undefined): SiteSection {
  if (shell.type !== "hero") return shell;
  const line = old.line || old.description;
  const image = old.photo ?? photo;
  return { ...shell, title: (old.heading || old.label).slice(0, 120), ...(line ? { subtitle: line.slice(0, 300) } : {}), ...(image ? { image } : {}) };
}

/** The old page's introduction (a heading and a paragraph), before its list. */
function introSection(old: PlannedPage, id: string): SiteSection[] {
  return old.intro ? [{ id, type: "about", title: (old.introTitle || old.heading || old.label).slice(0, 120), text: old.intro.slice(0, 3000) }] : [];
}

/**
 * The website with a page for each of `pages` (the owner's choice of their old site's pages), in
 * their menu's order. A page the site already has at that address (made by an earlier setup) is
 * replaced, keeping its id, so links to it keep working.
 */
export function withOldPages(bp: Blueprint, site: Site, pages: PlannedPage[], o: { services?: ServiceRow[] } = {}): Site {
  if (!pages.length) return site;
  const spare = spareImages(site, site.sections);
  let nextSpare = 0;
  const before = bp.site?.draft?.site ?? bp.site;
  const existing = before?.pages ?? [];
  const made: SitePage[] = [];
  const kinds = new Set<OldPageKind>();
  let sections = site.sections;
  // Section ids nobody else uses: not the new home page's, not other pages' that stay.
  const taken = new Set([...sections.map((s) => s.id), ...allSiteSections(before ? { ...before, sections: [] } : undefined).map((s) => s.id)]);
  const fresh = (base: string) => {
    let id = base.slice(0, 44);
    for (let n = 2; taken.has(id); n++) id = `${base.slice(0, 40)}_${n}`;
    taken.add(id);
    return id;
  };
  for (const old of pages) {
    if (kinds.has(old.kind)) continue;
    const src = sourceOf(sections, old.kind);
    if (!src) continue;
    kinds.add(old.kind);
    const replaced = existing.find((p) => p.slug === old.slug);
    // Free addresses and ids against the pages that stay and the ones made so far.
    const others = { ...bp, site: { ...(before ?? site), pages: [...existing.filter((p) => p !== replaced), ...made] } } as Blueprint;
    const slug = replaced?.slug ?? landingSlug(old.slug, others);
    const id = replaced?.id ?? landingId(slug, others);
    const shell = pageFor(others, { kind: "card", title: old.label, text: "" }, { menu: old.label });
    const [hero, ...closing] = shell.sections;
    const n = old.kind;
    let body = [src, ...companions(sections, src, old.kind, kinds)].map((s, i) => bare(s, fresh(`sec_p_${n}_${i ? s.type : "main"}`)));
    if (n === "services") {
      // Each service as a row with its photo, words and points; booked services' prices and buttons after.
      const rows = src.type === "features" ? src.items : (o.services ?? []).filter((x) => x.image || x.points?.length).length ? o.services! : [];
      const rowSection: SiteSection | null = rows.length ? { id: src.type === "features" ? body[0].id : fresh("sec_p_services_rows"), type: "features", title: src.title ?? "Our services", items: rows.slice(0, 12).map((x) => ({ ...x })), layout: "rows" } : null;
      body = rowSection ? (src.type === "features" ? [rowSection, ...body.slice(1)] : [rowSection, ...body.map((s) => (s.type === "services" ? { ...s, title: "Book a service" } : s))]) : body;
    }
    // The contact page's own form is the one on it: no closing band or second form.
    const tail = n === "contact" ? [] : closing.filter((s) => !(s.type === "contact" && body.some((b) => b.type === "contact"))).map((s) => ({ ...s, id: fresh(`sec_p_${n}_${s.type}`) }));
    const photo = old.photo ? undefined : spare.length ? spare[nextSpare++ % spare.length] : undefined;
    made.push({
      id,
      slug,
      title: (old.title || old.label).slice(0, 80),
      ...(old.description ? { description: old.description } : {}),
      sections: [{ ...pageHero(hero, old, photo), id: fresh(`sec_p_${n}_hero`) }, ...introSection(old, fresh(`sec_p_${n}_intro`)), ...body, ...tail] as SiteSection[],
      menu: old.label.slice(0, 30),
    });
    // The home page shows a few and links to the page with all of it.
    if (LINKS.includes(old.kind)) sections = sections.map((s) => (s.id === src.id ? ({ ...s, page: id } as SiteSection) : s));
  }
  if (!made.length) return site;
  return { ...site, sections, pages: made };
}

/** How the website is laid out: everything on one page, or a home page with a page for each part. */
export type SiteLayout = "one" | "pages";

/** The pages of a full website when the owner's old site gave none to copy (only parts the home page has get one). */
export const STANDARD_PAGES: OldPage[] = [
  { kind: "services", label: "Services", slug: "services" },
  { kind: "work", label: "Our work", slug: "our-work" },
  { kind: "reviews", label: "Reviews", slug: "reviews" },
  { kind: "about", label: "About", slug: "about" },
  { kind: "faq", label: "Questions", slug: "questions" },
  { kind: "contact", label: "Contact", slug: "contact" },
];

/** The pages a layout makes: none for one page; the old site's own (as the owner ticked them), else the standard ones. */
export function plannedPages<T extends OldPage>(layout: SiteLayout, old: T[]): (T | OldPage)[] {
  return layout === "one" ? [] : old.length ? old : STANDARD_PAGES;
}

/** A page made from a home page part (by the setup or a layout change), not one the owner made. */
export const isPartPage = (p: SitePage) => p.sections.length > 0 && p.sections.every((s) => s.id.startsWith("sec_p_"));

/** The website as one page: the pages made from its parts go, and the home page shows all of each part again. */
export function asOnePage(site: Site): Site {
  const gone = (site.pages ?? []).filter(isPartPage);
  if (!gone.length) return site;
  const sections = gone.reduce((acc, p) => withoutLinksTo(acc, p.id), site.sections);
  const pages = (site.pages ?? []).filter((p) => !isPartPage(p)).map((p) => ({ ...p, sections: gone.reduce((acc, g) => withoutLinksTo(acc, g.id), p.sections) }));
  const { pages: _old, ...rest } = site;
  void _old;
  return { ...rest, sections, ...(pages.length ? { pages } : {}) };
}

/** The website in the other layout: one page, or a full website with a page for each part (`old`: the old site's pages, if any). */
export function withLayout(bp: Blueprint, site: Site, layout: SiteLayout, old: PlannedPage[] = [], o: { services?: ServiceRow[] } = {}): Site {
  const one = asOnePage(site);
  if (layout === "one") return one;
  const { draft: _d, ...plain } = one;
  void _d;
  const made = withOldPages({ ...bp, site: plain }, one, plannedPages("pages", old), o);
  // Pages the owner made themselves stay, after the ones made here.
  const own = (one.pages ?? []).filter((p) => !made.pages?.some((m) => m.id === p.id));
  return { ...made, ...(made.pages?.length || own.length ? { pages: [...(made.pages ?? []), ...own] } : {}) };
}

/** Which layout a website has now. */
export const layoutOf = (site: Pick<Site, "pages"> | undefined): SiteLayout => ((site?.pages ?? []).some(isPartPage) ? "pages" : "one");
