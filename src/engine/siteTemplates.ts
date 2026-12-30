import { contactTarget, tagline } from "@/engine/site";
import { availableParts, pageOrder, partSection, siteCta, SITE_PARTS, type SiteExtra, type SiteKind, type SiteLists, type SitePart } from "@/engine/siteStart";
import { stockImage, stockSetFor } from "@/engine/siteStock";
import { SITE_TEMPLATE_IDS, type Blueprint, type Site, type SiteContent, type SiteDraft, type SiteSection, type Theme } from "@/schema/blueprint";
import { liveContent } from "@/engine/siteDraft";
import { withDetailPages, withOldPages, type DetailRefs, type PlannedDetail, type PlannedPage } from "@/engine/siteOldPages";
import { accentSet, mixHex, readableOn } from "@/theme/theme";
import { writtenSections, type SiteFilled } from "@/engine/siteFill";

export type SiteTemplateId = (typeof SITE_TEMPLATE_IDS)[number];

/** How a template lays out the built-in parts. SiteView reads it; "fresh" is the original look. */
export interface SiteLayout {
  /** The top bar: a glass bar floating over the opening, a plain bar, the name in the middle, or dark. */
  nav: "float" | "bar" | "center" | "dark";
  /** The opening: a full photo, words beside a photo, centred words, large words, or a dark band. */
  hero: "photo" | "split" | "centered" | "type" | "band";
  /** Services and prices: cards, a price list like a menu, or numbered rows. */
  services: "cards" | "menu" | "rows";
  /** Section headings: on the left, centred, with a short line above, or the title beside its intro. */
  heading: "left" | "center" | "rule" | "split";
  /** Every other section on a tinted ground. */
  alternate: boolean;
  /** Team: cards, or round photos. */
  team: "cards" | "round";
  /** The footer: plain or dark. */
  footer: "plain" | "dark";
  /** The facts under the opening (town, days open, booking, phone): a card over the photo, a strip, a dark band, or a line. */
  facts: "card" | "strip" | "band" | "line";
  /** Points, reasons and services without prices: raised cards, outlined boxes, or open columns. */
  cards: "raised" | "outline" | "open";
}

/** The parts in the order a template puts them under its opening. */
type Order = SitePart[];

export interface SiteTemplate {
  id: SiteTemplateId;
  label: string;
  hint: string;
  layout: SiteLayout;
  order: Order;
  /** The design it starts with (the owner changes it in the next step). */
  design: SiteDesign;
  /** The kinds of business it suits best (first match is recommended). */
  suits: SiteKind[];
}

/** Backgrounds a website can sit on. Light only: the booking page and forms are made for light grounds. */
export const SITE_BACKGROUNDS = [
  { id: "white", label: "White", colors: { ground: "#FFFFFF", card: "#FFFFFF", ink: "#141414", muted: "#62625D", line: "#E8E8E3" } },
  { id: "warm", label: "Warm", colors: { ground: "#FAF6EF", card: "#FFFFFF", ink: "#221D17", muted: "#6E655A", line: "#EAE2D3" } },
  { id: "stone", label: "Stone", colors: { ground: "#F3F3F0", card: "#FFFFFF", ink: "#18191A", muted: "#64645F", line: "#E0E0DA" } },
] as const;
export type SiteBackgroundId = (typeof SITE_BACKGROUNDS)[number]["id"];

/** Heading and body font pairs (all from the fonts the app can load). */
export const SITE_FONT_PAIRS = [
  { id: "modern", label: "Modern", heading: "Space Grotesk", body: "Inter" },
  { id: "friendly", label: "Friendly", heading: "Outfit", body: "DM Sans" },
  { id: "clean", label: "Clean", heading: "Plus Jakarta Sans", body: "Plus Jakarta Sans" },
  { id: "elegant", label: "Elegant", heading: "Playfair Display", body: "Inter" },
  { id: "editorial", label: "Editorial", heading: "DM Serif Display", body: "DM Sans" },
  { id: "warm", label: "Warm", heading: "Fraunces", body: "Nunito" },
  { id: "classic", label: "Classic", heading: "Libre Baskerville", body: "Work Sans" },
] as const satisfies readonly { id: string; label: string; heading: NonNullable<Theme["headingFont"]>; body: NonNullable<Theme["font"]> }[];
export type SiteFontPairId = (typeof SITE_FONT_PAIRS)[number]["id"];

/** Corner shapes for cards, photos and buttons. */
export const SITE_CORNERS = [
  { id: "square", label: "Square", radius: 0, squareButtons: true },
  { id: "soft", label: "Soft", radius: 8, squareButtons: false },
  { id: "round", label: "Round", radius: 18, squareButtons: true },
] as const;
export type SiteCornersId = (typeof SITE_CORNERS)[number]["id"];

/** Colours offered first (any colour works; a light one is darkened so white button text stays readable). */
export const SITE_COLOURS = [
  { label: "Ink", hex: "#1F2328" },
  { label: "Forest", hex: "#17694F" },
  { label: "Teal", hex: "#0E7490" },
  { label: "Cobalt", hex: "#2C5AA8" },
  { label: "Clay", hex: "#A4512F" },
  { label: "Ochre", hex: "#94650F" },
  { label: "Rose", hex: "#B0436A" },
  { label: "Plum", hex: "#6B3A5B" },
] as const;

/** The owner's design choices in the second step. */
export interface SiteDesign {
  accent: string;
  background: SiteBackgroundId;
  fonts: SiteFontPairId;
  corners: SiteCornersId;
  /** The text colour (unset: the background's own); kept readable on the background. */
  text?: string;
  /** Button shape (unset: from the corners). Saved as the website's style, as in Website › Style. */
  buttons?: "square" | "rounded" | "pill";
}

/** Button shapes offered while designing (the same as Website › Style). */
export const SITE_BUTTONS = [
  { id: "square", label: "Square" },
  { id: "rounded", label: "Rounded" },
  { id: "pill", label: "Pill" },
] as const;

export const SITE_TEMPLATES: readonly SiteTemplate[] = [
  {
    id: "fresh",
    label: "Horizon",
    hint: "Photo-led: a full-width photo with your key facts on a floating card",
    layout: { nav: "float", hero: "photo", services: "cards", heading: "split", alternate: true, team: "cards", footer: "dark", facts: "card", cards: "raised" },
    order: ["services", "team", "about", "hours", "contact"],
    design: { accent: "#0E7490", background: "white", fonts: "clean", corners: "round" },
    suits: ["bookings"],
  },
  {
    id: "studio",
    label: "Studio",
    hint: "Minimal: big confident words beside a photo, crisp lines",
    layout: { nav: "bar", hero: "split", services: "rows", heading: "rule", alternate: false, team: "cards", footer: "plain", facts: "line", cards: "outline" },
    order: ["services", "about", "team", "hours", "contact"],
    design: { accent: "#1F2328", background: "white", fonts: "modern", corners: "square" },
    suits: ["shop", "bookings"],
  },
  {
    id: "classic",
    label: "Haven",
    hint: "Warm: a soft, centred welcome and prices like a menu",
    layout: { nav: "center", hero: "centered", services: "menu", heading: "center", alternate: true, team: "round", footer: "plain", facts: "strip", cards: "raised" },
    order: ["about", "services", "team", "hours", "contact"],
    design: { accent: "#A4512F", background: "warm", fonts: "warm", corners: "round" },
    suits: ["bookings", "shop"],
  },
  {
    id: "editorial",
    label: "Journal",
    hint: "Light editorial: large serif words, lots of space, your story first",
    layout: { nav: "bar", hero: "type", services: "rows", heading: "left", alternate: false, team: "round", footer: "plain", facts: "line", cards: "open" },
    order: ["about", "services", "team", "contact", "hours"],
    design: { accent: "#17694F", background: "stone", fonts: "editorial", corners: "square" },
    suits: ["creator"],
  },
  {
    id: "bold",
    label: "Midnight",
    hint: "Bold and dark: a dramatic opening and one strong colour",
    layout: { nav: "dark", hero: "band", services: "cards", heading: "rule", alternate: true, team: "cards", footer: "dark", facts: "band", cards: "raised" },
    order: ["services", "about", "team", "hours", "contact"],
    design: { accent: "#C2410C", background: "white", fonts: "friendly", corners: "soft" },
    suits: ["shop", "creator"],
  },
];

const FRESH = SITE_TEMPLATES[0];

/** A template by id; anything else (and a site with none) is the original look. */
export const templateFor = (id: string | undefined): SiteTemplate => SITE_TEMPLATES.find((t) => t.id === id) ?? FRESH;

/** The layout a website is shown with. */
export const siteLayout = (site: { template?: string } | undefined): SiteLayout => templateFor(site?.template).layout;

/** The template to suggest first for this business. */
export function recommendedTemplate(kind: SiteKind): SiteTemplateId {
  return (SITE_TEMPLATES.find((t) => t.suits[0] === kind) ?? FRESH).id;
}

// ---------- colour ----------

const channel = (hex: string, i: number) => {
  const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string) => 0.2126 * channel(hex, 0) + 0.7152 * channel(hex, 1) + 0.0722 * channel(hex, 2);
/** Contrast of white text on a colour (1 to 21). */
export const whiteContrast = (hex: string) => 1.05 / (luminance(hex) + 0.05);

/** The colour, darkened just enough that white text on it reads (buttons and the opening use white text). */
export function readableAccent(hex: string): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return FRESH.design.accent;
  let c = hex.toUpperCase();
  for (let i = 0; i < 20 && whiteContrast(c) < 4.5; i++) c = mixHex(c, "#000000", 0.08);
  return c;
}

/** The theme the design gives: the website and booking page look, keeping where the app menu sits. */
export function designTheme(d: SiteDesign, current: Theme | undefined): Theme {
  const bg = SITE_BACKGROUNDS.find((b) => b.id === d.background) ?? SITE_BACKGROUNDS[0];
  const fonts = SITE_FONT_PAIRS.find((f) => f.id === d.fonts) ?? SITE_FONT_PAIRS[0];
  const corners = SITE_CORNERS.find((c) => c.id === d.corners) ?? SITE_CORNERS[1];
  const accent = accentSet(readableAccent(d.accent));
  // A text colour of their own, made readable on the background (muted text follows it).
  const ink = d.text && /^#[0-9a-fA-F]{6}$/.test(d.text) ? readableOn(d.text, bg.colors.ground) : null;
  const text = ink ? { ink, muted: readableOn(mixHex(ink, bg.colors.ground, 0.35), bg.colors.ground) } : {};
  return {
    // The tint is mixed into the background so it sits well on warm and stone grounds too.
    colors: { ...bg.colors, ...text, ...accent, accentTint: mixHex(readableAccent(d.accent), bg.colors.ground, 0.88) },
    font: fonts.body,
    headingFont: fonts.heading,
    radius: corners.radius,
    ...(corners.squareButtons ? { squareButtons: true } : {}),
    ...(current?.menu ? { menu: current.menu } : {}),
  };
}

/** The design choices closest to a theme the business already has (so a second run starts from it). */
export function designFrom(theme: Theme | undefined, fallback: SiteDesign): SiteDesign {
  const c = theme?.colors;
  if (!c?.accent) return fallback;
  const ground = c.ground?.toUpperCase();
  const heading = theme?.headingFont;
  const body = theme?.font;
  const radius = theme?.radius;
  const bg = SITE_BACKGROUNDS.find((b) => b.colors.ground.toUpperCase() === ground)?.id ?? fallback.background;
  const fonts = SITE_FONT_PAIRS.find((f) => f.heading === heading && f.body === body)?.id ?? SITE_FONT_PAIRS.find((f) => f.heading === heading)?.id ?? fallback.fonts;
  const corners: SiteCornersId = radius === undefined ? fallback.corners : radius <= 2 ? "square" : radius >= 14 ? "round" : "soft";
  return { accent: c.accent, background: bg, fonts, corners };
}

// ---------- words ----------

const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/**
 * A first About text from what the app knows (the business's name and services), so the page
 * never opens empty. Nothing is made up: no years, awards or promises. The owner edits it.
 */
export function aboutText(bp: Blueprint, kind: SiteKind, services: string[] = []): string {
  const name = bp.business.name;
  const me = kind === "creator";
  const top = [...new Set(services.map((s) => s.trim()).filter(Boolean))].slice(0, 3).map((s) => s.toLowerCase());
  const offer = top.length ? ` ${me ? "I" : "We"} offer ${list(top)}${services.length > 3 ? ", and more" : ""}.` : "";
  const back = me ? "I’ll get back to you" : "we’ll get back to you";
  const reach = bp.scheduling
    ? ` Book online any time, or send ${me ? "me" : "us"} a question and ${back}.`
    : contactTarget(bp)
      ? ` Send ${me ? "me" : "us"} a message and ${back}.`
      : bp.business.phone
        ? ` Give ${me ? "me" : "us"} a call any time.`
        : "";
  return `${me ? "Hi, and welcome to" : "Welcome to"} ${name}.${offer}${reach}`;
}

/**
 * The website the setup builds, put in place of an existing one: its landing pages, icon and
 * tracking stay. The look is the new design's, so an older Website › Style is replaced by it.
 */
export function replaceHome(live: SiteContent, built: Site): SiteContent {
  // The "check these words" mark is the new build's own (an older one is gone with the old words).
  const { chrome: _chrome, style: _style, aiWords: _aiWords, ...rest } = live;
  void _chrome;
  void _style;
  void _aiWords;
  // Pages made from their old site replace the ones an earlier setup made at the same address (same id).
  const made = built.pages ?? [];
  const pages = [...(rest.pages ?? []).map((p) => made.find((m) => m.id === p.id) ?? p), ...made.filter((m) => !(rest.pages ?? []).some((p) => p.id === m.id))];
  return { ...rest, ...(pages.length ? { pages } : {}), sections: built.sections, template: built.template, title: built.title, description: built.description, ...(built.image ? { image: built.image } : {}), ...(built.contact ? { contact: built.contact } : {}), ...(built.style ? { style: built.style } : {}), ...(built.aiWords ? { aiWords: built.aiWords } : {}) };
}

/** The words the owner checks in the third step: the opening and the About text. */
export interface SiteWords {
  headline: string;
  line: string;
  about: string;
}

/** The words a new website starts with. */
/** A first line when the business's type doesn't suggest one (most types are template ids). */
const KIND_LINES: Record<SiteKind, string> = {
  bookings: "Book your next visit online in a minute.",
  shop: "Come by, call, or send us a question.",
  creator: "Say hello. I’d love to hear from you.",
};

/**
 * The words the setup starts from. For a website that exists, its own headline, line and about text
 * (starting again from a template keeps what the owner wrote); otherwise what the app knows.
 */
export function startWords(bp: Blueprint, kind: SiteKind, services: string[] = []): SiteWords {
  const fitted = tagline(bp);
  const line = fitted === tagline({ ...bp, business: { ...bp.business, type: "", name: "" } }) ? KIND_LINES[kind] : fitted;
  const fresh = { headline: bp.business.name, line, about: aboutText(bp, kind, services) };
  const hero = bp.site?.sections.find((s) => s.type === "hero");
  const about = bp.site?.sections.find((s) => s.type === "about");
  return {
    headline: hero?.title?.trim() || fresh.headline,
    line: (hero?.type === "hero" && hero.subtitle?.trim()) || fresh.line,
    about: (about?.type === "about" && about.text?.trim()) || fresh.about,
  };
}

/** Everything the guided setup collects. */
export interface SiteSetupChoice {
  template: SiteTemplateId;
  design: SiteDesign;
  kind: SiteKind;
  parts: SitePart[];
  /** Parts that fit the business but weren't picked: built anyway and hidden from visitors, so the owner can show them on the page with one click. */
  hidden?: SitePart[];
  words: SiteWords;
  /** Questions, service cards and recent work as the owner edited them (stock ones when left out). */
  lists?: SiteLists;
  /** Photos uploaded during setup (already in the business's folder). */
  cover?: { path: string; name: string };
  gallery?: { path: string; name: string }[];
  /** What their current website listed: services, people, questions, reviews and opening hours. */
  extra?: SiteExtra;
  /** Pages of their current website to make again as pages of their own (the home page shows a few of each and links there). */
  pages?: PlannedPage[];
  /** Pages of their current website about one person or treatment, made again (a full website only), with the app's people and services to link them to. */
  details?: PlannedDetail[];
  refs?: DetailRefs;
  /** Words, titles and pictures the AI took from the business's own records (engine/siteFill). */
  filled?: SiteFilled;
}

/** The parts a website can have, counting what the owner's current website adds (its own services, questions or hours). */
export function partsWith(bp: Blueprint, extra: SiteExtra | undefined): Record<SitePart, boolean> {
  const ok = availableParts(bp);
  return {
    ...ok,
    services: ok.services || !!extra?.services?.length,
    faq: ok.faq || !!extra?.faq?.length,
    hours: ok.hours || (!!extra?.hours && Object.keys(extra.hours).length > 0),
  };
}

/**
 * The website the guided setup builds: the template's opening with the owner's words, then the
 * parts picked in the template's order, with the About text filled in and photos in a gallery.
 * Hidden until the owner publishes it.
 */
export function buildSite(bp: Blueprint, c: SiteSetupChoice): Site {
  const t = templateFor(c.template);
  const ok = partsWith(bp, c.extra);
  const off = new Set((c.hidden ?? []).filter((p) => !c.parts.includes(p)));
  const all = pageOrder(t.order).filter((p) => (c.parts.includes(p) || off.has(p)) && ok[p] && SITE_PARTS.some((x) => x.id === p));
  const parts = all.filter((p) => !off.has(p));
  const contact = all.includes("contact") ? contactTarget(bp) : undefined;
  const cta = siteCta(bp, c.kind, !!contact);
  const headline = clip(c.words.headline, 120) || bp.business.name;
  const line = clip(c.words.line, 300);
  const about = clip(c.words.about, 3000, true);
  const gallery = (c.gallery ?? []).slice(0, 24);
  // Where there's no photo of their own yet (the business's main photo shows otherwise), a stock photo from their field fills the spot.
  const cover = c.cover ?? (bp.business.cover ? undefined : stockImage(stockSetFor(bp).hero));
  const sections: SiteSection[] = [{ id: "sec_hero", type: "hero", title: headline, ...(line ? { subtitle: line } : {}), ...(cover ? { image: cover } : {}), ...(cta ? { cta } : {}) }];
  for (const p of all) {
    const s = partSection(bp, c.kind, p, { about, cta, photos: gallery, extra: c.extra, lists: c.lists, ...(c.filled ? { filled: c.filled } : {}) });
    if (s) sections.push(off.has(p) ? { ...s, hidden: true } : s);
  }
  // The people their current website named, when the app has no team of its own to show.
  const people = c.extra?.team?.length && !bp.scheduling ? c.extra.team.slice(0, 6) : null;
  if (people) {
    const at = sections.findIndex((s) => s.type === "about");
    const team: SiteSection = { id: "sec_people", type: "features", title: c.kind === "creator" ? "Who I work with" : "Meet the team", items: people.map((x) => ({ ...x })) };
    sections.splice(at >= 0 ? at + 1 : Math.min(2, sections.length), 0, team);
  }
  // What clients said on their current website, before the closing button.
  if (c.extra?.reviews?.length) {
    const at = sections.findIndex((s) => s.type === "cta" || s.type === "contact");
    const reviews: SiteSection = { id: "sec_reviews", type: "reviews", title: "What clients say", quotes: c.extra.reviews.slice(0, 12).map((q) => ({ ...q })) };
    sections.splice(at >= 0 ? at : sections.length, 0, reviews);
  }
  // Photos they uploaded always show, even with the Photos part unticked.
  if (gallery.length && !parts.includes("photos")) {
    const at = sections.findIndex((s) => s.type === "about");
    const own: SiteSection = { id: "sec_gallery", type: "gallery", title: c.kind === "creator" ? "My work" : "Our work", images: gallery };
    sections.splice(at >= 0 ? at + 1 : Math.min(2, sections.length), 0, own);
  }
  const site = withOldPages(bp, {
    enabled: false,
    template: t.id,
    title: clip(bp.business.name, 80),
    description: clip(line ? `${bp.business.name}: ${line}` : bp.business.name, 200),
    sections,
    ...(c.cover ? { image: c.cover } : {}),
    ...(contact ? { contact } : {}),
    ...(c.design.buttons ? { style: { buttons: c.design.buttons } } : {}),
    ...(c.filled ? withWritten(c.filled, sections) : {}),
  }, c.pages ?? [], { ...(c.extra?.services?.length ? { services: c.extra.services } : {}) });
  return c.pages?.length && c.details?.length ? withDetailPages(bp, site, c.details, c.refs) : site;
}

/**
 * For a business that already has a website: the setup's result as a draft, so visitors keep the
 * live site until the owner checks it and publishes. An open draft is built on (its landing
 * pages and components stay); the home page, template and look are replaced.
 */
export function setupDraft(bp: Blueprint, built: Site, theme: Theme, now = new Date()): SiteDraft {
  if (!bp.site) throw new Error("Make the website first");
  const d = bp.site.draft;
  const base = d ? d.site : liveContent(bp.site);
  return {
    site: { ...replaceHome(base, built), enabled: bp.site.enabled },
    ...(d?.components?.length ? { components: d.components } : {}),
    ...(JSON.stringify(theme) !== JSON.stringify(bp.theme ?? null) ? { theme } : {}),
    from: d?.from ?? bp.version,
    rev: (d?.rev ?? 0) + 1,
    started: d?.started ?? now.toISOString(),
  };
}

/** The sections whose words the AI wrote, marked for the owner to check before publishing. */
function withWritten(filled: SiteFilled, sections: SiteSection[]): { aiWords?: string[] } {
  const ids = writtenSections(filled, sections.filter((s) => !s.hidden).map((s) => s.id));
  return ids.length ? { aiWords: ids } : {};
}

function clip(s: string | undefined, n: number, multiline = false): string {
  const v = String(s ?? "");
  return (multiline ? v.replace(/\r/g, "").replace(/\n{3,}/g, "\n\n") : v.replace(/\s+/g, " ")).trim().slice(0, n);
}
