import { contactTarget, tagline } from "@/engine/site";
import { areaSection, ctaSection, faqSection, offerSection, pointsSection, reasonsSection, stockGallery, stockImage, stockSetFor, stepsSection } from "@/engine/siteStock";
import type { Blueprint, Site, SiteSection, Theme, WeeklyHours } from "@/schema/blueprint";
import { accentSet } from "@/theme/theme";
import { takesBookings } from "@/engine/bookingLinks";
import type { SiteFilled } from "@/engine/siteFill";

/** What the website is for: it picks the parts it starts with and what the main button does. */
export const SITE_KINDS = [
  { id: "bookings", label: "Bookings business", hint: "Clients book and pay for visits" },
  { id: "creator", label: "Content or creator", hint: "Your work, your story, a way to reach you" },
  { id: "shop", label: "Shop or studio", hint: "People visit, call or ask about what you sell" },
] as const;
export type SiteKind = (typeof SITE_KINDS)[number]["id"];

/** The parts a new website can start with, in the order they sit on the page. */
export const SITE_PARTS = [
  { id: "about", label: "About", hint: "Your story, in your words" },
  { id: "services", label: "Services", hint: "What you do, ready to change on the page" },
  { id: "reasons", label: "Common reasons people visit", hint: "What people come to you for" },
  { id: "highlights", label: "Why choose us", hint: "Three short points about your work" },
  { id: "team", label: "Team", hint: "Read from the app" },
  { id: "photos", label: "Photos", hint: "Yours, or stock photos until you add them" },
  { id: "work", label: "Recent work", hint: "Jobs with a photo and the story behind each" },
  { id: "steps", label: "How it works", hint: "Three simple steps to get started" },
  { id: "area", label: "Where we work", hint: "The area you cover, from your address" },
  { id: "hours", label: "Hours and directions", hint: "Opening hours and a map link" },
  { id: "faq", label: "Questions and answers", hint: "Common questions, answered in general words" },
  { id: "cta", label: "Closing button", hint: "A last nudge to book or get in touch" },
  { id: "contact", label: "Contact form", hint: "Messages come into the app" },
] as const;
export type SitePart = (typeof SITE_PARTS)[number]["id"];

/** Looks a new website can start with: colour, fonts and shape for the website and booking page. */
export const SITE_STYLES = [
  { id: "studio", label: "Studio", hint: "Dark, square, modern", accent: "#1F2328", headingFont: "Space Grotesk", radius: 4, squareButtons: true },
  { id: "classic", label: "Classic", hint: "Warm, with a serif heading", accent: "#A4512F", headingFont: "Playfair Display", radius: 8 },
  { id: "clean", label: "Clean", hint: "Light and rounded", accent: "#0E7490", font: "Plus Jakarta Sans", radius: 12 },
] as const satisfies readonly { id: string; label: string; hint: string; accent: string; font?: Theme["font"]; headingFont?: Theme["headingFont"]; radius: number; squareButtons?: boolean }[];
export type SiteStyleId = (typeof SITE_STYLES)[number]["id"];

/** The theme a picked style gives, keeping the app-only setting (where the menu sits). */
export function styleTheme(id: SiteStyleId, current: Theme | undefined): Theme {
  const s = SITE_STYLES.find((x) => x.id === id)!;
  return {
    colors: accentSet(s.accent),
    ...("font" in s ? { font: s.font } : {}),
    ...("headingFont" in s ? { headingFont: s.headingFont } : {}),
    radius: s.radius,
    ...("squareButtons" in s ? { squareButtons: s.squareButtons } : {}),
    ...(current?.menu ? { menu: current.menu } : {}),
  };
}

/** Which parts can work for this business: live parts need the app's data behind them. */
export function availableParts(bp: Blueprint): Record<SitePart, boolean> {
  const sc = !!bp.scheduling;
  const contact = !!contactTarget(bp);
  const set = stockSetFor(bp);
  return {
    about: true,
    services: sc || !!set.services?.length,
    reasons: !!reasonsSection(set, bp),
    highlights: true,
    team: sc,
    photos: true,
    work: true,
    steps: true,
    area: !!set.area,
    hours: sc || !!bp.business.address,
    // The owner can write their own questions, so it's always there to tick.
    faq: true,
    cta: sc || !!bp.business.bookingUrl || contact || !!bp.business.phone,
    contact,
  };
}

/**
 * Where the parts sit under a template's order: reasons after services, points and photos after
 * About, steps and the area before hours, questions and the closing button above the form.
 */
export function pageOrder(order: readonly SitePart[]): SitePart[] {
  const out: SitePart[] = [];
  const add = (...xs: SitePart[]) => out.push(...xs.filter((x) => !out.includes(x)));
  for (const p of order) {
    if (p === "hours" || p === "contact") add("steps", "area");
    if (p === "contact") add("faq", "cta");
    add(p);
    if (p === "services") add("reasons");
    if (p === "about") add("highlights", "photos", "work");
  }
  for (const p of SITE_PARTS) if (!out.includes(p.id)) out.push(p.id);
  return out;
}

/** What the page's main buttons do: book when it takes bookings, else the contact form, else a call. */
export function siteCta(bp: Blueprint, kind: SiteKind, hasContact: boolean): "book" | "contact" | "call" | undefined {
  // A booking site of the business's own (Jane App…) counts as taking bookings, whatever the kind.
  return (kind === "bookings" && bp.scheduling) || bp.business.bookingUrl ? "book" : hasContact ? "contact" : bp.business.phone ? "call" : undefined;
}

/**
 * The parts ticked to start with for a kind of website (only ones that can work). "Where we work"
 * isn't one: it has no cards of its own to start with, so it's there to tick, not on every site.
 */
export const DEFAULT_PARTS: Record<SiteKind, SitePart[]> = {
  bookings: ["about", "services", "reasons", "highlights", "team", "photos", "steps", "hours", "faq", "cta", "contact"],
  creator: ["about", "highlights", "photos", "steps", "faq", "cta", "contact"],
  shop: ["about", "services", "reasons", "highlights", "photos", "steps", "hours", "faq", "cta", "contact"],
};
export function defaultParts(bp: Blueprint, kind: SiteKind): SitePart[] {
  const ok = availableParts(bp);
  return DEFAULT_PARTS[kind].filter((p) => ok[p]);
}

/** The kind a business most likely wants: bookings when it takes bookings, a creator site for creative work, else a business site. */
export const likelyKind = (bp: Blueprint): SiteKind => (takesBookings(bp) ? "bookings" : stockSetFor(bp).id === "creative" ? "creator" : "shop");

type LivePart = "about" | "services" | "team" | "hours" | "contact";
export const PART_TITLES: Record<LivePart, (kind: SiteKind, bp: Pick<Blueprint, "business">) => string> = {
  about: (k) => (k === "creator" ? "About me" : "About us"),
  services: () => "Services & prices",
  team: () => "Meet the team",
  hours: (k) => (k === "bookings" ? "Opening hours" : "Find us"),
  contact: (k, bp) => (k === "creator" ? "Work with me" : (stockSetFor(bp).contactTitle ?? (k === "shop" ? "Ask us anything" : "Questions? Get in touch"))),
};

/** A question and answer, a service card or a point: a title and a sentence. */
export type SiteListItem = { title: string; text: string; image?: { path: string; name: string }; points?: string[] };
/** A piece of recent work: a title, the story visitors read when they click it, and a photo. */
export type SiteWorkItem = { title: string; text: string; image?: { path: string; name: string } };
/** The lists the owner edits before building: questions, service cards (when not booked) and recent work. */
export interface SiteLists {
  faq?: SiteListItem[];
  services?: SiteListItem[];
  work?: SiteWorkItem[];
}

const MAX_LIST = 12;
const cleanList = (xs: SiteListItem[]) =>
  xs
    .map((x) => {
      const points = (x.points ?? []).map((p) => p.replace(/\s+/g, " ").trim().slice(0, 160)).filter(Boolean).slice(0, 8);
      return { title: x.title.replace(/\s+/g, " ").trim().slice(0, 80), text: x.text.replace(/\s+/g, " ").trim().slice(0, 600), ...(x.image ? { image: x.image } : {}), ...(points.length ? { points } : {}) };
    })
    .filter((x) => x.title || x.text)
    .slice(0, MAX_LIST);
const cleanWork = (xs: SiteWorkItem[]) =>
  xs
    .map((x) => ({ title: x.title.replace(/\s+/g, " ").trim().slice(0, 80), text: x.text.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 2000), ...(x.image ? { image: x.image } : {}) }))
    .filter((x) => x.title || x.text || x.image)
    .slice(0, MAX_LIST);

/**
 * The lists as sent from the browser, checked: text only, at most 12 items each, and photos only
 * where `photo` accepts them (the business's own website folder). A list left out stays undefined,
 * so that part keeps its stock words.
 */
export function readLists(raw: unknown, photo: (v: unknown) => { path: string; name: string } | null): SiteLists | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown, n: number) => (typeof v === "string" ? v : "").slice(0, n);
  const list = (v: unknown) =>
    Array.isArray(v)
      ? cleanList(
          v.slice(0, MAX_LIST).map((x) => {
            const i = (x ?? {}) as SiteListItem;
            const image = photo(i.image);
            const points = Array.isArray(i.points) ? i.points.slice(0, 8).map((p) => str(p, 300)) : [];
            return { title: str(i.title, 200), text: str(i.text, 1200), ...(image ? { image } : {}), ...(points.length ? { points } : {}) };
          }),
        )
      : undefined;
  const work = Array.isArray(r.work)
    ? cleanWork(
        r.work.slice(0, MAX_LIST).map((x) => {
          const img = photo((x as SiteWorkItem)?.image);
          return { title: str((x as SiteWorkItem)?.title, 200), text: str((x as SiteWorkItem)?.text, 4000), ...(img ? { image: img } : {}) };
        }),
      )
    : undefined;
  const faq = list(r.faq);
  const services = list(r.services);
  const out: SiteLists = { ...(faq ? { faq } : {}), ...(services ? { services } : {}), ...(work ? { work } : {}) };
  return Object.keys(out).length ? out : undefined;
}

/**
 * The lists a website setup starts from: the website's own (starting again keeps what the owner
 * wrote), else the stock questions and service cards for their field. Recent work starts empty.
 */
export function startLists(bp: Blueprint): Required<SiteLists> {
  const set = stockSetFor(bp);
  const home = bp.site?.draft?.site.sections ?? bp.site?.sections ?? [];
  const faq = home.find((s) => s.type === "features" && s.questions);
  const offer = home.find((s) => s.id === "sec_offer" && s.type === "features");
  const work = home.find((s) => s.type === "work");
  return {
    faq: faq?.type === "features" ? faq.items.map((x) => ({ ...x })) : (set.faq ?? []).map((x) => ({ ...x })),
    services: offer?.type === "features" ? offer.items.map((x) => ({ ...x })) : (set.services ?? []).map((x) => ({ ...x })),
    work: work?.type === "work" ? work.items.map((x) => ({ ...x })) : [],
  };
}

/**
 * One part as a section: live parts read the app, the rest start from words and stock photos that
 * fit the kind of business. `about` is the About text; `photos` the owner's own, when they added some;
 * `lists` the questions, service cards and recent work the owner wrote (stock ones when not given).
 */
/** Cards and hours from the owner's current website, used in place of the starter ones. */
export type SiteExtra = { services?: { title: string; text: string; image?: { path: string; name: string }; points?: string[] }[]; team?: { title: string; text: string; image?: { path: string; name: string } }[]; faq?: { title: string; text: string }[]; reviews?: { text: string; name: string }[]; hours?: WeeklyHours };

export function partSection(bp: Blueprint, kind: SiteKind, part: SitePart, o: { about: string; cta: "book" | "contact" | "call" | undefined; photos?: { path: string; name: string }[]; extra?: SiteExtra; lists?: SiteLists; filled?: SiteFilled }): SiteSection | null {
  const set = stockSetFor(bp);
  const x = o.extra;
  // Words and titles the AI wrote from the business's own records, in place of the starter ones.
  const f = o.filled;
  switch (part) {
    case "services": {
      // Booked services come live from the app; otherwise what the business does, as cards:
      // the owner's own list, else the cards their current site listed, else starter ones.
      if (bp.scheduling) return { id: "sec_services", type: "services", title: PART_TITLES.services(kind, bp) };
      if (!o.lists?.services) return x?.services?.length ? { id: "sec_offer", type: "features", title: "Our services", items: x.services.slice(0, 12).map((i) => ({ ...i })) } : offerSection(set);
      const items = cleanList(o.lists.services);
      return items.length ? { id: "sec_offer", type: "features", title: "Our services", items } : null;
    }
    case "work": {
      const items = cleanWork(o.lists?.work ?? []);
      return items.length ? { id: "sec_work", type: "work", title: f?.workTitle || (kind === "creator" ? "My recent work" : "Recent work"), items } : null;
    }
    case "reasons":
      return f?.reasons ? { id: "sec_reasons", type: "features", title: f.reasons.title, items: f.reasons.items.map((i) => ({ ...i })) } : reasonsSection(set, bp);
    case "area":
      return areaSection(set, bp);
    case "faq": {
      if (!o.lists?.faq) return x?.faq?.length ? { id: "sec_faq", type: "features", title: "Questions people ask", questions: true, items: x.faq.slice(0, 6).map((i) => ({ ...i })) } : faqSection(set);
      const items = cleanList(o.lists.faq);
      return items.length ? { id: "sec_faq", type: "features", title: "Questions people ask", questions: true, items } : null;
    }
    case "hours":
      // The opening hours their own site gave, when kept (else, with bookings, the booking hours show).
      return { id: "sec_hours", type: "hours", title: PART_TITLES.hours(kind, bp), ...(x?.hours && Object.keys(x.hours).length ? { opening: x.hours } : {}) };
    case "about":
      return { id: "sec_about", type: "about", title: PART_TITLES.about(kind, bp), text: o.about, image: f?.aboutImage ?? stockImage(set.about) };
    case "highlights":
      return f?.highlights ? { id: "sec_points", type: "features", title: f.highlights.title, items: f.highlights.items.map((i) => ({ ...i })) } : pointsSection(set, kind);
    case "steps":
      return f?.steps ? { id: "sec_steps", type: "features", title: f.steps.title, numbered: true, items: f.steps.items.map((i) => ({ ...i })) } : stepsSection(set, kind, o.cta);
    case "photos": {
      const g = stockGallery(set, kind, o.photos?.length ? o.photos.slice(0, 24) : undefined);
      return f?.galleryTitle ? { ...g, title: f.galleryTitle } : g;
    }
    case "cta": {
      const c = ctaSection(set, kind, o.cta);
      return c && f?.cta ? { ...c, title: f.cta.title, ...(f.cta.text ? { text: f.cta.text } : {}), ...(f.cta.button ? { button: f.cta.button } : {}) } : c;
    }
    default:
      return { id: `sec_${part}`, type: part, title: PART_TITLES[part](kind, bp) };
  }
}

/**
 * A new website from the first step: a heading, then the parts picked, in page order. The About
 * text starts empty (left off the live page until the owner writes it), so nothing is made up.
 */
export function startSite(bp: Blueprint, kind: SiteKind, picked: SitePart[]): Site {
  const ok = availableParts(bp);
  const parts = SITE_PARTS.map((p) => p.id).filter((p) => picked.includes(p) && ok[p]);
  const contact = parts.includes("contact") ? contactTarget(bp) : undefined;
  const cta = siteCta(bp, kind, !!contact);
  const sections: SiteSection[] = [
    { id: "sec_hero", type: "hero", title: bp.business.name, subtitle: tagline(bp), ...(bp.business.cover ? {} : { image: stockImage(stockSetFor(bp).hero) }), ...(cta ? { cta } : {}) },
    ...parts.map((p) => partSection(bp, kind, p, { about: "", cta })).filter((x): x is SiteSection => !!x),
  ];
  return {
    enabled: true,
    title: bp.business.name,
    description: `${bp.business.name}: ${tagline(bp)}`.slice(0, 200),
    sections,
    ...(contact ? { contact } : {}),
  };
}
