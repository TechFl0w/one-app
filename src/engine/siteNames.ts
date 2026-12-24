import type { Site, SitePage } from "@/schema/blueprint";

/** Separators people put between a page's name and the business name in a title ("Fees | Denman Chiropractic"). */
const SEPARATORS = [" | ", " – ", " — ", " - ", " · ", " :: "];

/**
 * A page's short name for the app (menus, lists, tabs): its title up to the first separator.
 * The full title stays for the browser tab, search engines and link previews.
 */
export function shortPageName(title: string, fallback = "Page"): string {
  const t = title.trim();
  let cut = t.length;
  for (const s of SEPARATORS) {
    const i = t.indexOf(s);
    if (i > 0 && i < cut) cut = i;
  }
  const short = t.slice(0, cut).trim();
  return short || t || fallback;
}

/** A page made for one campaign or ad: hidden from search, or set to end on a date. */
export const isCampaignPage = (p: SitePage): boolean => !!p.noindex || !!p.endsOn;

/** The website's pages as the app lists them (by their name in the menu, else a short title): the home page first, then pages, then campaign pages. */
export function sitePageList(site: Site): { id: string; name: string; title: string; slug: string; campaign: boolean }[] {
  const pages = (site.pages ?? []).map((p) => ({ id: p.id, name: p.menu || shortPageName(p.title, p.slug), title: p.title, slug: p.slug, campaign: isCampaignPage(p) }));
  return [
    { id: "", name: "Home", title: site.title ?? "Home", slug: "", campaign: false },
    ...pages.filter((p) => !p.campaign),
    ...pages.filter((p) => p.campaign),
  ];
}
