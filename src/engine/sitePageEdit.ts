import { z } from "zod";
import { SitePageId, type Blueprint, type Site, type SitePage, type SiteSection } from "@/schema/blueprint";
import type { Operation } from "@/schema/changeSet";
import { draftBlueprint, draftFromVirtual, liveContent } from "./siteDraft";
import { pageFor, pageOfSection, pageSource, withPageLink, type PageLinkRef, type PageSource } from "./sitePages";

/**
 * The assistant's way to add website pages (more about a service, a card, a piece of work or all
 * the work) and to link cards, services and recent work to them. Like the owner's own edits, the
 * change goes in the website draft when one is open, else straight to the live site.
 */

const From = z.strictObject({
  section: z.string().regex(/^sec_[a-z0-9_]{1,40}$/).describe("The section the card, piece of work or services list is in (its id from read_site or Website lists)"),
  item: z.int().min(1).max(12).optional().describe("The card or piece of work, by its number in Website lists. Leave out for a whole recent-work section (a page with all the work)."),
  service: z.string().min(1).max(80).optional().describe("For a services section: the service's name as visitors see it, or its record id"),
});

export const MakeSitePage = z.strictObject({
  title: z.string().min(1).max(80).describe("The page's title, e.g. the service's name"),
  from: From.optional().describe("What the page is about and links from: its words and photo fill the page and its card gets a Read more link. Leave out for a blank page."),
  menu: z.union([z.boolean(), z.string().min(1).max(30)]).optional().describe("Show the page in the website's top menu: true, or the short label to show"),
  subtitle: z.string().max(300).optional().describe("A line under the title"),
  text: z.string().max(3000).optional().describe("The page's main text. Only words the owner gave or that are already on the website; leave out to use the card's or piece's own words."),
});
export type MakeSitePage = z.infer<typeof MakeSitePage>;

export const LinkSitePage = From.extend({
  page: SitePageId.nullable().describe("The page to link to (its lp_ id), or null to remove the link"),
});
export type LinkSitePage = z.infer<typeof LinkSitePage>;

type Service = { id: string; name: string; description?: string };

/** The site the change is made on (the draft's when one is open), and how to save it. */
function working(bp: Blueprint) {
  if (!bp.site) throw new Error("There's no website yet.");
  const d = bp.site.draft;
  const virtual = draftBlueprint(bp);
  const site = liveContent(virtual.site as Site) as Site;
  const save = (next: Site): Operation =>
    d ? { op: "setSiteDraft", draft: draftFromVirtual(bp, { ...virtual, site: next }, d) } : { op: "setSite", site: next };
  return { virtual, site, save, inDraft: !!d };
}

function refOf(site: Site, f: z.infer<typeof From>, services: Service[]) {
  const loc = pageOfSection(site, f.section);
  if (!loc) throw new Error(`There's no section ${f.section} on the website. Use one from read_site.`);
  const s = loc.sections.find((x) => x.id === f.section)!;
  const ref: PageLinkRef = { section: f.section };
  if (s.type === "services") {
    if (!f.service) throw new Error("Say which service (its name).");
    const want = f.service.trim().toLowerCase();
    const svc = services.find((x) => x.id === f.service || x.name.trim().toLowerCase() === want);
    if (!svc) throw new Error(`There's no bookable service called "${f.service}". The services are: ${services.map((x) => x.name).join(", ") || "none"}.`);
    ref.service = svc.id;
  } else if (s.type === "features") {
    if (s.questions || s.numbered) throw new Error("Questions and numbered steps can't link to a page. Use a section of cards.");
    if (f.item == null) throw new Error("Say which card (its number).");
    if (!s.items[f.item - 1]) throw new Error(`There's no card ${f.item} (the section has ${s.items.length}).`);
    ref.item = f.item - 1;
  } else if (s.type === "work") {
    if (f.item != null) {
      if (!s.items[f.item - 1]) throw new Error(`There's no piece of work ${f.item} (the section has ${s.items.length}).`);
      ref.item = f.item - 1;
    }
  } else throw new Error(`Only cards, services and recent work link to pages (${f.section} is ${s.type}).`);
  return { ref, loc };
}

function putSections(site: Site, page: SitePage | null, sections: SiteSection[]): Site {
  if (!page) return { ...site, sections };
  return { ...site, pages: (site.pages ?? []).map((p) => (p.id === page.id ? { ...p, sections } : p)) };
}

/** A new page, linked from what it's about. `services`: the live bookable services, for a service's page. */
export function makeSitePageOps(bp: Blueprint, i: MakeSitePage, services: Service[] = []): { ops: Operation[]; inDraft: boolean; page: SitePage } {
  const w = working(bp);
  let site = w.site;
  let src: PageSource = { kind: "card", title: i.title, text: "" };
  let link: { ref: PageLinkRef; loc: NonNullable<ReturnType<typeof pageOfSection>> } | undefined;
  if (i.from) {
    link = refOf(site, i.from, services);
    const s = pageSource(link.loc.sections, link.ref, services);
    if (!s) throw new Error("That can't have its own page.");
    src = s;
  }
  if ((site.pages ?? []).length >= 50) throw new Error("The website already has 50 pages. Remove one first.");
  const page = pageFor({ ...w.virtual, site }, src, { title: i.title, menu: i.menu, text: i.text, subtitle: i.subtitle });
  if (!i.from) delete page.description;
  if (link) site = putSections(site, link.loc.page, withPageLink(link.loc.sections, link.ref, page.id));
  site = { ...site, pages: [...(site.pages ?? []), page] };
  return { ops: [w.save(site)], inDraft: w.inDraft, page };
}

/** Links a card, a piece of work, a service or a whole recent-work section to a page (or takes the link away). */
export function linkSitePageOps(bp: Blueprint, i: LinkSitePage, services: Service[] = []): { ops: Operation[]; inDraft: boolean } {
  const w = working(bp);
  if (i.page && !(w.site.pages ?? []).some((p) => p.id === i.page)) throw new Error(`There's no page ${i.page}. The pages are: ${(w.site.pages ?? []).map((p) => `${p.id} (${p.title})`).join(", ") || "none"}.`);
  const { ref, loc } = refOf(w.site, i, services);
  if (i.page && loc.page?.id === i.page) throw new Error("A page can't link to itself.");
  const site = putSections(w.site, loc.page, withPageLink(loc.sections, ref, i.page));
  return { ops: [w.save(site)], inDraft: w.inDraft };
}
