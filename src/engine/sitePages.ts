import type { Blueprint, Site, SitePage, SiteSection } from "@/schema/blueprint";
import { allSiteSections, contactTarget, landingId, landingSlug } from "./site";
import { shortPageName } from "./siteNames";
import { stockSetFor } from "./siteStock";
import { takesBookings } from "./bookingLinks";

/**
 * Website pages beyond the home page and landing pages: a page with more about one service, one
 * piece of work, or all the work. Cards and recent work link to them ("Read more"), and a page can
 * sit in the top menu. Links are by page id, so renaming a page or changing its address never
 * breaks them; a link to a page that's gone just isn't shown.
 */

/** Where a link to a page starts: a card or piece of work (item, from 0), a live service (its id), or a whole recent-work section. */
export interface PageLinkRef {
  section: string;
  item?: number;
  service?: string;
}

type Img = { path: string; name: string };
/** What a new page is made from. */
export type PageSource =
  | { kind: "card"; title: string; text: string }
  | { kind: "service"; title: string; text: string }
  | { kind: "work"; title: string; text: string; image?: Img }
  | { kind: "allWork"; title: string; intro?: string; items: Extract<SiteSection, { type: "work" }>["items"] };

const sectionOf = (sections: SiteSection[], id: string) => sections.find((s) => s.id === id);

/** The thing a link starts from, as a new page would be made from it (null when it isn't there or can't link). */
export function pageSource(sections: SiteSection[], ref: PageLinkRef, services: { id: string; name: string; description?: string }[] = []): PageSource | null {
  const s = sectionOf(sections, ref.section);
  if (!s) return null;
  if (s.type === "services") {
    const x = ref.service ? services.find((v) => v.id === ref.service) : undefined;
    return x ? { kind: "service", title: x.name, text: x.description ?? "" } : null;
  }
  if (s.type === "features" && ref.item != null && !s.questions && !s.numbered) {
    const x = s.items[ref.item];
    return x ? { kind: "card", title: x.title, text: x.text } : null;
  }
  if (s.type === "work") {
    if (ref.item == null) return { kind: "allWork", title: s.title?.trim() || "Our work", ...(s.intro?.trim() ? { intro: s.intro } : {}), items: s.items };
    const x = s.items[ref.item];
    return x ? { kind: "work", title: x.title, text: x.text, ...(x.image ? { image: x.image } : {}) } : null;
  }
  return null;
}

/** The page a ref links to now, if any. */
export function pageLinkOf(sections: SiteSection[], ref: PageLinkRef): string | undefined {
  const s = sectionOf(sections, ref.section);
  if (s?.type === "services") return ref.service ? s.pages?.[ref.service] : undefined;
  if (s?.type === "features" && ref.item != null) return s.items[ref.item]?.page;
  if (s?.type === "work") return ref.item == null ? s.page : s.items[ref.item]?.page;
  return undefined;
}

/** The sections with one card, piece of work, service or work section linked to a page (null: no page). */
export function withPageLink(sections: SiteSection[], ref: PageLinkRef, pageId: string | null): SiteSection[] {
  let found = false;
  const out = sections.map((s): SiteSection => {
    if (s.id !== ref.section) return s;
    if (s.type === "services" && ref.service) {
      found = true;
      const pages = { ...(s.pages ?? {}) };
      if (pageId) pages[ref.service] = pageId;
      else delete pages[ref.service];
      const { pages: _old, ...rest } = s;
      return Object.keys(pages).length ? { ...rest, pages } : rest;
    }
    if ((s.type === "features" || s.type === "work") && ref.item != null) {
      if (!s.items[ref.item]) return s;
      found = true;
      const items = s.items.map((x, i) => {
        if (i !== ref.item) return x;
        const { page: _old, ...rest } = x;
        return pageId ? { ...rest, page: pageId } : rest;
      });
      return { ...s, items } as SiteSection;
    }
    if (s.type === "work" && ref.item == null) {
      found = true;
      const { page: _old, ...rest } = s;
      return pageId ? { ...rest, page: pageId } : rest;
    }
    return s;
  });
  if (!found) throw new Error("That card, piece of work or service isn't on this page any more.");
  return out;
}

/** Takes a page's links out of these sections (when the page is deleted). */
export function withoutLinksTo(sections: SiteSection[], pageId: string): SiteSection[] {
  return sections.map((s0): SiteSection => {
    // The "See all" link of a section that has a page with all of it.
    let s = s0;
    if ((s.type === "services" || s.type === "features" || s.type === "gallery" || s.type === "reviews" || s.type === "about") && s.page === pageId) {
      const { page: _p, ...rest } = s;
      void _p;
      s = rest as SiteSection;
    }
    if (s.type === "team" && s.pages && Object.values(s.pages).includes(pageId)) {
      const pages = Object.fromEntries(Object.entries(s.pages).filter(([, v]) => v !== pageId));
      const { pages: _old, ...rest } = s;
      void _old;
      return Object.keys(pages).length ? { ...rest, pages } : rest;
    }
    if (s.type === "services" && s.pages && Object.values(s.pages).includes(pageId)) {
      const pages = Object.fromEntries(Object.entries(s.pages).filter(([, v]) => v !== pageId));
      const { pages: _old, ...rest } = s;
      return Object.keys(pages).length ? { ...rest, pages } : rest;
    }
    if (s.type === "features" && s.items.some((x) => x.page === pageId)) return { ...s, items: s.items.map(({ page, ...x }) => (page && page !== pageId ? { ...x, page } : x)) };
    if (s.type === "work" && (s.page === pageId || s.items.some((x) => x.page === pageId))) {
      const { page, ...rest } = s;
      return { ...rest, ...(page && page !== pageId ? { page } : {}), items: s.items.map(({ page: p, ...x }) => (p && p !== pageId ? { ...x, page: p } : x)) };
    }
    return s;
  });
}

/** A section id nobody on the site uses yet. */
function freshIds(site: Site | undefined, extra: SiteSection[] = []) {
  const taken = new Set([...allSiteSections(site), ...extra].map((s) => s.id));
  return (n: string, kind: string) => {
    const base = `sec_${n}`.slice(0, 44 - kind.length - 1).replace(/_+$/, "");
    let id = `${base}_${kind}`;
    for (let k = 2; taken.has(id); k++) id = `${base}_${kind}${k}`.slice(0, 44);
    taken.add(id);
    return id;
  };
}

/**
 * A new page made from a card, a service, a piece of work or the whole recent work: its own
 * words and photo (nothing made up), then a closing button. `bp` is the site being changed (the
 * draft's when one is open), for free addresses and section ids.
 */
export function pageFor(bp: Blueprint, src: PageSource, o: { title?: string; menu?: boolean | string; text?: string; subtitle?: string } = {}): SitePage {
  const title = (o.title?.trim() || src.title.trim() || "Page").slice(0, 80);
  const slug = landingSlug(title, bp);
  const id = landingId(slug, bp);
  const sid = freshIds(bp.site);
  const n = id.slice(3, 22);
  const booking = takesBookings(bp);
  const contact = !!(bp.site?.contact ?? contactTarget(bp));
  const quote = !!stockSetFor(bp).quote;
  const action = booking ? ("book" as const) : contact ? ("contact" as const) : bp.business.phone ? ("call" as const) : undefined;
  const closing: SiteSection[] = [
    { id: sid(n, "cta"), type: "cta", title: quote ? "Get a free quote" : "Ready when you are", ...(action ? { cta: action } : {}) },
    ...(action === "contact" ? [{ id: sid(n, "contact"), type: "contact" as const, title: "Get in touch" }] : []),
  ];
  const text = (o.text ?? ("text" in src ? src.text : "")).trim();
  let sections: SiteSection[];
  if (src.kind === "allWork") {
    sections = [
      { id: sid(n, "work"), type: "work", title: title.slice(0, 120), ...((o.subtitle ?? src.intro)?.trim() ? { intro: (o.subtitle ?? src.intro)!.trim().slice(0, 500) } : {}), items: structuredClone(src.items) },
      ...closing,
    ];
  } else {
    sections = [
      { id: sid(n, "hero"), type: "hero", title: title.slice(0, 120), ...(o.subtitle?.trim() ? { subtitle: o.subtitle.trim().slice(0, 300) } : {}), ...(src.kind === "work" && src.image ? { image: src.image } : {}), ...(action ? { cta: action } : {}) },
      ...(text ? [{ id: sid(n, "about"), type: "about" as const, title: src.kind === "work" ? "The project" : `About ${title}`.slice(0, 120), text: text.slice(0, 3000) }] : []),
      ...closing,
    ];
  }
  const description = (src.kind === "allWork" ? src.intro : text)?.replace(/\s+/g, " ").trim().slice(0, 200);
  const label = typeof o.menu === "string" ? o.menu.trim() : o.menu ? (src.kind === "allWork" ? "Our work" : shortPageName(title)) : "";
  return { id, slug, title, ...(description ? { description } : {}), sections, ...(label ? { menu: label.slice(0, 30) } : {}) };
}

/** A blank page of the website: its title on top and a closing button, ready to fill in. */
export function blankPage(bp: Blueprint, title: string, menu: boolean): SitePage {
  const p = pageFor(bp, { kind: "card", title, text: "" }, { menu });
  delete p.description;
  return p;
}

/** The pages in the top menu, in the order they're listed. */
export function menuPages(site: Pick<Site, "pages"> | undefined): { id: string; slug: string; label: string }[] {
  return (site?.pages ?? []).flatMap((p) => (p.menu ? [{ id: p.id, slug: p.slug, label: p.menu }] : []));
}

/** Where on the site a section is: the home page (null) or a page. */
export function pageOfSection(site: Pick<Site, "sections" | "pages">, sectionId: string): { page: SitePage | null; sections: SiteSection[] } | null {
  if (site.sections.some((s) => s.id === sectionId)) return { page: null, sections: site.sections };
  const p = (site.pages ?? []).find((x) => x.sections.some((s) => s.id === sectionId));
  return p ? { page: p, sections: p.sections } : null;
}

/** Where a custom section's links to the website's own pages go on the page being shown: the home page's
 * address (null on the home page itself), and each page's address by its slug (null for the page shown). */
export type SitePageLinks = { home: string | null; pages: Record<string, string | null> };

/** A custom section's link to one of the site's own pages ("/", "/gallery", "/about#team") as an address
 * here, or null when the frame's own handling is right (the page it's on, or not one of the site's pages). */
export function sitePageHref(href: string, links: SitePageLinks): string | null {
  const m = /^\/([a-z0-9][a-z0-9-]*)?\/?(#[^\s]*)?$/i.exec(href);
  if (!m) return null;
  const hash = m[2] ?? "";
  if (!m[1]) return links.home ? `${links.home}${hash}` : null;
  const to = links.pages[m[1].toLowerCase()];
  return to ? `${to}${hash}` : null;
}
