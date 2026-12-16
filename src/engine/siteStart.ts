import { contactTarget, tagline } from "@/engine/site";
import type { Blueprint, Site, SiteSection, Theme } from "@/schema/blueprint";
import { accentSet } from "@/theme/theme";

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
  { id: "services", label: "Services and prices", hint: "Read from the app, always up to date" },
  { id: "team", label: "Team", hint: "Read from the app" },
  { id: "hours", label: "Hours and directions", hint: "Opening hours and a map link" },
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
  return { about: true, services: sc, team: sc, hours: sc || !!bp.business.address, contact: !!contactTarget(bp) };
}

/** The parts ticked to start with for a kind of website (only ones that can work). */
export function defaultParts(bp: Blueprint, kind: SiteKind): SitePart[] {
  const want: Record<SiteKind, SitePart[]> = {
    bookings: ["services", "team", "hours", "contact"],
    creator: ["about", "contact"],
    shop: ["about", "hours", "contact"],
  };
  const ok = availableParts(bp);
  return want[kind].filter((p) => ok[p]);
}

/** The kind a business most likely wants: bookings when it takes bookings. */
export const likelyKind = (bp: Blueprint): SiteKind => (bp.scheduling ? "bookings" : "creator");

const TITLES: Record<SitePart, (kind: SiteKind) => string> = {
  about: (k) => (k === "creator" ? "About me" : "About us"),
  services: () => "Services & prices",
  team: () => "Meet the team",
  hours: (k) => (k === "bookings" ? "Opening hours" : "Find us"),
  contact: (k) => (k === "creator" ? "Work with me" : k === "shop" ? "Ask us anything" : "Questions? Get in touch"),
};

/**
 * A new website from the first step: a heading, then the parts picked, in page order. The About
 * text starts empty (left off the live page until the owner writes it), so nothing is made up.
 */
export function startSite(bp: Blueprint, kind: SiteKind, picked: SitePart[]): Site {
  const ok = availableParts(bp);
  const parts = SITE_PARTS.map((p) => p.id).filter((p) => picked.includes(p) && ok[p]);
  const contact = parts.includes("contact") ? contactTarget(bp) : undefined;
  const cta: "book" | "contact" | "call" | undefined = kind === "bookings" && bp.scheduling ? "book" : contact ? "contact" : bp.business.phone ? "call" : undefined;
  const sections: SiteSection[] = [
    { id: "sec_hero", type: "hero", title: bp.business.name, subtitle: tagline(bp), ...(cta ? { cta } : {}) },
    ...parts.map((p): SiteSection => (p === "about" ? { id: "sec_about", type: "about", title: TITLES.about(kind), text: "" } : { id: `sec_${p}`, type: p, title: TITLES[p](kind) })),
  ];
  return {
    enabled: true,
    title: bp.business.name,
    description: `${bp.business.name}: ${tagline(bp)}`.slice(0, 200),
    sections,
    ...(contact ? { contact } : {}),
  };
}
