import type { Blueprint, SiteSection, WeeklyHours } from "@/schema/blueprint";
import { cityOf, stockSetFor } from "./siteStock";

/** The facts that can sit under a website's opening, in order. */
export const SITE_FACT_IDS = ["place", "open", "book", "call"] as const;
export type SiteFactId = (typeof SITE_FACT_IDS)[number];

export interface SiteFact {
  id: SiteFactId;
  label: string;
  value: string;
}

/** A fact that doesn't show, and why (so the owner, and the assistant, know what fills it). */
export interface SiteFactGap {
  id: SiteFactId;
  label: string;
  why: "hidden" | "missing";
  /** For a missing one: what the owner adds to fill it. */
  fill?: string;
}

const DAYS: [keyof WeeklyHours, string][] = [["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"], ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"]];
const short = (d: string) => d[0].toUpperCase() + d.slice(1);

/** "7 days a week", "Mon–Fri", "Saturday", "5 days a week"; null when no day has hours. */
export function openDaysText(hours: WeeklyHours | undefined): string | null {
  const open = DAYS.map(([d], i) => (hours?.[d]?.length ? i : -1)).filter((i) => i >= 0);
  if (!open.length) return null;
  if (open.length === 7) return "7 days a week";
  if (open[open.length - 1] - open[0] === open.length - 1) return open.length === 1 ? DAYS[open[0]][1] : `${short(DAYS[open[0]][0])}–${short(DAYS[open[open.length - 1]][0])}`;
  return `${open.length} days a week`;
}

/** The opening hours the site shows: the hours section's own (from an old website) when set, else the booking hours. */
export function siteHours(bp: Blueprint, sections: SiteSection[]): WeeklyHours | undefined {
  const hoursSec = sections.find((x) => x.type === "hours");
  return (hoursSec?.type === "hours" ? hoursSec.opening : undefined) ?? bp.scheduling?.hours;
}

/**
 * The facts under the website's opening (town, open days, booking or quotes, phone), only from
 * what the owner has entered, minus the ones they hid; and the ones that don't show, with why.
 */
export function siteFacts(bp: Blueprint, sections: SiteSection[], has: { booking: boolean; contact: boolean }): { shown: SiteFact[]; gaps: SiteFactGap[] } {
  const b = bp.business;
  const hero = sections.find((s) => s.type === "hero");
  const hidden = new Set(hero?.type === "hero" ? (hero.hideFacts ?? []) : []);
  const quote = !!stockSetFor(bp).quote;
  const city = cityOf(b.address);
  const days = openDaysText(siteHours(bp, sections));
  const all: (SiteFact | SiteFactGap)[] = [
    city ? { id: "place", label: "Based in", value: city } : { id: "place", label: "Based in", why: "missing", fill: "the business address (Settings › Business)" },
    days ? { id: "open", label: "Open", value: days } : { id: "open", label: "Open", why: "missing", fill: "opening hours (Settings › Booking, or an Opening hours section)" },
    has.booking ? { id: "book", label: "Booking", value: "Online, any time" }
    : quote && has.contact ? { id: "book", label: "Quotes", value: "Ask online" }
    : { id: "book", label: quote ? "Quotes" : "Booking", why: "missing", fill: quote ? "a contact form on the website" : "online booking (Settings › Booking)" },
    b.phone ? { id: "call", label: "Call", value: b.phone } : { id: "call", label: "Call", why: "missing", fill: "the business phone (Settings › Business)" },
  ];
  const shown: SiteFact[] = [];
  const gaps: SiteFactGap[] = [];
  for (const f of all) {
    if ("why" in f) gaps.push(f);
    else if (hidden.has(f.id)) gaps.push({ id: f.id, label: f.label, why: "hidden" });
    else shown.push(f);
  }
  return { shown, gaps };
}
