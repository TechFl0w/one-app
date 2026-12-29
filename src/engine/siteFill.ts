import { SITE_KINDS, SITE_PARTS, type SiteKind, type SiteListItem, type SitePart, type SiteWorkItem } from "@/engine/siteStart";
import type { SiteWords } from "@/engine/siteTemplates";

/**
 * A first website filled from the business's own app: the AI reads a short summary of its tables,
 * records and picture names (never every file), picks the parts that fit what the business is,
 * writes the words from those records and picks its own pictures. The template still decides the
 * look. Nothing here is live until the owner publishes, and the words it wrote are marked for them
 * to check. This file is the pure part: what the model reads, what it may answer, and the answer
 * checked. The server part (src/server/siteFill.ts) gathers the records and keeps the cost capped.
 */

export type FillImg = { path: string; name: string };

/** A picture the model may pick, by its short ref ("p3"), never by its path. */
export interface FillPhoto {
  ref: string;
  path: string;
  name: string;
  /** Where it's from, in words: "Shots: The Godfather opening". */
  from: string;
}

/** One table, summed up: its fields and a few records' values (people's tables: the count only). */
export interface FillTable {
  label: string;
  count: number;
  /** A table of people (clients, contacts): only its name and size are read, never its records. */
  people: boolean;
  fields: string[];
  records: { title: string; values: Record<string, string>; photos: string[] }[];
}

export interface FillGathered {
  business: { name: string; type: string; description?: string; town?: string; website?: string; socials: string[] };
  /** Kinds the business can have (bookings only when it takes bookings). */
  kinds: SiteKind[];
  likely: SiteKind;
  /** Parts that can work for it (live parts need the app's data behind them). */
  allowed: SitePart[];
  /** Services are live from bookings: the model writes no service cards. */
  liveServices: boolean;
  /** Names of the services it books, when it takes bookings. */
  services: string[];
  tables: FillTable[];
  photos: FillPhoto[];
}

/** What the setup takes from the AI beyond its own words and lists: titles and words of the starter parts. */
export interface SiteFilled {
  highlights?: { title: string; items: SiteListItem[] };
  steps?: { title: string; items: SiteListItem[] };
  reasons?: { title: string; items: SiteListItem[] };
  cta?: { title: string; text: string; button?: string };
  aboutImage?: FillImg;
  workTitle?: string;
  galleryTitle?: string;
  /** Parts whose words the AI wrote, marked on the website for the owner to check. */
  written: SitePart[];
}

/** The whole fill, as the setup uses it: it replaces the starter kind, parts, words, lists and photos. */
export interface SiteFill {
  kind: SiteKind;
  parts: SitePart[];
  words: SiteWords;
  lists: { faq: SiteListItem[]; services: SiteListItem[]; work: SiteWorkItem[] };
  filled: SiteFilled;
  cover?: FillImg;
  gallery: FillImg[];
}

/** The section each part becomes on the page (what the "check these words" mark points at). */
export const PART_SECTION: Partial<Record<SitePart | "hero", string>> = {
  hero: "sec_hero",
  about: "sec_about",
  highlights: "sec_points",
  steps: "sec_steps",
  reasons: "sec_reasons",
  faq: "sec_faq",
  services: "sec_offer",
  work: "sec_work",
  photos: "sec_gallery",
  cta: "sec_cta",
};

const MAX_INPUT = 30_000;
const one = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n);

/** The summary the model reads: the business, its tables with a few records each, and the pictures by ref. */
export function fillInput(g: FillGathered): string {
  const b = g.business;
  const lines: string[] = [
    `Business: ${one(b.name, 120)}`,
    `Type: ${one(b.type || "not given", 80)}`,
    ...(b.description ? [`Description: ${one(b.description, 600)}`] : []),
    ...(b.town ? [`Town: ${one(b.town, 60)}`] : []),
    ...(b.website ? [`Own website: ${one(b.website, 200)}`] : []),
    ...(b.socials.length ? [`Social pages: ${b.socials.map((s) => one(s, 200)).join(", ")}`] : []),
    `Takes bookings online: ${g.kinds.includes("bookings") ? "yes" : "no"}`,
    ...(g.services.length ? [`Services it books (shown live on the site, don't rewrite them): ${g.services.slice(0, 20).map((s) => one(s, 80)).join(", ")}`] : []),
    `Website kinds it can have: ${g.kinds.join(", ")} (best guess so far: ${g.likely})`,
    `Parts it can have: ${g.allowed.join(", ")}`,
    "",
    "Tables in its app:",
  ];
  for (const t of g.tables) {
    if (t.people) {
      lines.push(`- ${t.label} (${t.count} people; private, not shown)`);
      continue;
    }
    lines.push(`- ${t.label} (${t.count} records). Fields: ${t.fields.join(", ")}`);
    for (const r of t.records) {
      const vals = Object.entries(r.values)
        .map(([k, v]) => `${k}: ${v}`)
        .join("; ");
      lines.push(`  • ${one(r.title, 120)}${vals ? ` — ${vals}` : ""}${r.photos.length ? ` [pictures ${r.photos.join(", ")}]` : ""}`);
    }
  }
  if (g.photos.length) {
    lines.push("", "Pictures (pick by ref):");
    for (const p of g.photos) lines.push(`- ${p.ref}: ${one(p.from, 120)} (${one(p.name, 80)})`);
  }
  let text = lines.join("\n");
  if (text.length > MAX_INPUT) text = `${text.slice(0, MAX_INPUT)}\n(cut short)`;
  return text;
}

export const FILL_PROMPT = `You fill a small business's first website from its own app: its tables, records and pictures. The owner picked a template for the look; you choose what goes on the page and write the words.

Rules:
- Use only facts in the data. Never invent prices, years, awards, client counts, guarantees, reviews or claims. When the data doesn't say, write simply and generally, or leave the part out.
- Never put people's personal details on the site: no client or contact names, phone numbers, emails or home addresses. People's tables are private.
- Pick only parts that fit what this business really is. Leave out parts that don't fit (for example, a history video channel has no "How it works" steps and no service cards). Keep about, photos and a way to get in touch when they're allowed.
- Choose the website kind that fits: "creator" for a person's or channel's own content and work, "bookings" only when it takes bookings, "shop" for a business people visit, call or ask.
- Write in plain, warm, everyday words, in the business's own voice: "I" for one person's work or channel, else "we". Short sentences. No hype, no exclamation marks.
- Recent work: real records worth showing (videos, stories, projects, jobs), each with its own picture when it has one, newest or most telling first, up to 6.
- Pictures: pick by ref only, from the list. The cover is the strongest wide picture. The gallery holds up to 12 of the best pictures. Leave a picture out rather than use one that shows a private person or a document.
- Questions: only ones a visitor would really ask, answered from the data; up to 5, or none.
- The closing button's words fit the kind: "Get in touch", "Book a visit", "Ask a question", "Subscribe" for a channel with a social page, and so on (max 4 words).`;

const items = (desc: string, max: number) => ({
  type: "array",
  description: `${desc} At most ${max}.`,
  items: { type: "object", additionalProperties: false, required: ["title", "text"], properties: { title: { type: "string", description: "Up to 6 words." }, text: { type: "string", description: "One or two sentences." } } },
});
const block = (desc: string) => ({
  type: ["object", "null"],
  description: desc,
  additionalProperties: false,
  required: ["title", "items"],
  properties: { title: { type: "string", description: "The section's heading, up to 5 words." }, items: items("The cards.", 4) },
});
const photoRef = (desc: string) => ({ type: ["string", "null"], description: `${desc} A picture ref like "p3", or null.` });

export const FILL_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "parts", "headline", "line", "about", "about_photo", "highlights", "steps", "reasons", "services", "faq", "work", "cover", "gallery", "gallery_title", "cta"],
  properties: {
    kind: { type: "string", enum: SITE_KINDS.map((k) => k.id), description: "The kind of website that fits." },
    parts: { type: "array", items: { type: "string", enum: SITE_PARTS.map((p) => p.id) }, description: "The parts to show, only from the parts it can have, only ones that fit." },
    headline: { type: "string", description: "The big heading at the top: usually the business's name." },
    line: { type: "string", description: "One line under it: what the business is or does, up to 15 words, from the data." },
    about: { type: "string", description: "The About text: one or two short paragraphs from the data, nothing made up." },
    about_photo: photoRef("A picture beside the About text."),
    highlights: block("Three short points about what makes this business worth a visit, from the data (the 'Why choose us' part), or null to leave the part out."),
    steps: block("Three numbered steps for how working with this business goes, or null when that doesn't fit."),
    reasons: block("Common reasons people come to this business, or null when that doesn't fit."),
    services: {
      type: "array",
      description: "What the business offers, as cards, from its records (empty when services are live from bookings or it offers none). At most 8.",
      items: { type: "object", additionalProperties: false, required: ["title", "text", "photo"], properties: { title: { type: "string" }, text: { type: "string" }, photo: photoRef("Its picture.") } },
    },
    faq: items("Questions visitors ask, with answers from the data.", 5),
    work: {
      type: ["object", "null"],
      description: "Recent work from its records (videos, stories, projects, jobs), or null.",
      additionalProperties: false,
      required: ["title", "items"],
      properties: {
        title: { type: "string", description: "The heading, like 'Latest videos' or 'Recent projects'." },
        items: {
          type: "array",
          description: "At most 6.",
          items: { type: "object", additionalProperties: false, required: ["title", "text", "photo"], properties: { title: { type: "string" }, text: { type: "string", description: "A short write-up, two or three sentences, from the record." }, photo: photoRef("Its picture.") } },
        },
      },
    },
    cover: photoRef("The cover picture at the top."),
    gallery: { type: "array", items: { type: "string" }, description: "Picture refs for the photo gallery, best first, at most 12." },
    gallery_title: { type: ["string", "null"], description: "The gallery's heading, like 'Behind the scenes', or null for the usual one." },
    cta: {
      type: ["object", "null"],
      description: "The closing band, or null to leave it out.",
      additionalProperties: false,
      required: ["title", "text", "button"],
      properties: { title: { type: "string", description: "Up to 6 words." }, text: { type: "string", description: "One sentence." }, button: { type: "string", description: "Up to 4 words." } },
    },
  },
} as const;

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const clipText = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, n) : "");

/**
 * The model's answer, checked: only kinds and parts the business can have, words within the
 * page's limits, and pictures only by refs from the list (a ref it made up is dropped). Null when
 * the answer can't be used, so the setup keeps its starter parts.
 */
export function readFill(raw: unknown, g: FillGathered): SiteFill | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const byRef = new Map(g.photos.map((p) => [p.ref, { path: p.path, name: p.name }]));
  const photo = (v: unknown) => (typeof v === "string" ? byRef.get(v.trim()) : undefined);
  const list = (v: unknown, max: number): SiteListItem[] =>
    (Array.isArray(v) ? v : [])
      .slice(0, max)
      .map((x) => {
        const i = (x ?? {}) as Record<string, unknown>;
        const image = photo(i.photo);
        return { title: clip(i.title, 80), text: clip(i.text, 600), ...(image ? { image } : {}) };
      })
      .filter((x) => x.title && x.text);
  const blockOf = (v: unknown) => {
    if (!v || typeof v !== "object") return undefined;
    const b = v as Record<string, unknown>;
    const its = list(b.items, 4);
    const title = clip(b.title, 80);
    return title && its.length ? { title, items: its } : undefined;
  };

  const kind = g.kinds.find((k) => k === r.kind) ?? g.likely;
  const asked = new Set((Array.isArray(r.parts) ? r.parts : []).filter((p): p is SitePart => typeof p === "string"));
  const headline = clip(r.headline, 120) || g.business.name;
  const line = clip(r.line, 300);
  const about = clipText(r.about, 3000);
  const highlights = blockOf(r.highlights);
  const steps = blockOf(r.steps);
  const reasons = blockOf(r.reasons);
  const services = g.liveServices ? [] : list(r.services, 8);
  const faq = list(r.faq, 5);
  const w = r.work && typeof r.work === "object" ? (r.work as Record<string, unknown>) : null;
  const work: SiteWorkItem[] = (Array.isArray(w?.items) ? w.items : [])
    .slice(0, 6)
    .map((x) => {
      const i = (x ?? {}) as Record<string, unknown>;
      const image = photo(i.photo);
      return { title: clip(i.title, 80), text: clipText(i.text, 2000), ...(image ? { image } : {}) };
    })
    .filter((x) => x.title && (x.text || x.image));
  const gallery = [...new Set((Array.isArray(r.gallery) ? r.gallery : []).map((x) => (typeof x === "string" ? x.trim() : "")))]
    .map((ref) => byRef.get(ref))
    .filter((x): x is FillImg => !!x)
    .slice(0, 12);
  const cover = photo(r.cover);
  const c = r.cta && typeof r.cta === "object" ? (r.cta as Record<string, unknown>) : null;
  const cta = c && clip(c.title, 120) ? { title: clip(c.title, 120), text: clip(c.text, 300), ...(clip(c.button, 40) ? { button: clip(c.button, 40) } : {}) } : undefined;

  // A part is shown only when it can work, the model chose it, and (for written parts) it has words.
  const has: Partial<Record<SitePart, boolean>> = { about: !!about, highlights: !!highlights, steps: !!steps, reasons: !!reasons, faq: faq.length > 0, work: work.length > 0, cta: !!cta, services: g.liveServices || services.length > 0 };
  const parts = g.allowed.filter((p) => asked.has(p) && has[p] !== false);
  if (!parts.length && !about) return null;

  const written = (["about", "highlights", "steps", "reasons", "faq", "work", "cta", ...(g.liveServices ? [] : (["services"] as const))] as SitePart[]).filter((p) => parts.includes(p));
  const aboutImage = photo(r.about_photo);
  const galleryTitle = clip(r.gallery_title, 80);
  return {
    kind,
    parts,
    words: { headline, line, about },
    lists: { faq, services, work },
    filled: {
      ...(highlights ? { highlights } : {}),
      ...(steps ? { steps } : {}),
      ...(reasons ? { reasons } : {}),
      ...(cta ? { cta } : {}),
      ...(aboutImage ? { aboutImage } : {}),
      ...(w && clip(w.title, 80) ? { workTitle: clip(w.title, 80) } : {}),
      ...(galleryTitle ? { galleryTitle } : {}),
      written,
    },
    ...(cover ? { cover } : {}),
    gallery,
  };
}

/** The sections whose words the AI wrote, for the "check these words" mark (only ones on the page). */
export function writtenSections(filled: SiteFilled | undefined, sectionIds: string[]): string[] {
  if (!filled) return [];
  const ids = ["sec_hero", ...filled.written.map((p) => PART_SECTION[p]).filter((x): x is string => !!x)];
  return [...new Set(ids)].filter((id) => sectionIds.includes(id));
}

/**
 * The AI's words and titles as sent back from the browser with the setup, checked again: text
 * within the page's limits, parts by their known ids, and photos only where `photo` accepts them
 * (the business's own website folder). Undefined when there's nothing usable.
 */
export function readFilled(raw: unknown, photo: (v: unknown) => FillImg | null): SiteFilled | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const its = (v: unknown, max: number): SiteListItem[] =>
    (Array.isArray(v) ? v : [])
      .slice(0, max)
      .map((x) => {
        const i = (x ?? {}) as Record<string, unknown>;
        const image = photo(i.image);
        return { title: clip(i.title, 80), text: clip(i.text, 600), ...(image ? { image } : {}) };
      })
      .filter((x) => x.title && x.text);
  const blockOf = (v: unknown) => {
    if (!v || typeof v !== "object") return undefined;
    const b = v as Record<string, unknown>;
    const items = its(b.items, 4);
    const title = clip(b.title, 80);
    return title && items.length ? { title, items } : undefined;
  };
  const highlights = blockOf(r.highlights);
  const steps = blockOf(r.steps);
  const reasons = blockOf(r.reasons);
  const c = r.cta && typeof r.cta === "object" ? (r.cta as Record<string, unknown>) : null;
  const cta = c && clip(c.title, 120) ? { title: clip(c.title, 120), text: clip(c.text, 300), ...(clip(c.button, 40) ? { button: clip(c.button, 40) } : {}) } : undefined;
  const aboutImage = photo(r.aboutImage);
  const workTitle = clip(r.workTitle, 80);
  const galleryTitle = clip(r.galleryTitle, 80);
  const known = new Set<string>(SITE_PARTS.map((p) => p.id));
  const written = (Array.isArray(r.written) ? r.written : []).filter((p): p is SitePart => typeof p === "string" && known.has(p));
  const out: SiteFilled = {
    ...(highlights ? { highlights } : {}),
    ...(steps ? { steps } : {}),
    ...(reasons ? { reasons } : {}),
    ...(cta ? { cta } : {}),
    ...(aboutImage ? { aboutImage } : {}),
    ...(workTitle ? { workTitle } : {}),
    ...(galleryTitle ? { galleryTitle } : {}),
    written: [...new Set(written)],
  };
  return Object.keys(out).length > 1 || out.written.length ? out : undefined;
}
