import { ArrowRight, ArrowUpRight, CalendarCheck, Clock, FileText, Link2, Mail, MapPin, Menu, Phone, Plus, Quote, X } from "lucide-react";
import { socialName } from "@/engine/siteImport";
import type { Blueprint, SiteSection, WeeklyHours } from "@/schema/blueprint";
import type { Catalog } from "@/booking/service";
import { initials, moneyFmt } from "@/components/booking/parts";
import { ContactForm } from "./ContactForm";
import { EditableText } from "./EditableText";
import { WorkGrid } from "./WorkSection";
import { siteData, type SiteCode, type SiteTextKey } from "@/engine/site";
import { menuPages, type PageLinkRef } from "@/engine/sitePages";
import { siteLayout, type SiteLayout } from "@/engine/siteTemplates";
import { photoAlt } from "@/engine/seo";
import { cityOf, isStockPath, stockSetFor } from "@/engine/siteStock";
import { openDaysText, siteFacts, siteHours, type SiteFact, type SiteFactId } from "@/engine/siteFacts";
import { SiteFrame } from "./SiteFrame";
import { Fragment } from "react";
import { siteIcon } from "./siteIcons";
import { sectionLabel } from "@/engine/siteEdit";
import { SiteIcon } from "./SiteIcon";
import { AddGap, AddItem, EditItem, EditSection, HiddenStrip, StockTag, type SiteEditor } from "./SiteEditChrome";
import type { PickedElement } from "@/sandbox/protocol";
import { marketingConsentField } from "@/integrations/consent";
import { siteThemeVars, themeFontsHref } from "@/theme/theme";
import { siteStyleFonts } from "@/engine/siteLibrary";
import { bookingHref, newTab, ownBookingUrl } from "@/engine/bookingLinks";
import type { SiteLists } from "@/engine/siteLists";

const DAYS: [keyof WeeklyHours, string][] = [["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"], ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"]];
const short = (d: string) => d[0].toUpperCase() + d.slice(1);
const hm = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return new Intl.DateTimeFormat("en-CA", { hour: "numeric", minute: m ? "2-digit" : undefined, timeZone: "UTC" }).format(new Date(Date.UTC(2020, 0, 1, h, m)));
};
/** Display faces read best at their own weight (a serif display face has only one; a bolder one is faked). */
const HEADING: Record<string, [number, string]> = {
  "DM Serif Display": [400, "-0.01em"],
  "Libre Baskerville": [400, "-0.015em"],
  "Playfair Display": [500, "-0.015em"],
  Fraunces: [500, "-0.02em"],
  "Space Grotesk": [600, "-0.04em"],
  Outfit: [600, "-0.035em"],
  "Plus Jakarta Sans": [700, "-0.035em"],
};
/** The little label over a section's title, by what the section is. */
const EYEBROW: Record<string, string> = { sec_offer: "Services", sec_reasons: "How we help", sec_points: "Why us", sec_steps: "The process", sec_area: "Service area", sec_faq: "FAQ" };

/** The about section's columns (words, picture; flipped when the picture comes first) by the picture's size. */
function aboutCols(size: "small" | "medium" | "large" | undefined, pictureFirst: boolean): string {
  if (size === "small") return pictureFirst ? "md:grid-cols-[2fr_3fr]" : "md:grid-cols-[3fr_2fr]";
  if (size === "large") return pictureFirst ? "md:grid-cols-[3fr_2fr]" : "md:grid-cols-[2fr_3fr]";
  return "md:grid-cols-2";
}

/**
 * A business's public website: its sections top to bottom, in its theme and template. Services,
 * team and hours come from the app's own data; booking links to the booking page; the contact
 * form adds a lead. Phones first. The facts near the top (town, open days, booking, phone) come
 * only from what the owner has entered: nothing is made up.
 */
export function SiteView({ bp, sections: all, catalog, lists, photos, bookHref: ownBooking, contact, textConsent, currency, edit, code, snapshots, capture, chrome, pageId, homeHref, pick, pageLinks, linking, editor }: {
  bp: Blueprint;
  sections: SiteSection[];
  catalog: Catalog | null;
  /** Tables the website reads live (site.lists), for custom sections' useSite().lists. */
  lists?: SiteLists | null;
  photos: Record<string, string>;
  /** Tailor Waves' own booking page when online booking is on; the business's booking site (Jane App…) takes its place when set. */
  bookHref: string | null;
  contact: ((prev: { ok?: boolean; message?: string }, form: FormData) => Promise<{ ok?: boolean; message?: string }>) | null;
  /** The contact form's optional text box, when the business can text. */
  textConsent?: string | null;
  currency: string;
  /** Editing in place (Settings › Website): the owner's words become click-to-type. */
  edit?: (sectionId: string, key: SiteTextKey, value: string) => void;
  /** Compiled code of the custom sections (siteCode); a section without it isn't shown. */
  code?: SiteCode;
  /** Saved static HTML of custom sections (public site): crawlable, shown until the live section runs. */
  snapshots?: Record<string, string>;
  /** Editor: sections whose snapshot is missing or old, and how to save a new one. */
  capture?: { keys: Record<string, string>; save: (sectionId: string, key: string, html: string) => Promise<unknown> };
  /** The page's own top bar and footer setting (landing pages); default: the home page's. */
  chrome?: "standard" | "none";
  /** A landing page's id: its forms tell the lead where they came from. */
  pageId?: string;
  /** Landing pages: the business name in the top bar links to the home page. */
  homeHref?: string;
  /** Editor, comment mode: a click inside a custom section picks an element there. */
  pick?: (sectionId: string, picked: PickedElement & { clientX: number; clientY: number }) => void;
  /** The address of each of the website's pages, by id: cards, recent work and the menu link to them. Without it, nothing links to a page. */
  pageLinks?: Record<string, string>;

  /** Editor: each card, piece of work and service gets a picker for the page it links to (or "new": make one from it). */
  linking?: { pages: { id: string; name: string }[]; set: (ref: PageLinkRef, to: string | null) => void };
  /** Editor (click to edit): sections, cards and photos get their own bars to move, add, hide and change them. */
  editor?: SiteEditor;
}) {
  // Hidden sections aren't on the page for visitors (the editor shows each as a thin strip).
  const sections = all.filter((s) => !s.hidden);
  const bare = (chrome ?? bp.site?.chrome) === "none";
  // One custom section without Tailor Waves' bar and footer is the whole website: it scrolls itself.
  const fullPage = bare && sections.length === 1 && sections[0].type === "custom";
  const money = moneyFmt(currency);
  /** The owner's words: plain text on the live site, click-to-type while editing. */
  const words = (id: string, key: SiteTextKey, value: string | undefined, placeholder: string, multiline = false) =>
    edit ? <EditableText value={value ?? ""} placeholder={placeholder} multiline={multiline} onSave={(v) => edit(id, key, v)} /> : value;
  const b = bp.business;
  // Where Book buttons go: the business's own booking site (Jane App…) when set, else Tailor Waves' booking page.
  const bookHref = bookingHref(bp, { internal: ownBooking });
  /** A service's Book link: its own booking link, else the main one. */
  const serviceBook = (id: string) => bookingHref(bp, { internal: ownBooking, serviceId: id });
  const phoneHref = b.phone ? `tel:${b.phone.replace(/[^+\d]/g, "")}` : null;
  const mapsHref = b.address ? `https://maps.google.com/?q=${encodeURIComponent(b.address)}` : null;
  // Trades and other quote-first work: the contact buttons ask for a quote.
  const quote = !!stockSetFor(bp).quote;
  // The template: how the top bar, opening, lists, cards and headings are laid out.
  const L = siteLayout(bp.site);
  const img = (p?: { path: string }) => (p ? photos[p.path] : undefined);
  /** A page's address, when it's one of the website's pages. */
  const pageHref = (id?: string) => (id && pageLinks?.[id]) || undefined;
  /** A custom section's link to one of the site's own pages ("/", "/gallery", "/about#team") as an address here. */
  const sitePage = (href: string): string | null => {
    const m = /^\/([a-z0-9][a-z0-9-]*)?\/?(#[^\s]*)?$/i.exec(href);
    if (!m) return null;
    const hash = m[2] ?? "";
    // The page it's already on: the frame's own link handling (scroll, or stay put) is right.
    if (!m[1]) return pageId && homeHref ? `${homeHref}${hash}` : null;
    const p = (bp.site?.pages ?? []).find((x) => x.slug === m[1].toLowerCase());
    if (!p) return null;
    if (p.id === pageId) return null;
    const to = pageLinks?.[p.id];
    return to ? `${to}${hash}` : null;
  };
  /** Editor only: which page this card, piece of work or service opens, with "Make a page for this". */
  const linkPick = (ref: PageLinkRef, current: string | undefined, label = "Page") => {
    if (!edit || !linking) return null;
    // Click to edit: a card's or a piece of work's link is on its own bar.
    if (editor && ref.item !== undefined) return null;
    const known = !!current && linking.pages.some((p) => p.id === current);
    return (
      <label data-comment-ui className="mt-3 flex items-center gap-2 rounded-md border border-dashed border-line bg-card/80 px-2.5 py-1.5 text-[13px] text-muted" onClick={(e) => e.stopPropagation()}>
        <Link2 aria-hidden className="h-3.5 w-3.5 shrink-0" />
        <span className="shrink-0">{label}</span>
        <select
          className="min-w-0 flex-1 truncate bg-transparent py-0.5 text-ink outline-none"
          value={known ? current : ""}
          onChange={(e) => linking.set(ref, e.target.value || null)}
          aria-label={`${label} this links to`}
        >
          <option value="">No page</option>
          {linking.pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          <option value="new">+ Make a page for this</option>
        </select>
      </label>
    );
  };
  const wrap = "mx-auto w-full max-w-[1200px] px-5 sm:px-8";

  // ---- Facts the owner has given (never invented): town, open days, booking, phone.
  const city = cityOf(b.address);
  // Opening hours: what their old website listed (on the hours section) when set, else the booking hours.
  const hours = siteHours(bp, sections);
  const openDays = openDaysText(hours);
  const dayText = (d: keyof WeeklyHours) => (hours?.[d]?.length ? hours[d]!.map(([a, z]) => `${hm(a)}–${hm(z)}`).join(", ") : null);
  // Days with the same hours side by side, for the footer ("Mon–Fri 9 a.m.–5 p.m.").
  const hourLines: string[] = [];
  for (let i = 0; i < DAYS.length; ) {
    const t = dayText(DAYS[i][0]);
    let j = i;
    while (j + 1 < DAYS.length && dayText(DAYS[j + 1][0]) === t) j++;
    if (t) hourLines.push(`${short(DAYS[i][0])}${j > i ? `–${short(DAYS[j][0])}` : ""}  ${t}`);
    i = j + 1;
  }
  type Fact = SiteFact & { Icon: typeof MapPin; href?: string };
  const heroId = sections.find((x) => x.type === "hero")?.id;
  const factInfo = siteFacts(bp, sections, { booking: !!bookHref, contact: !!contact });
  const FACT_LOOK: Record<SiteFactId, { Icon: typeof MapPin; href?: string }> = {
    place: { Icon: MapPin, href: mapsHref ?? undefined },
    open: { Icon: Clock },
    book: bookHref ? { Icon: CalendarCheck, href: bookHref } : { Icon: FileText, href: "#contact" },
    call: { Icon: Phone, href: phoneHref ?? undefined },
  };
  const facts: Fact[] = factInfo.shown.map((f) => ({ ...f, ...FACT_LOOK[f.id] }));

  // ---- Links in the top bar: the sections a visitor jumps to, each anchor given once.
  const hasCatalog = !!catalog?.services?.length && sections.some((s) => s.type === "services");
  const anchorOf = new Map<string, string>();
  const links: [string, string][] = [];
  const take = (sid: string, a: string, label: string) => {
    if (links.some(([x]) => x === a)) return;
    anchorOf.set(sid, a);
    links.push([a, label]);
  };
  for (const s of sections) {
    if (s.type === "services" && hasCatalog) take(s.id, "services", "Services");
    else if (s.type === "features" && s.id === "sec_offer" && !hasCatalog) take(s.id, "services", "Services");
    else if (s.type === "about") take(s.id, "about", "About");
    else if (s.type === "work" && s.items.length) take(s.id, "work", "Our work");
    else if (s.type === "gallery" && s.images.length) take(s.id, "work", "Gallery");
    else if (s.type === "reviews" && s.quotes.length) take(s.id, "reviews", "Reviews");
    else if (s.type === "features" && s.questions && s.items.length) take(s.id, "faq", "FAQ");
    else if (s.type === "hours") take(s.id, "visit", "Visit");
    else if (s.type === "contact" && contact) take(s.id, "contact", "Contact");
  }
  // The website's own pages in the menu (pages the owner put there), the page being shown too.
  const menu = menuPages(bp.site).flatMap((p) => { const href = pageHref(p.id); return href ? [{ key: p.id, href, label: p.label, current: p.id === pageId }] : []; });
  // Every page has the same menu: the home page's jumps (on another page, back to that spot on the
  // home page), then the pages. A menu page takes the place of a jump with the same name.
  const homeJumps: [string, string][] = (() => {
    if (!pageId) return links;
    const home = bp.site?.sections ?? [];
    const out: [string, string][] = [];
    const add = (a: string, label: string) => !out.some(([x]) => x === a) && out.push([a, label]);
    const booked = !!catalog?.services?.length && home.some((s) => s.type === "services");
    for (const s of home) {
      if (s.hidden) continue;
      if (s.type === "services" && booked) add("services", "Services");
      else if (s.type === "features" && s.id === "sec_offer" && !booked) add("services", "Services");
      else if (s.type === "about") add("about", "About");
      else if (s.type === "work" && s.items.length) add("work", "Our work");
      else if (s.type === "gallery" && s.images.length) add("work", "Gallery");
      else if (s.type === "reviews" && s.quotes.length) add("reviews", "Reviews");
      else if (s.type === "features" && s.questions && s.items.length) add("faq", "FAQ");
      else if (s.type === "hours") add("visit", "Visit");
      else if (s.type === "contact" && contact) add("contact", "Contact");
    }
    return out;
  })();
  const taken = new Set(menu.map((m) => m.label.trim().toLowerCase()));
  const jumps = homeJumps.filter(([, label]) => !taken.has(label.trim().toLowerCase()));
  const jumpHref = (a: string) => (pageId ? (homeHref ? `${homeHref}#${a}` : `#${a}`) : `#${a}`);
  const navItems: { key: string; href: string; label: string; current?: boolean }[] = [
    // "Home" on a page is extra: the rest of the menu is the home page's, item for item.
    ...(homeHref && pageId ? [{ key: "home", href: homeHref, label: "Home" }] : []),
    ...jumps.slice(0, Math.max(0, 5 - menu.length)).map(([a, label]) => ({ key: a, href: jumpHref(a), label })),
    ...menu,
  ];
  const footerItems = [...jumps.map(([a, label]) => ({ key: a, href: jumpHref(a), label })), ...menu];

  // ---- Buttons.
  const mainLabel = bookHref ? "Book online" : quote ? "Get a quote" : "Get in touch";
  const BTN = "sv-btn group h-12 px-6 text-[15px] font-semibold";
  /** tone: solid (the accent), light (white, on a coloured ground), glass (on a photo or dark ground). */
  const cta = (kind: "book" | "contact" | "call" | undefined, tone: "solid" | "light" | "glass" = "solid", own?: { id: string; label?: string; bookWith?: string }) => {
    const cls = tone === "solid" ? `btn-primary ${BTN}` : tone === "light" ? `btn ${BTN} bg-white text-[#141414] hover:bg-white/90` : `btn ${BTN} border border-white/30 bg-white/10 text-white backdrop-blur-md hover:bg-white/20`;
    const arrow = <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" />;
    // The button's own words (opening and closing band), typed over on the page while editing.
    const label = (fallback: string) => (own && edit ? words(own.id, "button", own.label?.trim() || fallback, fallback) : own?.label?.trim() || fallback);
    // A practitioner's (or service's) page books with them: their own booking link when they have one.
    const bookTo = (own?.bookWith && ownBookingUrl(bp, own.bookWith)) || bookHref;
    if (kind === "book" && bookTo) return <a href={bookTo} {...newTab(bookTo)} className={cls}>{label("Book online")} {arrow}</a>;
    if (kind === "call" && phoneHref) return <a href={phoneHref} className={cls}><Phone className="h-4 w-4" /> {label("Call us")}</a>;
    if (kind === "contact" && contact) return <a href="#contact" className={cls}>{label(quote ? "Get a quote" : "Get in touch")} {arrow}</a>;
    return null;
  };
  /** The second button beside the main one: directions, or a call. */
  const second = (onDark: boolean, main?: "book" | "contact" | "call") => {
    const cls = onDark ? `btn ${BTN} border border-white/30 bg-white/10 text-white backdrop-blur-md hover:bg-white/20` : `btn ${BTN} border border-line bg-card text-ink hover:border-ink/40`;
    if (phoneHref && main !== "call" && quote) return <a href={phoneHref} className={cls}><Phone className="h-4 w-4" /> <span className="num">{b.phone}</span></a>;
    if (mapsHref) return <a href={mapsHref} target="_blank" rel="noopener noreferrer" className={cls}><MapPin className="h-4 w-4" /> Directions</a>;
    if (phoneHref && main !== "call") return <a href={phoneHref} className={cls}><Phone className="h-4 w-4" /> Call us</a>;
    return null;
  };
  const logoSrc = b.logo ? photos[b.logo.path] : undefined;
  /** A wide (horizontal) logo has the name in it: shown whole, in place of the name. */
  const wide = !!logoSrc && b.logoShape === "wide";
  const corner = (b.logoShape ?? (L.team === "round" ? "round" : "square")) === "round" ? "rounded-full" : "rounded-[calc(var(--card-radius)*0.6)]";
  const look = bp.site?.style?.logo ?? {};
  const tint = look.color === "brand" ? "bg-accent" : look.color === "dark" ? "bg-ink" : look.color === "light" ? "bg-white" : null;
  const framed = look.frame !== false;
  /** The logo picture: as uploaded, or in one colour (the picture's shape cut out of a coloured ground). */
  const logoPic = (cls: string, alt: string) =>
    tint ? (
      <span role="img" aria-label={alt || undefined} className="relative inline-flex max-h-full max-w-full">
        {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL; sizes the tinted shape */}
        <img src={logoSrc} alt="" aria-hidden className={`invisible ${cls}`} />
        <span aria-hidden className={`absolute inset-0 ${tint}`} style={{ maskImage: `url("${logoSrc}")`, WebkitMaskImage: `url("${logoSrc}")`, maskSize: "contain", WebkitMaskSize: "contain", maskRepeat: "no-repeat", WebkitMaskRepeat: "no-repeat", maskPosition: "center", WebkitMaskPosition: "center" }} />
      </span>
    ) : (
      // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
      <img src={logoSrc} alt={alt} className={cls} />
    );
  /** Logo sizes by the style's size: [top bar mark, footer mark, top bar wide logo, footer wide logo]. */
  const LOGO_SIZE = { small: ["h-8 w-8", "h-9 w-9", "h-8", "h-10"], medium: ["h-9 w-9", "h-10 w-10", "h-10", "h-12"], large: ["h-12 w-12", "h-14 w-14", "h-14", "h-16"] } as const;
  const logoSize = LOGO_SIZE[look.size ?? "medium"];
  // A logo is shown whole (never cut to fit the square), on a plain ground with a thin border (unless the style takes the frame off).
  const logo = (cls: string) => (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden font-semibold ${logoSrc ? (framed ? "border border-line bg-card" : "") : "bg-accent text-on-accent"} ${corner} ${cls}`}>
      {logoSrc ? logoPic(`h-full w-full object-contain ${b.logoShape === "round" && framed ? "p-[12%]" : ""}`, "") : initials(b.name)}
    </span>
  );
  /** A service's lowest price ("from" when its options differ). */
  const price = (x: { price?: number | null; variants?: Record<string, { price?: number | null }> }) => {
    const prices = [x.price, ...Object.values(x.variants ?? {}).map((v) => v.price)].filter((p): p is number => p != null);
    if (!prices.length) return null;
    return <>{new Set(prices).size > 1 && <span className="text-xs font-normal text-muted">from </span>}<span className="num">{money(Math.min(...prices))}</span></>;
  };

  // ---- Cards, icons and section grounds, by template.
  const dark = L.hero === "band";
  const card =
    L.cards === "raised" ? "rounded-card bg-card shadow-[0_1px_2px_rgb(0_0_0/0.04),0_12px_32px_-16px_rgb(0_0_0/0.18)] ring-1 ring-ink/[0.06] transition duration-300 hover:-translate-y-1 hover:shadow-[0_2px_4px_rgb(0_0_0/0.05),0_24px_48px_-20px_rgb(0_0_0/0.28)]"
    : L.cards === "outline" ? "rounded-card border border-line bg-card transition-colors duration-300 hover:border-ink/60"
    : "border-t border-ink/15";
  const pad = L.cards === "open" ? "pt-6" : "p-7";
  const tile = (Icon: typeof MapPin, big = false) => (
    <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-[calc(var(--card-radius)*0.7)] ${big ? "h-14 w-14" : "h-12 w-12"} ${dark ? "bg-accent text-on-accent" : "bg-accent-tint text-accent"}`}>
      <Icon className={big ? "h-6 w-6" : "h-[22px] w-[22px]"} strokeWidth={1.75} />
    </span>
  );
  const tintCls = L.hero === "centered" ? "bg-card" : dark ? "bg-[color-mix(in_srgb,var(--ink)_4%,var(--ground))]" : "bg-[color-mix(in_srgb,var(--accent)_6%,var(--ground))]";
  /** A section on its own ground (white, a soft tint, or the brand colour with the words turned to match). */
  const grounded = (s: SiteSection, el: React.ReactNode) => {
    const g = s.type === "hero" || s.type === "banner" || s.type === "cta" || s.type === "custom" ? undefined : s.ground;
    if (!g) return el;
    if (g === "white") return <div style={{ background: "#fff", "--card": "#fff" } as React.CSSProperties}>{el}</div>;
    if (g === "soft") return <div style={{ background: "color-mix(in srgb, var(--accent) 8%, var(--ground))" }}>{el}</div>;
    // The brand colour: the colours swap, so cards, buttons and words stay readable on it.
    return (
      <div style={{ "--sv-a": "var(--accent)", "--sv-oa": "var(--on-accent)" } as React.CSSProperties}>
        <div
          style={{
            "--accent": "var(--sv-oa)",
            "--accent-hover": "color-mix(in srgb, var(--sv-oa) 88%, var(--sv-a))",
            "--on-accent": "var(--sv-a)",
            "--ink": "var(--sv-oa)",
            "--muted": "color-mix(in srgb, var(--sv-oa) 78%, var(--sv-a))",
            "--line": "color-mix(in srgb, var(--sv-oa) 26%, var(--sv-a))",
            "--card": "color-mix(in srgb, var(--sv-oa) 9%, var(--sv-a))",
            "--accent-tint": "color-mix(in srgb, var(--sv-oa) 16%, var(--sv-a))",
            "--ground": "var(--sv-a)",
            background: "var(--sv-a)",
            color: "var(--sv-oa)",
          } as React.CSSProperties}
        >
          {el}
        </div>
      </div>
    );
  };
  let shown = 0;
  /** A section's frame: its ground, title and spacing (numbered in the minimal template). */
  /** On a page other than the one with all of it, a section shows a few and links there ("See all"). */
  const previewOf = (s: SiteSection) => {
    const page = "page" in s ? (s.page as string | undefined) : undefined;
    return !!page && page !== pageId && !!pageHref(page);
  };
  const frame = (s: SiteSection, p: { title: React.ReactNode; intro?: React.ReactNode; eyebrow: string; id?: string; children: React.ReactNode; head?: "top" | "none"; wide?: boolean }) => {
    shown++;
    // A section with a page of all of it shows a few here and links there (recent work draws its own).
    const all = s.type !== "work" && "page" in s && previewOf(s) ? pageHref(s.page) : undefined;
    const allLabel =
      s.type === "gallery" ? "See all photos" : s.type === "reviews" ? "Read all reviews" : s.type === "about" ? "Read more about us" : s.type === "services" || s.id === "sec_offer" ? "See all services" : s.type === "features" && s.questions ? "See all questions" : "See more";
    const tint = L.alternate && shown % 2 === 0;
    const eyebrow = L.cards === "outline" ? `${String(shown).padStart(2, "0")} — ${p.eyebrow}` : p.eyebrow;
    return (
      <Block key={s.id} id={p.id ?? anchorOf.get(s.id)} heading={L.heading} cls={tint && !s.ground ? tintCls : ""} divided={!L.alternate && L.heading === "rule" && shown > 1} eyebrow={eyebrow} title={p.title} intro={p.intro} head={p.head ?? "top"}>
        {p.children}
        {all && (
          <div className="mt-10">
            <a href={all} className={`group btn ${BTN} border border-line bg-card text-ink hover:border-ink/40`}>{allLabel} <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" /></a>
          </div>
        )}
      </Block>
    );
  };
  /** The label of a section that draws its own title (its number is the one frame() is about to give it). */
  const ey = (e: string) => (L.cards === "outline" ? `${String(shown + 1).padStart(2, "0")} — ${e}` : e);
  const titleOf = (s: SiteSection & { title?: string }, fallback: string) => (edit ? words(s.id, "title", s.title ?? fallback, "Title") : (s.title ?? fallback));
  const introOf = (s: SiteSection & { intro?: string }) => (edit ? words(s.id, "intro", s.intro, "A line under the title (optional)") : s.intro);

  /** The facts under the opening, in the template's own style, as many columns as there are facts. */
  const factsView = (style: SiteLayout["facts"]) => {
    const editing = !!edit && !!heroId;
    if (!facts.length && !(editing && factInfo.gaps.length)) return null;
    const n = facts.length;
    const item = (f: Fact, inner: React.ReactNode, cls: string) => {
      // While editing, a fact is plain (no link to follow) and has a button that takes it off.
      if (editing)
        return (
          <div key={f.id} className={`group/fact relative ${cls}`}>
            {inner}
            <button type="button" data-comment-ui onClick={() => edit!(heroId!, `fact.${f.id}`, "hide")} aria-label={`Take ${f.label} off the website`} title="Take this off the website" className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-[#141414]/80 text-white opacity-0 shadow-sm transition-opacity hover:opacity-100 focus-visible:opacity-100 group-hover/fact:opacity-100 [@media(hover:none)]:opacity-100">
              <X className="h-3 w-3" />
            </button>
          </div>
        );
      return f.href ? <a key={f.id} href={f.href} className={`${cls} transition-opacity hover:opacity-80`} {...(f.href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{inner}</a> : <div key={f.id} className={cls}>{inner}</div>;
    };
    const label = (f: Fact, cls: string) => <span className={`block text-[12px] font-semibold uppercase tracking-[0.14em] ${cls}`}>{f.label}</span>;
    const value = (f: Fact) => <span className={`mt-1 block text-[16px] font-semibold ${f.id === "call" ? "num" : ""}`}>{f.value}</span>;
    /** Editing: the facts that don't show, to put back (hidden) or to fill in (missing). */
    const gaps = (onDark: boolean) =>
      editing && factInfo.gaps.length ? (
        <div data-comment-ui className={`flex flex-wrap items-center gap-2 py-3 text-[13px] ${onDark ? "text-white/75" : "text-muted"}`}>
          {factInfo.gaps.map((g) =>
            g.why === "hidden" ? (
              <button key={g.id} type="button" onClick={() => edit!(heroId!, `fact.${g.id}`, "show")} className={`inline-flex items-center gap-1 rounded-full border border-dashed px-3 py-1.5 font-medium ${onDark ? "border-white/40 hover:bg-white/10" : "border-line bg-card hover:border-ink/40"}`}>
                <Plus className="h-3.5 w-3.5" /> Show {g.label.toLowerCase()}
              </button>
            ) : (
              <span key={g.id} className={`rounded-full border border-dashed px-3 py-1.5 ${onDark ? "border-white/25" : "border-line"}`}>{g.label}: add {g.fill}</span>
            ),
          )}
        </div>
      ) : null;
    if (style === "card")
      return (
        <div className={`${wrap} relative z-10 ${n ? "-mt-14 sm:-mt-16" : "pt-4"}`}>
          {n > 0 && (
            <div className={`grid gap-px overflow-hidden rounded-card bg-line shadow-[0_24px_60px_-24px_rgb(0_0_0/0.3)] ring-1 ring-ink/[0.06] ${n >= 4 ? "grid-cols-2 lg:grid-cols-4" : n === 3 ? "sm:grid-cols-3" : n === 2 ? "sm:max-w-[760px] sm:grid-cols-2" : "sm:max-w-[420px]"}`}>
              {facts.map((f) => item(f, <span className="flex items-center gap-4">{tile(f.Icon)}<span className="min-w-0">{label(f, "text-muted")}{value(f)}</span></span>, "bg-card px-5 py-5 sm:px-7 sm:py-6"))}
            </div>
          )}
          {gaps(false)}
        </div>
      );
    if (style === "strip")
      return (
        <div className="border-b border-line bg-accent-tint/70">
          <div className={`${wrap} flex flex-wrap items-center justify-center gap-x-10 gap-y-3 py-5`}>
            {facts.map((f) => item(f, <span className={`flex items-center gap-2.5 text-[15px] ${editing ? "pr-9" : ""}`}><f.Icon className="h-[18px] w-[18px] text-accent" strokeWidth={1.75} /><span className="text-muted">{f.label}</span><span className={`font-semibold ${f.id === "call" ? "num" : ""}`}>{f.value}</span></span>, ""))}
          </div>
          {editing && <div className={`${wrap} flex justify-center`}>{gaps(false)}</div>}
        </div>
      );
    if (style === "band")
      return (
        <div className="relative border-t border-white/10">
          <div className={`${wrap} grid ${n >= 4 ? "grid-cols-2 lg:grid-cols-4" : n === 3 ? "grid-cols-2 lg:grid-cols-3" : n === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
            {facts.map((f, i) => item(f, <>{label(f, "text-white/50")}{value(f)}</>, `py-6 ${n > 1 && i % 2 ? "pl-6" : ""} ${i ? "lg:border-l lg:border-white/10 lg:pl-8" : ""}`))}
          </div>
          {editing && <div className={wrap}>{gaps(true)}</div>}
        </div>
      );
    // line
    return (
      <div>
        {n > 0 && (
          <div className={`grid border-y border-line ${n >= 4 ? "grid-cols-2 md:grid-cols-4" : n === 3 ? "grid-cols-3" : n === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
            {facts.map((f, i) => item(f, <>{label(f, "text-muted")}{value(f)}</>, `py-5 pr-4 ${i ? "md:border-l md:border-line md:pl-6" : ""}`))}
          </div>
        )}
        {gaps(false)}
      </div>
    );
  };

  /** Editor: a card, question, step, piece of work or review gets its own bar (move, copy, link, image, delete). */
  const itemBox = (s: SiteSection, i: number, count: number, noun: string, node: React.ReactElement, o: { media?: boolean; link?: PageLinkRef & { current?: string }; className?: string } = {}) =>
    editor ? (
      <EditItem key={i} ed={editor} section={s.id} index={i} count={count} noun={noun} media={o.media} link={o.link && { ref: { section: o.link.section, item: o.link.item }, current: o.link.current }} className={o.className}>
        {node}
      </EditItem>
    ) : (
      node
    );
  const addItem = (s: SiteSection, count: number, label: string, cls = "") => (editor ? <AddItem ed={editor} section={s.id} count={count} label={label} className={cls} /> : null);
  /** A card's picture: its own photo, an icon the owner picked, or one chosen from its words. */
  const cardMedia = (x: { title: string; text: string; icon?: string; image?: { path: string; name: string } }, kind: "tile" | "bare") => {
    const url = img(x.image);
    if (url && kind === "tile")
      return editor && isStockPath(x.image?.path) ? (
        <span className="relative block">
          {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL */}
          <img src={url} alt={photoAlt(x.image?.name, x.title)} className={`aspect-[16/10] w-full rounded-[calc(var(--card-radius)*0.7)] object-cover`} />
          <StockTag className="absolute bottom-2 left-2" />
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
        <img src={url} alt={photoAlt(x.image?.name, x.title)} className={`aspect-[16/10] w-full rounded-[calc(var(--card-radius)*0.7)] object-cover`} />
      );
    if (kind === "bare") return x.icon ? <SiteIcon name={x.icon} className="mt-0.5 h-6 w-6 shrink-0 text-accent" /> : (() => { const Icon = siteIcon(x.title, x.text); return <Icon aria-hidden className="mt-0.5 h-6 w-6 shrink-0 text-accent" strokeWidth={1.75} />; })();
    if (!x.icon) return tile(siteIcon(x.title, x.text));
    return (
      <span aria-hidden className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-[calc(var(--card-radius)*0.7)] ${dark ? "bg-accent text-on-accent" : "bg-accent-tint text-accent"}`}>
        <SiteIcon name={x.icon} className="h-[22px] w-[22px]" />
      </span>
    );
  };

  /** One section as visitors see it (null when it has nothing to show). */
  const section = (s: SiteSection): React.ReactNode => {
    switch (s.type) {
      case "hero": {
        const pic = img(s.image) ?? (b.cover ? photos[b.cover.path] : undefined);
        const title = edit ? words(s.id, "title", s.title ?? b.name, "Your headline") : (s.title ?? b.name);
        const sub = s.subtitle || edit ? words(s.id, "subtitle", s.subtitle, "A line about what you do") : null;
        // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
        const photo = (cls: string) => <img src={pic} alt="" className={cls} />;
        const dots = { backgroundImage: "radial-gradient(color-mix(in srgb, var(--on-accent) 16%, transparent) 1px, transparent 1.5px)", backgroundSize: "18px 18px" };
        const main = s.cta;
        // The town at the top of the opening is the "Based in" fact too: hiding that hides it here.
        const place = (s.hideFacts ?? []).includes("place") ? undefined : city;
        /** While editing, the town has a button that takes it off (with the "Based in" fact). */
        const offPlace = (node: React.ReactNode) =>
          edit && node ? (
            <span className="group/place relative inline-flex">
              {node}
              <button type="button" data-comment-ui onClick={() => edit(s.id, "fact.place", "hide")} aria-label="Take the town off the website" title="Take this off the website" className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full bg-[#141414]/80 text-white opacity-0 shadow-sm transition-opacity hover:opacity-100 focus-visible:opacity-100 group-hover/place:opacity-100 [@media(hover:none)]:opacity-100">
                <X className="h-3 w-3" />
              </button>
            </span>
          ) : (
            node
          );
        const chip = (onDark: boolean) =>
          offPlace(place ? (
            <span className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[13px] font-medium ${onDark ? "border border-white/20 bg-white/10 text-white backdrop-blur-md" : "border border-line bg-card text-ink"}`}>
              <span className="h-1.5 w-1.5 rounded-full bg-accent" /> {place}
            </span>
          ) : null);

        if (L.hero === "split")
          return (
            <header key={s.id} className="relative overflow-hidden">
              <div className={`${wrap} grid items-center gap-12 py-14 md:grid-cols-[1.08fr_1fr] md:py-20 lg:gap-20`}>
                <div className="sv-rise">
                  {place && <div className="mb-6">{offPlace(<p className="text-[13px] font-semibold uppercase tracking-[0.2em] text-muted">{place}</p>)}</div>}
                  <h1 className="sv-h text-[44px] leading-[0.98] sm:text-[64px] lg:text-[78px]">{title}</h1>
                  {sub && <p className="mt-6 max-w-lg text-lg leading-relaxed text-muted sm:text-xl">{sub}</p>}
                  <div className="mt-9 flex flex-wrap gap-3">{cta(main, "solid", { id: s.id, label: s.button, bookWith: s.bookWith })}{second(false, main)}</div>
                  <div className="mt-12">{factsView("line")}</div>
                </div>
                <div className="sv-rise-2 relative">
                  <div aria-hidden className="absolute -right-4 -top-4 h-full w-full rounded-card bg-accent-tint sm:-right-6 sm:-top-6" />
                  {pic ? (
                    photo("relative aspect-[4/5] max-h-[640px] w-full rounded-card object-cover")
                  ) : (
                    <div className="relative flex aspect-[4/5] max-h-[640px] w-full items-center justify-center rounded-card bg-accent text-[80px] font-semibold tracking-[-0.04em] text-on-accent" style={dots}>{initials(b.name)}</div>
                  )}
                  {(bookHref || phoneHref) && (
                    <div className="absolute -bottom-5 left-5 flex items-center gap-3 rounded-card border border-line bg-card px-4 py-3 shadow-[0_16px_40px_-16px_rgb(0_0_0/0.3)]">
                      {tile(bookHref ? CalendarCheck : Phone)}
                      <span className="pr-2">
                        <span className="block text-[12px] font-semibold uppercase tracking-[0.14em] text-muted">{bookHref ? "Book online" : "Call us"}</span>
                        <span className={`block text-[15px] font-semibold ${bookHref ? "" : "num"}`}>{bookHref ? "Any time, day or night" : b.phone}</span>
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </header>
          );

        if (L.hero === "centered")
          return (
            <div key={s.id}>
              <header className={`relative isolate overflow-hidden ${pic ? "text-white" : "bg-accent-tint text-ink"}`}>
                {pic && photo("absolute inset-0 -z-10 h-full w-full object-cover")}
                {pic && <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_center,rgb(0_0_0/0.38),rgb(0_0_0/0.68))]" />}
                <div className="sv-rise mx-auto flex min-h-[580px] max-w-4xl flex-col items-center justify-center px-5 py-28 text-center md:min-h-[min(80vh,760px)]">
                  {place &&
                    offPlace(
                      <span className={`flex items-center gap-3 text-[13px] font-medium uppercase tracking-[0.24em] ${pic ? "text-white/85" : "text-muted"}`}>
                        <span className={`h-px w-8 ${pic ? "bg-white/60" : "bg-accent"}`} />{place}<span className={`h-px w-8 ${pic ? "bg-white/60" : "bg-accent"}`} />
                      </span>,
                    )}
                  <h1 className="sv-h mt-6 text-[44px] leading-[1.04] sm:text-[64px] lg:text-[76px]">{title}</h1>
                  {sub && <p className={`mt-6 max-w-xl text-lg leading-relaxed sm:text-xl ${pic ? "text-white/85" : "text-muted"}`}>{sub}</p>}
                  <div className="mt-10 flex flex-wrap justify-center gap-3">{cta(main, "solid", { id: s.id, label: s.button, bookWith: s.bookWith })}{second(!!pic, main)}</div>
                </div>
              </header>
              {factsView("strip")}
            </div>
          );

        if (L.hero === "type")
          return (
            <header key={s.id} className={`${wrap} pt-14 sm:pt-20`}>
              <div className="sv-rise">
                <p className="flex items-center gap-3 text-[13px] font-medium uppercase tracking-[0.22em] text-muted"><span className="h-px w-10 bg-ink/40" />{place ?? b.name}</p>
                <h1 className="sv-h mt-7 max-w-[16ch] text-[48px] leading-[0.98] sm:text-[80px] lg:text-[100px]">{title}</h1>
                <div className="mt-10 grid items-end gap-8 md:grid-cols-[minmax(0,1fr)_auto]">
                  {sub ? <p className="max-w-xl text-lg leading-relaxed text-muted sm:text-xl">{sub}</p> : <span />}
                  <div className="flex flex-wrap gap-3">{cta(main, "solid", { id: s.id, label: s.button, bookWith: s.bookWith })}{second(false, main)}</div>
                </div>
              </div>
              {pic && <div className="sv-rise-2 mt-14 overflow-hidden rounded-card">{photo("aspect-[4/3] w-full object-cover sm:aspect-[21/9]")}</div>}
              <div className="mt-2">{factsView("line")}</div>
            </header>
          );

        if (L.hero === "band")
          return (
            <header key={s.id} className="relative isolate overflow-hidden bg-ink text-white">
              {pic && photo("absolute inset-y-0 right-0 -z-20 h-full w-full object-cover md:w-[58%]")}
              {pic && <div className="absolute inset-0 -z-10 bg-ink/75 md:bg-transparent md:bg-[linear-gradient(90deg,var(--ink)_0%,var(--ink)_42%,color-mix(in_srgb,var(--ink)_70%,transparent)_62%,color-mix(in_srgb,var(--ink)_15%,transparent)_100%)]" />}
              <div aria-hidden className="absolute -left-40 top-1/4 -z-10 h-[520px] w-[520px] rounded-full bg-accent opacity-25 blur-[120px]" />
              <div className={`${wrap} sv-rise flex min-h-[600px] flex-col justify-center py-28 md:min-h-[min(80vh,760px)]`}>
                <div>{chip(true)}</div>
                <h1 className="sv-h mt-7 max-w-[14ch] text-[46px] leading-[0.98] sm:text-[68px] lg:text-[84px]">{title}</h1>
                {sub && <p className="mt-6 max-w-lg text-lg leading-relaxed text-white/70 sm:text-xl">{sub}</p>}
                <div className="mt-10 flex flex-wrap gap-3">{cta(main, "solid", { id: s.id, label: s.button, bookWith: s.bookWith })}{second(true, main)}</div>
              </div>
              {factsView("band")}
            </header>
          );

        // photo: a full-width photo, words over a soft shade, the facts on a floating card.
        return (
          <div key={s.id}>
            <header className="relative isolate overflow-hidden bg-ink text-white">
              {pic ? photo("absolute inset-0 -z-10 h-full w-full object-cover") : <div className="absolute inset-0 -z-10 bg-accent" style={dots} />}
              {pic && <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgb(0_0_0/0.72)_0%,rgb(0_0_0/0.48)_45%,rgb(0_0_0/0.08)_100%)]" />}
              {pic && <div className="absolute inset-x-0 bottom-0 -z-10 h-1/2 bg-gradient-to-t from-black/55 to-transparent" />}
              <div className={`${wrap} sv-rise flex min-h-[620px] flex-col justify-center pb-32 pt-32 md:min-h-[min(88vh,820px)]`}>
                <div>{chip(true)}</div>
                <h1 className="sv-h mt-6 max-w-[15ch] text-[44px] leading-[1.02] sm:text-[64px] lg:text-[76px]">{title}</h1>
                {sub && <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/80 sm:text-xl">{sub}</p>}
                <div className="mt-10 flex flex-wrap gap-3">{cta(main, "solid", { id: s.id, label: s.button, bookWith: s.bookWith })}{second(true, main)}</div>
              </div>
            </header>
            {factsView("card")}
          </div>
        );
      }
      case "banner":
        return (
          <div key={s.id} className={`px-4 py-3 text-center text-sm font-medium ${s.tone === "amber" ? "bg-amber-50 text-amber-900" : s.tone === "neutral" ? "border-b border-line bg-card text-ink" : "bg-accent text-on-accent"}`}>
            {words(s.id, "text", s.text, "A special or a notice")}
          </div>
        );
      case "services": {
        const list = (catalog?.services ?? []).slice(0, previewOf(s) ? 6 : undefined);
        if (!list.length) return null;
        const groups = [...new Set(list.map((x) => x.category ?? ""))];
        const inGroup = (g: string) => list.filter((x) => (x.category ?? "") === g);
        const groupTitle = (g: string, cls: string) => g && groups.length > 1 && <h3 className={cls}>{g}</h3>;
        // Rows are numbered down the page, across groups.
        const number = new Map(groups.flatMap(inGroup).map((x, i) => [x.id, String(i + 1).padStart(2, "0")]));
        // A service with a page of its own opens it (the page has the booking button); the rest open booking.
        const svcPage = (id: string) => pageHref(s.pages?.[id]);
        const linkOr = (key: string, cls: string, inner: React.ReactNode) => {
          const page = svcPage(key);
          const href = page ?? serviceBook(key);
          if (edit) return <div key={key} className={cls}>{inner}{linking && <div className="col-span-full px-7 pb-5">{linkPick({ section: s.id, service: key }, s.pages?.[key])}</div>}</div>;
          return href ? <a key={key} href={href} {...(page ? {} : newTab(href))} className={cls}>{inner}</a> : <div key={key} className={cls}>{inner}</div>;
        };
        return frame(s, {
          id: "services",
          eyebrow: "Services",
          title: titleOf(s, "Services"),
          intro: introOf(s),
          children: (
            <>
              {L.services === "menu" ? (
                <div className={`mx-auto max-w-3xl space-y-12 ${L.cards === "raised" ? `${card} !translate-y-0 px-6 py-8 sm:px-12 sm:py-12` : ""}`}>
                  {groups.map((g) => (
                    <div key={g || "all"}>
                      {groupTitle(g, "mb-4 text-center text-[13px] font-semibold uppercase tracking-[0.18em] text-accent")}
                      <ul className="divide-y divide-line">
                        {inGroup(g).map((x) => (
                          <li key={x.id} className="py-5 first:pt-0 last:pb-0">
                            <div className="flex items-baseline gap-3">
                              {svcPage(x.id) && !edit ? <a href={svcPage(x.id)} className="sv-hf text-[19px] font-medium underline-offset-4 hover:underline">{x.name}</a> : ownBookingUrl(bp, x.id) && !edit ? <a href={ownBookingUrl(bp, x.id)} {...newTab(ownBookingUrl(bp, x.id))} className="sv-hf text-[19px] font-medium underline-offset-4 hover:underline">{x.name}</a> : <span className="sv-hf text-[19px] font-medium">{x.name}</span>}
                              <span aria-hidden className="flex-1 translate-y-[-5px] border-b border-dotted border-ink/25" />
                              <span className="shrink-0 text-[17px] font-semibold">{price(x)}</span>
                            </div>
                            <p className="mt-1.5 text-[14px] text-muted">{x.description && <>{x.description} · </>}<span className="num">{x.durationMin} min</span></p>
                            {linkPick({ section: s.id, service: x.id }, s.pages?.[x.id])}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : L.services === "rows" ? (
                <div className="space-y-12">
                  {groups.map((g) => (
                    <div key={g || "all"}>
                      {groupTitle(g, "mb-4 text-[13px] font-semibold uppercase tracking-[0.16em] text-muted")}
                      <div className="border-t border-ink/15">
                        {inGroup(g).map((x) =>
                          linkOr(
                            x.id,
                            "group grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-5 border-b border-ink/15 py-6 transition-colors hover:bg-ink/[0.025] sm:gap-x-8 sm:px-2",
                            <>
                              <span className="num text-[13px] text-faint">{number.get(x.id)}</span>
                              <div className="min-w-0">
                                <p className="sv-h text-[22px] leading-tight sm:text-[28px]">{x.name}</p>
                                {x.description && <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-muted">{x.description}</p>}
                              </div>
                              <div className="flex items-center gap-4 text-right">
                                <div>
                                  <p className="text-[17px] font-semibold">{price(x)}</p>
                                  <p className="num mt-0.5 text-[13px] text-muted">{x.durationMin} min</p>
                                </div>
                                {(serviceBook(x.id) || svcPage(x.id)) && <ArrowUpRight className="hidden h-5 w-5 text-muted transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-accent sm:block" />}
                              </div>
                            </>,
                          ),
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-10">
                  {groups.map((g) => (
                    <div key={g || "all"}>
                      {groupTitle(g, "mb-4 text-[13px] font-semibold uppercase tracking-[0.16em] text-muted")}
                      <div className={`grid gap-5 ${inGroup(g).length === 1 ? "max-w-md" : inGroup(g).length === 2 || inGroup(g).length === 4 ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3"}`}>
                        {inGroup(g).map((x) =>
                          linkOr(
                            x.id,
                            `group flex flex-col overflow-hidden ${card}`,
                            <>
                              {x.photo && photos[x.photo] ? (
                                <div className="overflow-hidden">
                                  {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL */}
                                  <img src={photos[x.photo]} alt={x.name} className="aspect-[16/10] w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]" />
                                </div>
                              ) : (
                                <div className="px-7 pt-7">{tile(siteIcon(x.name, x.description ?? ""))}</div>
                              )}
                              <div className="flex flex-1 flex-col p-7 pt-5">
                                <p className="text-[19px] font-semibold leading-snug tracking-[-0.01em]">{x.name}</p>
                                {x.description && <p className="mt-2 line-clamp-3 text-[15px] leading-relaxed text-muted">{x.description}</p>}
                                <div className="mt-auto flex items-center justify-between gap-3 pt-6 text-[14px]">
                                  <span className="flex items-center gap-3">
                                    {price(x) && <span className="text-[16px] font-semibold">{price(x)}</span>}
                                    <span className="flex items-center gap-1 text-muted"><Clock className="h-3.5 w-3.5" /> <span className="num">{x.durationMin} min</span></span>
                                  </span>
                                  {(serviceBook(x.id) || svcPage(x.id)) && <span className="flex items-center gap-1 font-semibold text-accent">{svcPage(x.id) ? "Learn more" : "Book"} <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" /></span>}
                                </div>
                              </div>
                            </>,
                          ),
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {bookHref && <div className={`mt-12 ${L.services === "menu" ? "text-center" : ""}`}>{cta("book")}</div>}
            </>
          ),
        });
      }
      case "team": {
        const people = catalog?.practitioners ?? [];
        if (!people.length) return null;
        /** A team member with a booking link of their own (their page on Jane App…) gets a Book button on their card. */
        const memberBook = (p: { id: string; name: string }, cls = "") => {
          const href = ownBookingUrl(bp, p.id);
          if (!href) return null;
          if (edit) return <span className={`mt-1.5 inline-flex items-center gap-1 text-[14px] font-semibold text-accent ${cls}`}>Book with {p.name}</span>;
          return (
            <a href={href} {...newTab(href)} className={`group/book mt-1.5 inline-flex items-center gap-1 text-[14px] font-semibold text-accent underline-offset-4 hover:underline ${cls}`}>
              Book with {p.name} <ArrowUpRight className="h-4 w-4 shrink-0 transition-transform group-hover/book:-translate-y-0.5 group-hover/book:translate-x-0.5" />
            </a>
          );
        };
        /** A team member with a page of their own: "More about …" on their card. */
        const memberPage = (p: { id: string; name: string }, cls = "") => {
          const href = pageHref(s.pages?.[p.id]);
          if (!href) return null;
          return (
            <a href={href} className={`group/more mt-1.5 inline-flex items-center gap-1 text-[14px] font-semibold text-ink/70 underline-offset-4 hover:text-ink hover:underline ${cls}`}>
              More about {p.name.split(/\s+/).filter((w) => !/^(dr|mr|mrs|ms)\.?$/i.test(w))[0] ?? p.name} <ArrowRight className="h-4 w-4 transition-transform group-hover/more:translate-x-0.5" />
            </a>
          );
        };
        const memberLinks = (p: { id: string; name: string }, cls = "") => (
          <span className={`flex flex-col ${cls.includes("justify-center") ? "items-center" : "items-start"}`}>
            {memberPage(p, cls)}
            {memberBook(p, cls)}
          </span>
        );
        return frame(s, {
          eyebrow: "Team",
          title: titleOf(s, "Our team"),
          intro: introOf(s),
          children:
            L.team === "round" ? (
              <div className="flex flex-wrap justify-center gap-x-12 gap-y-10">
                {people.map((p) => (
                  <div key={p.id} className="w-36 text-center sm:w-44">
                    {p.photo && photos[p.photo] ? (
                      // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                      <img src={photos[p.photo]} alt={p.name} className="mx-auto aspect-square w-full rounded-full object-cover shadow-[0_16px_40px_-20px_rgb(0_0_0/0.4)] ring-4 ring-card" />
                    ) : (
                      <div className="sv-hf mx-auto flex aspect-square w-full items-center justify-center rounded-full bg-accent-tint text-4xl text-accent ring-4 ring-card">{initials(p.name)}</div>
                    )}
                    <p className="sv-hf mt-4 text-[18px] font-medium">{p.name}</p>
                    {memberLinks(p, "justify-center")}
                  </div>
                ))}
              </div>
            ) : people.some((p) => !(p.photo && photos[p.photo])) ? (
              // Without everyone's photo, big empty portraits look unfinished: a neat card each.
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {people.map((p) => (
                  <div key={p.id} className={`flex items-center gap-5 ${card} !translate-y-0 p-5`}>
                    {p.photo && photos[p.photo] ? (
                      // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                      <img src={photos[p.photo]} alt={p.name} className="h-16 w-16 shrink-0 rounded-full object-cover" />
                    ) : (
                      <span className="sv-hf flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-accent-tint text-xl text-accent">{initials(p.name)}</span>
                    )}
                    <div className="min-w-0">
                      <p className="text-[17px] font-semibold tracking-[-0.01em]">{p.name}</p>
                      {memberLinks(p)}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
                {people.map((p) => (
                  <div key={p.id} className="group">
                    <div className="overflow-hidden rounded-card bg-accent-tint">
                      {p.photo && photos[p.photo] ? (
                        // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                        <img src={photos[p.photo]} alt={p.name} className="aspect-[4/5] w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]" />
                      ) : (
                        <div className="sv-hf flex aspect-[4/5] w-full items-center justify-center text-5xl text-accent">{initials(p.name)}</div>
                      )}
                    </div>
                    <p className="mt-4 text-[17px] font-semibold tracking-[-0.01em]">{p.name}</p>
                    {memberLinks(p)}
                  </div>
                ))}
              </div>
            ),
        });
      }
      case "about": {
        const pic = img(s.image);
        // With a page of its own, the first paragraph here (the whole story there).
        const story = previewOf(s) && !edit ? (s.text.split(/\n\s*\n/)[0] ?? s.text) : s.text;
        const text = <p className="whitespace-pre-line text-[17px] leading-[1.75] text-ink/75 sm:text-[19px]">{words(s.id, "text", story, "Tell people about your business", true)}</p>;
        if (!pic) return frame(s, { eyebrow: "About", title: titleOf(s, "About us"), children: <div className="max-w-3xl">{text}</div> });
        return frame(s, {
          eyebrow: "About",
          title: titleOf(s, "About us"),
          head: "none",
          children: (
            <div className={`grid items-center gap-12 lg:gap-20 ${aboutCols(s.imageSize, !!L.alternate)}`}>
              <div className={L.alternate ? "md:order-2" : ""}>
                <Head eyebrow={ey("About")} title={titleOf(s, "About us")} heading={L.heading === "center" || L.heading === "split" ? "left" : L.heading} />
                <div className="mt-6">{text}</div>
                {(bookHref || contact) && <div className="mt-9">{cta(bookHref ? "book" : "contact", "solid")}</div>}
              </div>
              <div className="relative">
                {L.cards === "raised" && <div aria-hidden className={`absolute -bottom-5 h-full w-full rounded-card bg-accent-tint ${L.alternate ? "-left-5" : "-right-5"}`} />}
                {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL */}
                <img src={pic} alt={photoAlt(s.image?.name, `${s.title ?? "About"} ${b.name}`)} className={`relative w-full rounded-card object-cover ${s.imageSize === "small" ? "mx-auto aspect-square max-w-sm" : "aspect-[4/5] sm:aspect-[5/4]"}`} />
              </div>
            </div>
          ),
        });
      }
      case "gallery": {
        const pics = s.images.slice(0, previewOf(s) ? 7 : undefined).map((im, i) => ({ url: img(im), alt: photoAlt(im.name, `${s.title ?? "Our work"} at ${b.name}, photo ${i + 1}`) })).filter((x): x is { url: string; alt: string } => !!x.url);
        if (editor)
          // Click to edit: every photo with a button to take it off, and a tile to add more.
          return frame(s, {
            eyebrow: "Gallery",
            title: titleOf(s, "Our work"),
            children: (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
                {s.images.map((im, i) => (
                  <div key={`${im.path}:${i}`} className="group/pic relative aspect-[4/5] overflow-hidden rounded-card bg-accent-tint">
                    {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL or a local preview */}
                    {img(im) ? <img src={img(im)} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center p-3 text-center text-[13px] text-muted">{im.name}</span>}
                    {isStockPath(im.path) && <StockTag className="absolute bottom-2 left-2" />}
                    <button type="button" data-comment-ui onClick={(e) => { e.stopPropagation(); editor.op(s.id, { op: "removePhoto", index: i }); }} aria-label={`Take photo ${i + 1} off`} className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-[#1d2427]/85 text-white opacity-0 shadow transition-opacity group-hover/pic:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ))}
                {s.images.length < 24 && (
                  <button type="button" data-comment-ui onClick={(e) => { e.stopPropagation(); editor.media({ section: s.id, kind: "gallery" }); }} className="flex aspect-[4/5] flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed border-ink/20 text-[15px] font-semibold text-muted transition-colors hover:border-[#0f6f7c] hover:text-[#0f6f7c]">
                    <Plus className="h-5 w-5" /> Add photos
                  </button>
                )}
              </div>
            ),
          });
        if (!pics.length) return null;
        const shot = (p: { url: string; alt: string }, i: number, cls: string) => (
          <div key={i} className={`group overflow-hidden rounded-card ${cls}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL */}
            <img src={p.url} alt={p.alt} loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.05]" />
          </div>
        );
        return frame(s, {
          eyebrow: "Gallery",
          title: titleOf(s, "Our work"),
          children:
            pics.length >= 5 ? (
              // A large first photo with the rest around it.
              <div className="grid auto-rows-[160px] grid-cols-2 gap-3 sm:auto-rows-[220px] md:grid-cols-4 md:gap-4">
                {pics.slice(0, 7).map((p, i) => shot(p, i, i === 0 ? "col-span-2 row-span-2" : ""))}
              </div>
            ) : pics.length === 4 ? (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">{pics.map((p, i) => shot(p, i, `aspect-[4/5] ${i % 2 ? "md:mt-10" : ""}`))}</div>
            ) : (
              <div className={`grid gap-3 md:gap-4 ${pics.length === 1 ? "" : pics.length === 2 ? "grid-cols-2" : "grid-cols-2 md:grid-cols-3"}`}>
                {pics.map((p, i) => shot(p, i, pics.length === 1 ? "aspect-[21/9]" : pics.length === 3 && i === 0 ? "col-span-2 aspect-[4/3] md:col-span-1 md:aspect-[4/5]" : "aspect-[4/5]"))}
              </div>
            ),
        });
      }
      case "features": {
        // Kept with their place in the list, so an item's link and words stay with it.
        const items = s.items.map((x, n) => ({ ...x, n })).filter((x) => edit || x.title.trim() || x.text.trim()).slice(0, previewOf(s) ? 3 : undefined);
        // A section with words but no points (where the business works) shows just its title and line.
        if (!items.length && !s.intro?.trim() && !editor) return null;
        const fallback = s.questions ? "Questions people ask" : s.numbered ? "How it works" : "What to expect";
        const eyebrow = EYEBROW[s.id] ?? (s.questions ? "FAQ" : s.numbered ? "The process" : "Why us");
        const t = (_i: number, x: { title: string; n: number }, ph: string) => words(s.id, `item.${x.n}.title`, x.title, ph);
        const d = (_i: number, x: { text: string; n: number }, ph: string) => words(s.id, `item.${x.n}.text`, x.text, ph, true);
        /** "Read more" to the card's own page. */
        const more = (x: { page?: string; title: string }, cls = "mt-4") => {
          const href = pageHref(x.page);
          return href ? <a href={href} className={`group/more ${cls} inline-flex items-center gap-1 text-[14px] font-semibold text-accent`} aria-label={`Read more about ${x.title}`}>Read more <ArrowRight className="h-4 w-4 transition-transform group-hover/more:translate-x-0.5" /></a> : null;
        };
        if (!items.length && !editor)
          return frame(s, {
            eyebrow,
            title: titleOf(s, fallback),
            intro: introOf(s),
            children: city ? (
              <span className={`inline-flex items-center gap-3 ${L.cards === "open" ? "" : `${card} !translate-y-0 px-5 py-4`}`}>
                {tile(MapPin)}
                <span>
                  <span className="block text-[12px] font-semibold uppercase tracking-[0.14em] text-muted">Based in</span>
                  <span className="block text-[17px] font-semibold">{city}</span>
                </span>
              </span>
            ) : null,
          });
        if (s.layout === "list" && !s.questions)
          // A price list (or hours): the title and a small line on the left, its price on the right.
          return frame(s, {
            eyebrow: EYEBROW[s.id] ?? "Prices",
            title: titleOf(s, "Fees"),
            intro: introOf(s),
            children: (
              <div className="mx-auto max-w-3xl">
                <ul className="divide-y divide-line border-y border-line">
                  {items.map((x, i) => (
                    <li key={x.n} className="flex items-baseline justify-between gap-6 py-4">
                      <span className="min-w-0">
                        <span className="block text-[17px] font-semibold tracking-[-0.01em]">{t(i, x, "What it is")}</span>
                        {(x.text.trim() || edit) && <span className="mt-0.5 block text-[15px] text-muted">{d(i, x, "A short line (optional)")}</span>}
                      </span>
                      {(x.price || edit) && <span className="num shrink-0 whitespace-nowrap text-[17px] font-semibold">{edit ? words(s.id, `item.${x.n}.price`, x.price, "Price") : x.price}</span>}
                    </li>
                  ))}
                </ul>
                {addItem(s, s.items.length, "Add a line", "mt-4")}
              </div>
            ),
          });
        if (s.questions)
          return frame(s, {
            eyebrow,
            title: titleOf(s, fallback),
            head: "none",
            children: (
              <div className="grid gap-12 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20">
                <div>
                  <Head eyebrow={ey(eyebrow)} title={titleOf(s, fallback)} intro={introOf(s)} heading={L.heading === "center" || L.heading === "split" ? "left" : L.heading} />
                  {contact && (
                    <p className="mt-8 text-[15px] text-muted">
                      Something else on your mind?{" "}
                      <a href="#contact" className="font-semibold text-accent underline-offset-4 hover:underline">{quote ? "Ask us" : "Get in touch"}</a>
                    </p>
                  )}
                </div>
                <div className="border-t border-ink/15">
                  {items.map((x, i) =>
                    edit ? (
                      itemBox(s, x.n, items.length, "question", (
                        <div key={i} className="border-b border-ink/15 py-6">
                          <p className="text-[18px] font-semibold">{t(i, x, "A question")}</p>
                          <div className="mt-2 text-[16px] leading-relaxed text-muted">{d(i, x, "The answer")}</div>
                        </div>
                      ))
                    ) : (
                      <details key={i} className="group border-b border-ink/15" {...(i === 0 ? { open: true } : {})}>
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-6 text-[18px] font-semibold tracking-[-0.01em] [&::-webkit-details-marker]:hidden">
                          {x.title}
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line transition-transform duration-300 group-open:rotate-45 group-open:border-accent group-open:text-accent"><Plus className="h-4 w-4" /></span>
                        </summary>
                        <p className="-mt-1 max-w-2xl pb-6 pr-12 text-[16px] leading-relaxed text-muted">{x.text}</p>
                      </details>
                    ),
                  )}
                  {addItem(s, s.items.length, "Add a question", "mt-5 w-full")}
                </div>
              </div>
            ),
          });
        // A services page: one per row, the photo and the words side by side, alternating, with the points numbered.
        if (s.layout === "rows" && !previewOf(s))
          return frame(s, {
            eyebrow,
            title: titleOf(s, "Our services"),
            intro: introOf(s),
            children: (
              <div className="space-y-16 md:space-y-24">
                {items.map((x, i) => {
                  const url = img(x.image);
                  return itemBox(s, x.n, items.length, "card", (
                    <div key={i} className={`grid items-center gap-8 md:gap-14 ${url ? "md:grid-cols-2" : ""}`}>
                      {url && (
                        // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                        <img src={url} alt={photoAlt(x.image?.name, x.title)} className={`aspect-[4/3] w-full rounded-card object-cover ${i % 2 ? "md:order-2" : ""}`} />
                      )}
                      <div className="min-w-0">
                        <p className="sv-h text-[26px] leading-tight tracking-[-0.02em] sm:text-[32px]">{t(i, x, "A service")}</p>
                        <div className="mt-4 text-[16px] leading-relaxed text-muted">{d(i, x, "What it is and who it's for")}</div>
                        {!!x.points?.length && (
                          <ol className="mt-6 space-y-3">
                            {x.points.map((p, k) => (
                              <li key={k} className="flex gap-3 text-[15px] leading-snug">
                                <span className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-tint text-[12px] font-semibold text-accent">{k + 1}</span>
                                <span className="pt-0.5">{p}</span>
                              </li>
                            ))}
                          </ol>
                        )}
                        {more(x, "mt-6")}
                        {linkPick({ section: s.id, item: x.n }, x.page)}
                      </div>
                    </div>
                  ), { media: true, link: { section: s.id, item: x.n, current: x.page } });
                })}
                {addItem(s, s.items.length, "Add a service")}
              </div>
            ),
          });
        if (s.numbered)
          return frame(s, {
            eyebrow,
            title: titleOf(s, fallback),
            intro: introOf(s),
            children: (
              <ol className={`grid gap-10 ${items.length >= 4 ? "sm:grid-cols-2 lg:grid-cols-4" : items.length === 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
                {items.map((x, i) => itemBox(s, x.n, items.length, "step", (
                  <li key={i} className="relative">
                    <div className="flex items-center gap-4">
                      <span className={`sv-h flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-[22px] ${dark ? "bg-accent text-on-accent" : "bg-accent-tint text-accent"}`}>{i + 1}</span>
                      {i < items.length - 1 && <span aria-hidden className="hidden h-px flex-1 bg-gradient-to-r from-accent/50 to-transparent md:block" />}
                    </div>
                    <p className="mt-6 text-[20px] font-semibold tracking-[-0.015em]">{t(i, x, "A step")}</p>
                    <div className="mt-2 text-[16px] leading-relaxed text-muted">{d(i, x, "What happens")}</div>
                  </li>
                )))}
                {addItem(s, s.items.length, "Add a step")}
              </ol>
            ),
          });
        // Many short points (reasons people come): a compact list; a few: full cards.
        const many = items.length >= 5;
        return frame(s, {
          eyebrow,
          title: titleOf(s, fallback),
          intro: introOf(s),
          children: many ? (
            <div className="grid gap-x-10 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((x, i) => {
                const url = img(x.image);
                return itemBox(s, x.n, items.length, "card", (
                  <div key={i} className="flex gap-4 border-t border-ink/10 py-6">
                    {url ? (
                      // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                      <img src={url} alt={photoAlt(x.image?.name, x.title)} className="mt-1 h-14 w-14 shrink-0 rounded-[calc(var(--card-radius)*0.6)] object-cover" />
                    ) : (
                      cardMedia(x, "bare")
                    )}
                    <div className="min-w-0">
                      <p className="text-[17px] font-semibold tracking-[-0.01em]">{t(i, x, "A point")}</p>
                      <div className="mt-1.5 text-[15px] leading-relaxed text-muted">{d(i, x, "A sentence about it")}</div>
                      {more(x, "mt-2")}
                      {linkPick({ section: s.id, item: x.n }, x.page)}
                    </div>
                  </div>
                ), { media: true, link: { section: s.id, item: x.n, current: x.page } });
              })}
              {addItem(s, s.items.length, "Add a card", "mt-4")}
            </div>
          ) : (
            <div className={`grid gap-5 ${items.length >= 3 ? "md:grid-cols-3" : "md:grid-cols-2"} ${items.length === 4 ? "lg:grid-cols-4" : ""}`}>
              {items.map((x, i) => itemBox(s, x.n, items.length, "card", (
                <div key={i} className={`${card} ${pad} flex h-full flex-col`}>
                  {cardMedia(x, "tile")}
                  <p className="mt-6 text-[19px] font-semibold tracking-[-0.015em]">{t(i, x, "A point")}</p>
                  <div className="mt-2 text-[15px] leading-relaxed text-muted">{d(i, x, "A sentence about it")}</div>
                  {more(x, "mt-auto pt-4")}
                  {linkPick({ section: s.id, item: x.n }, x.page)}
                </div>
              ), { media: true, link: { section: s.id, item: x.n, current: x.page } }))}
              {addItem(s, s.items.length, "Add a card")}
            </div>
          ),
        });
      }
      case "work": {
        const fallback = "Recent work";
        const cols = (n: number) => (n >= 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2");
        const cardCls = `${card} !translate-y-0 group flex flex-col overflow-hidden ${L.cards === "open" ? "!border-t-0" : ""}`;
        if (edit) {
          // Editing in place: every card shows its whole story, click-to-type.
          if (!s.items.length && !editor) return null;
          return frame(s, {
            eyebrow: "Recent work",
            title: titleOf(s, fallback),
            intro: introOf(s),
            children: (
              <>
              <div className={`grid gap-5 ${cols(s.items.length)}`}>
                {s.items.map((x, i) => {
                  const url = img(x.image);
                  return itemBox(s, i, s.items.length, "piece of work", (
                    <div key={i} className={`${cardCls} h-full`}>
                      {url ? (
                        // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                        <img src={url} alt="" className={`aspect-[4/3] w-full object-cover ${L.cards === "open" ? "rounded-card" : ""}`} />
                      ) : (
                        <span aria-hidden className="block aspect-[4/3] w-full bg-accent-tint" />
                      )}
                      <div className={L.cards === "open" ? "pt-5" : "p-6"}>
                        <p className="sv-hf text-[19px] leading-snug">{words(s.id, `item.${i}.title`, x.title, "What you did")}</p>
                        <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-muted">{words(s.id, `item.${i}.text`, x.text, "The story: what the client needed and how it went", true)}</p>
                        {linkPick({ section: s.id, item: i }, x.page, "Own page")}
                      </div>
                    </div>
                  ), { media: true, link: { section: s.id, item: i, current: x.page } });
                })}
                {addItem(s, s.items.length, "Add a piece of work", "min-h-[200px]")}
              </div>
              {linkPick({ section: s.id }, s.page, "Page with all the work")}
              </>
            ),
          });
        }
        const items = s.items
          .filter((x) => x.title.trim() || x.text.trim() || img(x.image))
          .slice(0, previewOf(s) ? 3 : undefined)
          .map((x, i) => ({ title: x.title, text: x.text, url: img(x.image), alt: photoAlt(x.image?.name, `${x.title || fallback} by ${b.name}, photo ${i + 1}`), ...(pageHref(x.page) ? { href: pageHref(x.page) } : {}) }));
        if (!items.length) return null;
        // On the page with all the work, its own "See all" link isn't needed.
        const all = s.page !== pageId ? pageHref(s.page) : undefined;
        return frame(s, {
          eyebrow: "Recent work",
          title: titleOf(s, fallback),
          intro: introOf(s),
          children: (
            <>
              <WorkGrid items={items} cardClass={cardCls} open={L.cards === "open"} />
              {all && (
                <div className="mt-10">
                  <a href={all} className={`btn ${BTN} border border-line bg-card text-ink hover:border-ink/40`}>See all our work <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" /></a>
                </div>
              )}
            </>
          ),
        });
      }
      case "cta": {
        const pic = img(s.image);
        const inset = L.cards === "raised";
        // On a photo or a dark ground the main button keeps the accent; on the accent it turns white.
        const onAccent = !pic && inset;
        const button = cta(s.cta, onAccent ? "light" : "solid", { id: s.id, label: s.button, bookWith: s.bookWith });
        if (!button && !edit) return null;
        const title = edit ? words(s.id, "title", s.title ?? "Ready when you are", "Title") : (s.title ?? "Ready when you are");
        const text = s.text || edit ? words(s.id, "text", s.text, "A line under the title (optional)") : null;
        const inner = (
          <div className={`relative isolate overflow-hidden ${inset ? "rounded-[calc(var(--card-radius)*1.4)]" : ""} ${pic ? "bg-ink text-white" : onAccent ? "bg-accent text-on-accent" : "bg-ink text-white"}`}>
            {pic && (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL */}
                <img src={pic} alt="" className="absolute inset-0 -z-10 h-full w-full object-cover" />
                <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgb(0_0_0/0.78),rgb(0_0_0/0.45))]" />
              </>
            )}
            {!pic && <div aria-hidden className={`absolute -right-32 -top-32 -z-10 h-96 w-96 rounded-full blur-[100px] ${onAccent ? "bg-white/20" : "bg-accent/40"}`} />}
            <div className={`${inset ? "px-7 py-14 sm:px-16 sm:py-20" : `${wrap} py-20 sm:py-28`} flex flex-col items-start justify-between gap-8 md:flex-row md:items-center`}>
              <div className="max-w-2xl">
                <h2 className="sv-h text-[34px] leading-[1.05] sm:text-[48px]">{title}</h2>
                {text && <p className="mt-4 max-w-xl text-lg opacity-80">{text}</p>}
              </div>
              <div className="flex shrink-0 flex-wrap gap-3">{button}</div>
            </div>
          </div>
        );
        return <section key={s.id} className={inset ? `${wrap} py-12 sm:py-16` : ""}>{inner}</section>;
      }
      case "reviews": {
        const quotes = s.quotes.slice(0, previewOf(s) ? 3 : undefined);
        const one = quotes.length === 1;
        return frame(s, {
          id: anchorOf.get(s.id),
          eyebrow: "Reviews",
          title: titleOf(s, "What clients say"),
          children: (
            <>
              <div className={one ? "mx-auto max-w-3xl" : `grid gap-5 ${quotes.length === 2 ? "md:grid-cols-2" : "md:grid-cols-3"}`}>
                {quotes.map((q, i) => itemBox(s, i, quotes.length, "review", (
                  <figure key={i} className={`flex h-full flex-col ${one ? "items-center text-center" : `${card} !translate-y-0 ${pad}`}`}>
                    <Quote aria-hidden className={`${one ? "h-10 w-10" : "h-8 w-8"} rotate-180 fill-accent/15 text-accent`} strokeWidth={1.5} />
                    <blockquote className={`sv-hf mt-5 leading-relaxed ${one ? "text-[24px] sm:text-[30px]" : "text-[17px]"}`}>{words(s.id, `quote.${i}.text`, q.text, "What they said", true)}</blockquote>
                    <figcaption className={`mt-auto flex items-center gap-3 pt-7 text-[15px] font-semibold ${one ? "justify-center" : ""}`}>
                      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent-tint text-[13px] font-semibold text-accent">{initials(q.name || "?")}</span>
                      {words(s.id, `quote.${i}.name`, q.name, "Their name")}
                    </figcaption>
                  </figure>
                )))}
              </div>
              {addItem(s, quotes.length, "Add a review", "mt-5 w-full")}
              {s.link && b.reviewUrl && (
                <a href={b.reviewUrl} target="_blank" rel="noopener noreferrer" className={`group mt-10 inline-flex items-center gap-1.5 text-[15px] font-semibold text-accent ${one ? "w-full justify-center" : ""}`}>
                  Read more reviews <ArrowUpRight className="h-4 w-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </a>
              )}
            </>
          ),
        });
      }
      case "hours":
        return frame(s, {
          id: "visit",
          eyebrow: "Visit",
          title: titleOf(s, "Visit us"),
          children: (
            <div className={hours ? "grid gap-5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]" : ""}>
              {/* With no opening hours to show, the card spans the row: where to find them on the left, the buttons on the right. */}
              <div className={`${card} !translate-y-0 flex flex-col ${hours ? "" : "md:flex-row md:items-end md:justify-between md:gap-10"} ${pad}`}>
                <div>
                {tile(b.address ? MapPin : bookHref ? CalendarCheck : Phone)}
                <p className="sv-hf mt-6 whitespace-pre-line text-[22px] leading-snug sm:text-[26px]">{b.address ?? (bookHref ? "Book a time online" : phoneHref ? "Call to book a time" : "Get in touch")}</p>
                {!b.address && bookHref && <p className="mt-2 text-[16px] text-muted">Pick a time that suits you, any time of day.</p>}
                {phoneHref && <a href={phoneHref} className="num mt-4 inline-flex items-center gap-2 text-[17px] font-semibold hover:text-accent"><Phone className="h-4 w-4" /> {b.phone}</a>}
                </div>
                <div className={`flex flex-wrap gap-3 pt-8 ${hours ? "mt-auto" : "md:shrink-0 md:pt-0"}`}>
                  {bookHref && cta("book")}
                  {mapsHref && <a href={mapsHref} target="_blank" rel="noopener noreferrer" className={`btn ${BTN} border border-line bg-card text-ink hover:border-ink/40`}><MapPin className="h-4 w-4" /> Directions</a>}
                </div>
              </div>
              {hours && (
                <div className={`${card} !translate-y-0 ${pad}`}>
                  <p className="flex items-center gap-2.5 text-[13px] font-semibold uppercase tracking-[0.16em] text-muted"><Clock className="h-4 w-4 text-accent" /> Opening hours</p>
                  <dl className="mt-4 divide-y divide-line text-[15px]">
                    {DAYS.map(([d, label]) => (
                      <div key={d} className="flex h-12 items-center justify-between gap-4">
                        <dt className={dayText(d) ? "font-medium" : "text-muted"}>{label}</dt>
                        <dd className={`num ${dayText(d) ? "font-semibold" : "text-muted"}`}>{dayText(d) ?? "Closed"}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </div>
          ),
        });
      case "contact":
        return contact
          ? frame(s, {
              id: "contact",
              eyebrow: "Contact",
              title: titleOf(s, "Get in touch"),
              head: "none",
              children: (
                <div className="grid gap-12 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20">
                  <div>
                    <Head eyebrow={ey("Contact")} title={titleOf(s, "Get in touch")} intro={introOf(s)} heading={L.heading === "center" || L.heading === "split" ? "left" : L.heading} />
                    <div className="mt-10 space-y-5">
                      {phoneHref && (
                        <a href={phoneHref} className="flex items-center gap-4 hover:opacity-80">
                          {tile(Phone)}
                          <span><span className="block text-[12px] font-semibold uppercase tracking-[0.14em] text-muted">Call</span><span className="num block text-[17px] font-semibold">{b.phone}</span></span>
                        </a>
                      )}
                      {b.address && mapsHref && (
                        <a href={mapsHref} target="_blank" rel="noopener noreferrer" className="flex items-center gap-4 hover:opacity-80">
                          {tile(MapPin)}
                          <span><span className="block text-[12px] font-semibold uppercase tracking-[0.14em] text-muted">Find us</span><span className="block whitespace-pre-line text-[17px] font-semibold">{b.address}</span></span>
                        </a>
                      )}
                      {openDays && (
                        <div className="flex items-center gap-4">
                          {tile(Clock)}
                          <span><span className="block text-[12px] font-semibold uppercase tracking-[0.14em] text-muted">Open</span><span className="block text-[17px] font-semibold">{openDays}</span></span>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="sv-form">
                    <ContactForm action={contact} textConsent={textConsent} optIn={bp.site?.contact && marketingConsentField(bp.tables.find((t) => t.id === bp.site!.contact!.table)) ? `Send me news and offers from ${b.name}` : undefined} pageId={pageId} services={[...new Set((catalog?.services ?? []).map((x) => x.name).filter(Boolean))]} />
                  </div>
                </div>
              ),
            })
          : null;
      case "custom": {
        const c = code?.[s.component];
        if (!c) return null;
        return (
          <section key={s.id} id={s.id.slice(4)}>
            <SiteFrame
              componentId={s.component}
              title={c.label}
              compiled={c.compiled}
              css={c.css}
              library={c.library}
              props={s.props ?? {}}
              site={siteData(bp, catalog, photos, { booking: !!bookHref, contact: !!contact, currency, images: s.images, lists, content: s.content, slots: s.slots, order: s.order })}
              theme={bp.theme}
              style={bp.site?.style}
              fonts={s.fonts}
              bookHref={bookHref}
              contact={contact}
              preview={!!edit}
              fullPage={fullPage}
              snapshot={snapshots?.[s.id]}
              photos={photos}
              pageId={pageId}
              sitePage={sitePage}
              capture={capture?.keys[s.id] ? (html) => void capture.save(s.id, capture.keys[s.id], html) : undefined}
              pick={pick ? (p) => pick(s.id, p) : undefined}
              editText={edit ? (k, v) => edit(s.id, `content.${k}`, v) : undefined}
              editPhoto={editor ? (k) => editor.media({ section: s.id, kind: "slot", slot: k }) : undefined}
              editItems={edit ? (k, order) => edit(s.id, `order.${k}`, order.join(",")) : undefined}
            />
          </section>
        );
      }
    }
  };

  // The site wears its own theme wherever it shows, the app's editor included (the app itself keeps
  // Tailor Waves' look, so the theme can't come from the page around it).
  // Website › Style sits on top of the theme, so a colour or font saved there shows here too.
  const vars: Record<string, string> = siteThemeVars(bp.theme, bp.site?.style);
  if (vars["--font-body"] && !vars["--font-heading"]) vars["--font-heading"] = vars["--font-body"];
  const [hw, ht] = HEADING[bp.site?.style?.headingFont ?? bp.theme?.headingFont ?? bp.theme?.font ?? ""] ?? [600, "-0.03em"];
  vars["--sv-hw"] = String(hw);
  vars["--sv-ht"] = ht;
  // Round corners get round buttons, unless Website › Style picks a button shape.
  if (bp.site?.style?.buttons && vars["--button-radius"]) vars["--sv-br"] = vars["--button-radius"];
  else if ((bp.theme?.radius ?? 0) >= 14) vars["--sv-br"] = "999px";
  const fonts = [themeFontsHref(bp.theme), ...siteStyleFonts(bp.site?.style).map((f) => `https://fonts.googleapis.com/css2?family=${f.replace(/ /g, "+")}:wght@400;500;600;700&display=swap`)].filter((h): h is string => !!h);
  const first = sections[0];
  const nav = L.nav === "float" && first?.type !== "hero" ? "bar" : L.nav;
  const mainHref = bookHref ?? (contact ? "#contact" : phoneHref);
  // Phones: the main button and a call button stay at the bottom of the screen.
  const dock = !bare && !edit && !!mainHref;
  return (
    <div className="site-plain sv min-h-screen bg-ground text-ink antialiased" style={{ ...vars, ...(vars["--font-body"] ? { fontFamily: "var(--font-body)" } : {}) } as React.CSSProperties}>
      {fonts.map((h) => <link key={h} rel="stylesheet" href={h} />)}
      {!bare && (() => {
        const name = (cls: string) => (homeHref ? <a href={homeHref} className={`truncate ${cls}`}>{b.name}</a> : <span className={`truncate ${cls}`}>{b.name}</span>);
        const brand = (onDark: boolean, cls = "") =>
          wide ? (
            <span className={`flex min-w-0 items-center ${cls}`}>
              {homeHref ? <a href={homeHref} className="flex min-w-0">{logoPic(`${logoSize[2]} w-auto max-w-[200px] object-contain sm:max-w-[240px]`, b.name)}</a> : logoPic(`${logoSize[2]} w-auto max-w-[200px] object-contain sm:max-w-[240px]`, b.name)}
            </span>
          ) : (
            <span className={`flex min-w-0 items-center gap-3 ${cls}`}>
              {(b.logo || L.hero !== "type") && logo(`${logoSize[0]} text-[13px]`)}
              {name(`sv-hf text-[17px] font-semibold tracking-[-0.01em] ${onDark ? "text-white" : ""}`)}
            </span>
          );
        const navLinks = (cls: string) =>
          (navItems.length > 1 || menu.length > 0) && (
            <span className={`hidden items-center gap-1 lg:flex ${cls}`}>
              {navItems.map((x) => (
                <a key={x.key} href={x.href} aria-current={x.current ? "page" : undefined} className={`whitespace-nowrap rounded-full px-3.5 py-2 text-[14px] font-medium transition hover:bg-current/[0.06] hover:opacity-100 ${x.current ? "opacity-100 underline decoration-2 underline-offset-[6px]" : "opacity-75"}`}>{x.label}</a>
              ))}
            </span>
          );
        // Phones: the website's pages behind a menu button (the jumps within a page aren't needed there).
        const phoneMenu = (onDark: boolean) =>
          menu.length > 0 && (
            <details key={pageId ?? "home"} className="relative lg:hidden">
              <summary aria-label="Menu" className={`flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-full transition [&::-webkit-details-marker]:hidden ${onDark ? "text-white/80 hover:text-white" : "text-muted hover:text-ink"}`}>
                <Menu className="h-5 w-5" />
              </summary>
              <span className="absolute right-0 top-12 z-50 flex min-w-[12rem] flex-col rounded-card border border-line bg-card p-1.5 text-ink shadow-[0_16px_40px_-16px_rgb(0_0_0/0.35)]">
                {[...(homeHref && pageId ? [{ key: "home", href: homeHref, label: "Home" }] : []), ...menu].map((x) => (
                  <a key={x.key} href={x.href} className="rounded-md px-3 py-2 text-[15px] font-medium hover:bg-ink/[0.05]">{x.label}</a>
                ))}
              </span>
            </details>
          );
        const phone = (onDark: boolean) =>
          phoneHref && (
            <a href={phoneHref} aria-label={`Call ${b.phone}`} className={`flex h-10 items-center gap-2 rounded-full px-3 text-[14px] font-medium transition ${onDark ? "text-white/80 hover:text-white" : "text-muted hover:text-ink"}`}>
              <Phone className="h-4 w-4" /><span className="num hidden xl:inline">{b.phone}</span>
            </a>
          );
        const main = mainHref && mainHref !== phoneHref ? <a href={mainHref} {...newTab(mainHref)} className="btn-primary sv-btn h-10 whitespace-nowrap px-5 text-[14px] font-semibold">{mainLabel}</a> : null;
        if (nav === "float")
          return (
            <div data-site-section="nav" className="sticky top-0 z-40 h-0">
              <div className={`${wrap} pt-4`}>
                <nav className="flex h-16 items-center gap-3 rounded-full bg-card/90 pl-3 pr-2.5 text-ink shadow-[0_8px_32px_-12px_rgb(0_0_0/0.35)] ring-1 ring-black/5 backdrop-blur-xl">
                  {brand(false)}
                  {navLinks("ml-auto")}
                  <span className={`flex items-center gap-1.5 ${navItems.length > 1 || menu.length ? "lg:ml-2" : ""} ml-auto`}>{phone(false)}{phoneMenu(false)}{main}</span>
                </nav>
              </div>
            </div>
          );
        // Equal side columns that can shrink, so the links never run under the centred logo (the editor shows the page narrower than the window).
        if (nav === "center")
          return (
            <nav data-site-section="nav" className="sticky top-0 z-40 border-b border-line bg-ground/85 backdrop-blur-xl">
              <div className={`${wrap} grid h-[72px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3`}>
                <span className="flex min-w-0 items-center overflow-hidden">{navItems.length > 1 || menu.length ? <>{navLinks("-ml-3.5")}<span className="lg:hidden">{phone(false)}</span></> : phone(false)}</span>
                {brand(false, "justify-center")}
                <span className="flex items-center justify-end gap-1.5">{(navItems.length > 1 || menu.length > 0) && <span className="hidden lg:inline">{phone(false)}</span>}{phoneMenu(false)}{main}</span>
              </div>
            </nav>
          );
        const onDark = nav === "dark";
        return (
          <nav data-site-section="nav" className={`sticky top-0 z-40 ${onDark ? "border-b border-white/10 bg-ink/90 text-white backdrop-blur-xl" : "border-b border-line bg-ground/85 backdrop-blur-xl"}`}>
            <div className={`${wrap} flex h-[72px] items-center gap-3`}>
              {brand(onDark)}
              {navLinks("ml-auto")}
              <span className="ml-auto flex items-center gap-1.5 lg:ml-3">{phone(onDark)}{phoneMenu(onDark)}{main}</span>
            </div>
          </nav>
        );
      })()}

      {all.map((s, i) => {
        // Marked so the editor's comment mode knows which section a click was in.
        const mark = { "data-site-section": s.id, "data-site-section-type": s.type, ...(s.type === "custom" ? { "data-site-component": s.component } : {}) };
        if (!editor) {
          const el = s.hidden ? null : section(s);
          return el && <div key={s.id} {...mark} className={s.type === "hero" || s.type === "custom" || s.type === "banner" ? "" : "sv-reveal"}>{grounded(s, el)}</div>;
        }
        const gap = <AddGap ed={editor} afterId={s.id} />;
        if (s.hidden) return <Fragment key={s.id}><HiddenStrip ed={editor} s={s} />{gap}</Fragment>;
        // A section with nothing to show yet (no services, no photos) stays visible to the owner.
        const el = section(s) ?? (
          <div className={`${wrap} py-10`}>
            <div className="rounded-card border-2 border-dashed border-ink/15 px-6 py-8 text-center text-[15px] text-muted">
              <span className="font-semibold text-ink">{s.title || sectionLabel(s)}</span>: nothing for visitors to see here yet, so it stays off your website.
              {s.type === "services" ? " Add services in your booking setup." : s.type === "team" ? " Add people to your staff list." : s.type === "contact" ? " Turn on the contact form in Settings." : ""}
            </div>
          </div>
        );
        return (
          <Fragment key={s.id}>
            <EditSection ed={editor} s={s} first={i === 0 || all[i - 1].type === "hero"} last={i === all.length - 1} {...mark}>{grounded(s, el)}</EditSection>
            {gap}
          </Fragment>
        );
      })}

      {!bare && (
        <footer data-site-section="footer" className={`${L.footer === "dark" ? "bg-ink text-white" : "border-t border-line bg-card"} ${dock ? "pb-24 sm:pb-0" : ""}`}>
          {(() => {
            const onDark = L.footer === "dark";
            const soft = onDark ? "text-white/60" : "text-muted";
            const hero = sections.find((x) => x.type === "hero");
            const line = hero?.type === "hero" ? hero.subtitle : undefined;
            const col = (title: string, body: React.ReactNode) => (
              <div>
                <p className={`text-[12px] font-semibold uppercase tracking-[0.16em] ${onDark ? "text-white/45" : "text-faint"}`}>{title}</p>
                <div className="mt-4 space-y-2.5 text-[15px]">{body}</div>
              </div>
            );
            const link = "block transition-opacity hover:opacity-70";
            return (
              <div className={wrap}>
                <div className="grid gap-12 py-16 sm:py-20 md:grid-cols-[1.5fr_repeat(3,minmax(0,1fr))]">
                  <div>
                    {wide ? (
                      logoPic(`${logoSize[3]} w-auto max-w-[260px] object-contain`, b.name)
                    ) : (
                      <span className="flex items-center gap-3">
                        {logo(`${logoSize[1]} text-[13px]`)}
                        <span className="sv-h text-[22px]">{b.name}</span>
                      </span>
                    )}
                    {line && <p className={`mt-5 max-w-sm text-[15px] leading-relaxed ${soft}`}>{line}</p>}
                    {mainHref && mainHref !== phoneHref && <a href={mainHref} {...newTab(mainHref)} className="btn-primary sv-btn mt-7 h-11 px-5 text-[14px] font-semibold">{mainLabel}</a>}
                  </div>
                  {(b.address || phoneHref || b.email || !!b.socials?.length) &&
                    col(
                      "Visit",
                      <>
                        {b.address && mapsHref && <a href={mapsHref} target="_blank" rel="noopener noreferrer" className={`${link} ${soft} whitespace-pre-line`}>{b.address}</a>}
                        {phoneHref && <a href={phoneHref} className={`${link} num font-semibold`}>{b.phone}</a>}
                        {b.email && <a href={`mailto:${b.email}`} className={`${link} ${soft} inline-flex items-center gap-2 break-all`}><Mail className="h-4 w-4 shrink-0" /> {b.email}</a>}
                        {!!b.socials?.length && (
                          <span className="flex flex-wrap gap-x-4 gap-y-1">
                            {b.socials.map((u) => <a key={u} href={u} target="_blank" rel="noopener noreferrer" className={`${link} font-medium`}>{socialName(u) ?? "Link"}</a>)}
                          </span>
                        )}
                      </>,
                    )}
                  {hourLines.length > 0 && col("Hours", hourLines.map((h) => <p key={h} className={`num whitespace-pre text-[14px] ${soft}`}>{h}</p>))}
                  {footerItems.length > 0 && col("Explore", footerItems.map((x) => <a key={x.key} href={x.href} className={`${link} ${soft}`}>{x.label}</a>))}
                </div>
                <div className={`flex flex-wrap items-center justify-between gap-3 border-t py-6 text-[13px] ${onDark ? "border-white/10 text-white/45" : "border-line text-faint"}`}>
                  <span>© <span className="num">{new Date().getFullYear()}</span> {b.name}</span>
                  {city && <span>{city}</span>}
                </div>
              </div>
            );
          })()}
        </footer>
      )}

      {dock && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex gap-2.5 border-t border-line bg-ground/90 p-3 backdrop-blur-xl sm:hidden">
          {phoneHref && mainHref !== phoneHref && <a href={phoneHref} aria-label="Call us" className="btn sv-btn h-12 w-12 shrink-0 border border-line bg-card px-0 text-ink"><Phone className="h-5 w-5" /></a>}
          <a href={mainHref!} {...newTab(mainHref)} className="btn-primary sv-btn h-12 flex-1 text-[15px] font-semibold">{mainHref === phoneHref ? "Call us" : mainLabel}</a>
        </div>
      )}
    </div>
  );
}

/** A section's title, with its small label above (and a line or rule, by template). */
function Head({ eyebrow, title, intro, heading }: { eyebrow: string; title: React.ReactNode; intro?: React.ReactNode; heading: SiteLayout["heading"] }) {
  const center = heading === "center";
  const label = (
    <p className={`flex items-center gap-3 text-[13px] font-semibold uppercase tracking-[0.18em] text-accent ${center ? "justify-center" : ""}`}>
      {heading === "rule" && <span aria-hidden className="h-[2px] w-8 bg-accent" />}
      {eyebrow}
    </p>
  );
  const h2 = <h2 className="sv-h mt-4 text-[34px] leading-[1.08] sm:text-[46px]">{title}</h2>;
  if (heading === "split")
    return (
      <div className="grid items-end gap-6 md:grid-cols-2 md:gap-16">
        <div>{label}{h2}</div>
        {intro && <p className="max-w-xl text-lg leading-relaxed text-muted md:pb-2">{intro}</p>}
      </div>
    );
  return (
    <div className={center ? "mx-auto max-w-2xl text-center" : "max-w-3xl"}>
      {label}
      {h2}
      {intro && <p className={`mt-5 text-lg leading-relaxed text-muted ${center ? "mx-auto" : "max-w-2xl"}`}>{intro}</p>}
    </div>
  );
}

function Block({ id, eyebrow, title, intro, children, heading, cls, divided, head }: { id?: string; eyebrow: string; title: React.ReactNode; intro?: React.ReactNode; children: React.ReactNode; heading: SiteLayout["heading"]; cls: string; divided: boolean; head: "top" | "none" }) {
  return (
    <section id={id} className={`scroll-mt-24 ${cls}`}>
      <div className={`mx-auto w-full max-w-[1200px] px-5 py-20 sm:px-8 sm:py-28 ${divided ? "border-t border-line" : ""}`}>
        {head === "top" && <Head eyebrow={eyebrow} title={title} intro={intro} heading={heading} />}
        <div className={head === "top" ? "mt-12 sm:mt-14" : ""}>{children}</div>
      </div>
    </section>
  );
}
