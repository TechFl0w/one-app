import type { Blueprint, Site, SitePage, SiteSection } from "@/schema/blueprint";
import type { OldPage, OldPageKind } from "@/engine/siteImport";
import { allSiteSections, landingId, landingSlug } from "@/engine/site";
import { pageFor } from "@/engine/sitePages";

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

/**
 * The website with a page for each of `pages` (the owner's choice of their old site's pages), in
 * their menu's order. A page the site already has at that address (made by an earlier setup) is
 * replaced, keeping its id, so links to it keep working.
 */
export function withOldPages(bp: Blueprint, site: Site, pages: OldPage[]): Site {
  if (!pages.length) return site;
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
    const body = [src, ...companions(sections, src, old.kind, kinds)].map((s, i) => bare(s, fresh(`sec_p_${n}_${i ? s.type : "main"}`)));
    // The contact page's own form is the one on it; the closing contact form isn't needed twice.
    const tail = closing.filter((s) => !(s.type === "contact" && body.some((b) => b.type === "contact"))).map((s) => ({ ...s, id: fresh(`sec_p_${n}_${s.type}`) }));
    made.push({
      id,
      slug,
      title: (old.title || old.label).slice(0, 80),
      ...(old.description ? { description: old.description } : {}),
      sections: [{ ...hero, id: fresh(`sec_p_${n}_hero`) }, ...body, ...tail] as SiteSection[],
      menu: old.label.slice(0, 30),
    });
    // The home page shows a few and links to the page with all of it.
    if (LINKS.includes(old.kind)) sections = sections.map((s) => (s.id === src.id ? ({ ...s, page: id } as SiteSection) : s));
  }
  if (!made.length) return site;
  return { ...site, sections, pages: made };
}
