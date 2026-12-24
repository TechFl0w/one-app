import type { Blueprint, WeeklyHours } from "@/schema/blueprint";

/**
 * Search (SEO) for business websites: what Google reads (structured data, sitemap, robots),
 * a checkup of the business's own site from its setup, a checkup of any public page from its
 * HTML, and the Google Business Profile steps an owner does by hand. Pure: the server fetches.
 */

// ---------- what kind of business Google should see ----------

/** schema.org types for local businesses, matched on the business type and name (first match wins). */
const TYPES: [RegExp, string][] = [
  [/optic|optom|eyewear|glasses|spectacle|eye ?care/, "Optician"],
  [/dent(al|ist)|orthodon/, "Dentist"],
  [/physio/, "Physiotherapy"],
  [/chiro|osteopa|naturopa|acupunct|clinic|medical|massage ?therap|\brmt\b/, "MedicalBusiness"],
  [/\bvet\b|veterin|animal hospital/, "VeterinaryCare"],
  [/nail/, "NailSalon"],
  [/\bspa\b|day ?spa/, "DaySpa"],
  [/hair|salon|barber|stylist/, "HairSalon"],
  [/beauty|lash|brow|esthetic|aesthetic|tattoo|massage/, "HealthAndBeautyBusiness"],
  [/gym|fitness|yoga|pilates|crossfit|personal ?train/, "ExerciseGym"],
  [/mechanic|auto ?(repair|body|shop)|garage|car ?repair|tire/, "AutoRepair"],
  [/plumb/, "Plumber"],
  [/electric/, "Electrician"],
  [/roof/, "RoofingContractor"],
  [/hvac|heating|furnace/, "HVACBusiness"],
  [/paint(er|ing)/, "HousePainter"],
  [/contractor|renovat|construct|handyman|landscap/, "HomeAndConstructionBusiness"],
  [/clean(er|ing)/, "HomeAndConstructionBusiness"],
  [/lawyer|law ?firm|legal|notary/, "LegalService"],
  [/account|bookkeep|tax prep/, "AccountingService"],
  [/real ?estate|realtor|rental|property/, "RealEstateAgent"],
  [/restaurant|bistro|diner|eatery/, "Restaurant"],
  [/cafe|café|coffee/, "CafeOrCoffeeShop"],
  [/bakery|bakehouse/, "Bakery"],
  [/florist|flower/, "Florist"],
  [/jewel/, "JewelryStore"],
  [/pet ?(groom|shop|store)|dog ?groom/, "PetStore"],
  [/shop|store|boutique|maker|retail/, "Store"],
];

/** The schema.org type that describes the business best ("Optician" for a glasses store); LocalBusiness when unsure. */
export function schemaType(bp: Pick<Blueprint, "business">): string {
  const t = `${bp.business.type.replace(/_/g, " ")} ${bp.business.name}`.toLowerCase();
  return TYPES.find(([re]) => re.test(t))?.[1] ?? "LocalBusiness";
}

// ---------- address and hours ----------

export interface PostalAddress {
  "@type": "PostalAddress";
  streetAddress: string;
  addressLocality?: string;
  addressRegion?: string;
  postalCode?: string;
  addressCountry?: string;
}

const COUNTRIES: [RegExp, string][] = [
  [/^(canada|ca)$/i, "CA"],
  [/^(usa|us|u\.s\.a?\.?|united states( of america)?)$/i, "US"],
  [/^(uk|united kingdom|great britain)$/i, "GB"],
  [/^(australia|au)$/i, "AU"],
  [/^(new zealand|nz)$/i, "NZ"],
  [/^(ireland)$/i, "IE"],
  [/^(netherlands|nederland|the netherlands)$/i, "NL"],
];

/**
 * "2150 Main St, Vancouver, BC V5T 3C9" → street, city, province and postal code, as Google
 * wants them. Null when it doesn't look like "street, city, …" (it's then left as written).
 */
export function parseAddress(address: string | undefined): PostalAddress | null {
  const parts = (address ?? "").split(/\s*[,\n]\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  let country: string | undefined;
  const last = parts[parts.length - 1];
  const c = COUNTRIES.find(([re]) => re.test(last));
  if (c && parts.length >= 3) {
    country = c[1];
    parts.pop();
  }
  const [street, cityPart, ...rest] = parts;
  // "London SW1A 2AA", "Amsterdam 1012 AB": a postal code after the city, with nothing after it.
  const split = !rest.length ? cityPart.match(/^(.*?\p{L})\s+([A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}|\d{4} ?[A-Z]{2}|[A-Z]\d[A-Z][ -]?\d[A-Z]\d|\d{5})$/iu) : null;
  const city = split ? split[1] : cityPart;
  if (split) rest.push(split[2]);
  const out: PostalAddress = { "@type": "PostalAddress", streetAddress: street, addressLocality: city };
  const tail = rest.join(" ").trim();
  if (tail) {
    // "BC V5T 3C9", "WA 98101", "ON", "V5T 3C9"
    const m = tail.match(/^(?:([A-Za-z][A-Za-z .]*?)(?:\s+|$))?([A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d|\d{5}(-\d{4})?|[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}|\d{4} ?[A-Z]{2}|\d{4})?$/i);
    if (m && (m[1] || m[2])) {
      if (m[1]?.trim()) out.addressRegion = m[1].trim();
      if (m[2]) out.postalCode = m[2].toUpperCase();
    } else out.addressRegion = tail;
  }
  // A Canadian postal code or province says Canada; a five-digit ZIP says the US.
  if (!country && out.postalCode && /^[A-Z]\d[A-Z][ -]?\d[A-Z]\d$/.test(out.postalCode)) country = "CA";
  else if (!country && out.postalCode && /^\d{5}(-\d{4})?$/.test(out.postalCode)) country = "US";
  if (country) out.addressCountry = country;
  return out;
}

/** The city in the business's address, for "mention where you are" ("Vancouver"). */
export const addressCity = (address: string | undefined) => parseAddress(address)?.addressLocality;

const DAY_NAMES: Record<string, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };

/** Weekly hours as schema.org opening hours, days with the same times grouped. */
export function openingHours(hours: WeeklyHours | undefined): { "@type": "OpeningHoursSpecification"; dayOfWeek: string[]; opens: string; closes: string }[] {
  if (!hours) return [];
  const byRange = new Map<string, string[]>();
  for (const day of Object.keys(DAY_NAMES)) {
    for (const [a, b] of hours[day as keyof WeeklyHours] ?? []) {
      const key = `${a}-${b}`;
      byRange.set(key, [...(byRange.get(key) ?? []), DAY_NAMES[day]]);
    }
  }
  return [...byRange].map(([key, days]) => {
    const [opens, closes] = key.split("-");
    return { "@type": "OpeningHoursSpecification" as const, dayOfWeek: days, opens, closes };
  });
}

// ---------- structured data, sitemap, robots ----------

export interface SeoService {
  name: string;
  price?: number | null;
  description?: string;
}

/**
 * The business as Google reads it on every page of its website (JSON-LD): its type, name,
 * address, phone, hours, link, logo, picture and services. Only what the owner entered; never
 * reviews or ratings (Google ignores self-made ratings for a business on its own site).
 */
export function siteJsonLd(
  bp: Pick<Blueprint, "business" | "scheduling" | "site">,
  ctx: { home?: string; logo?: string; image?: string; services?: SeoService[]; currency?: string },
): Record<string, unknown> {
  const b = bp.business;
  const home = ctx.home && /^https?:\/\//.test(ctx.home) ? ctx.home : undefined;
  const address = parseAddress(b.address);
  const hours = openingHours(bp.scheduling?.hours);
  const services = (ctx.services ?? []).filter((s) => s.name).slice(0, 30);
  const description = bp.site?.description;
  return {
    "@context": "https://schema.org",
    "@type": schemaType(bp),
    ...(home ? { "@id": `${home.replace(/\/$/, "")}/#business`, url: home } : {}),
    name: b.name,
    ...(description ? { description } : {}),
    ...(b.address ? { address: address ?? b.address } : {}),
    ...(b.phone ? { telephone: b.phone } : {}),
    ...(ctx.logo ? { logo: ctx.logo } : {}),
    ...(ctx.image ? { image: ctx.image } : ctx.logo ? { image: ctx.logo } : {}),
    ...(hours.length ? { openingHoursSpecification: hours } : {}),
    ...(services.length
      ? {
          hasOfferCatalog: {
            "@type": "OfferCatalog",
            name: "Services",
            itemListElement: services.map((s) => ({
              "@type": "Offer",
              itemOffered: { "@type": "Service", name: s.name, ...(s.description ? { description: s.description } : {}) },
              ...(typeof s.price === "number" && ctx.currency ? { price: s.price.toFixed(2), priceCurrency: ctx.currency } : {}),
            })),
          },
        }
      : {}),
  };
}

/** Pages a search engine should find: the home page and every landing page that isn't kept out of search or over. */
export function sitemapEntries(
  bp: Pick<Blueprint, "site">,
  urls: { home: string; landing: (slug: string) => string },
  opts: { host?: string; endedIds?: Set<string> } = {},
): string[] {
  const site = bp.site;
  if (!site?.enabled) return [];
  const all = [urls.home, ...(site.pages ?? []).filter((p) => !p.noindex && !opts.endedIds?.has(p.id)).map((p) => urls.landing(p.slug))].filter((u) => /^https?:\/\//.test(u));
  // A sitemap lists its own host's pages; on another address (the app's /s/<slug>) it lists them all.
  const host = opts.host?.toLowerCase();
  const here = host ? all.filter((u) => hostOf(u) === host) : [];
  return [...new Set(here.length ? here : all)];
}

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.toLowerCase();
  } catch {
    return "";
  }
};

const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export function sitemapXml(urls: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${xmlEscape(u)}</loc></url>`).join("\n")}\n</urlset>\n`;
}

/** robots.txt for a site's own address: everything open but the APIs, and where the sitemap is. */
export function robotsTxt(origin: string | null): string {
  return ["User-agent: *", "Allow: /", "Disallow: /api/", ...(origin ? ["", `Sitemap: ${origin.replace(/\/$/, "")}/sitemap.xml`] : [])].join("\n") + "\n";
}

// ---------- the checkup ----------

export type FindingLevel = "problem" | "improve" | "good";

export interface Finding {
  level: FindingLevel;
  /** Short and plain: what's wrong or right. */
  title: string;
  /** Why it matters and what to do, in the owner's words. */
  detail: string;
  /** Something the assistant can change itself (site title, description, a section…), versus the owner's own step. */
  assistantCanFix?: boolean;
}

export interface SeoReport {
  score: number;
  findings: Finding[];
}

/** 100 minus 12 per problem and 5 per thing to improve; never below 0. */
export function score(findings: Finding[]): number {
  return Math.max(0, 100 - findings.reduce((n, f) => n + (f.level === "problem" ? 12 : f.level === "improve" ? 5 : 0), 0));
}

const words = (s: string | undefined) => (s ?? "").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** Problems first, then improvements, then what's already good. */
const sorted = (f: Finding[]) => [...f].sort((a, b) => ORDER[a.level] - ORDER[b.level]);
const ORDER: Record<FindingLevel, number> = { problem: 0, improve: 1, good: 2 };

/**
 * A checkup of the business's own Tailor Waves website from its setup: what Google needs to show it
 * for local searches (name, address, phone, hours, what it does and where), and what makes people
 * click (title, description, picture). Every finding says what to do.
 */
export function checkSite(
  bp: Pick<Blueprint, "business" | "scheduling" | "site">,
  ctx: { customDomain?: boolean; services?: number; starterDescription?: string } = {},
): SeoReport {
  const f: Finding[] = [];
  const b = bp.business;
  const site = bp.site;
  if (!site) return { score: 0, findings: [{ level: "problem", title: "No website yet", detail: "There's nothing for Google to find. The assistant can make the website from your setup in a minute.", assistantCanFix: true }] };
  if (!site.enabled) f.push({ level: "problem", title: "The website is switched off", detail: "Google can't list a site that's off. Publish it from the Website page.", assistantCanFix: false });

  const city = addressCity(b.address);
  const title = site.title ?? b.name;
  if (!site.title || site.title.trim().toLowerCase() === b.name.trim().toLowerCase()) {
    f.push({ level: "improve", title: "The search title is only the business name", detail: `People search for what you do and where. A title like "${b.name} · ${kindWords(bp)}${city ? ` in ${city}` : ""}" helps Google match those searches. Keep it under 60 characters.`, assistantCanFix: true });
  } else if (title.length > 60) {
    f.push({ level: "improve", title: "The search title is long", detail: `Google cuts titles at about 60 characters; this one has ${title.length}. Put the business name and what you do first.`, assistantCanFix: true });
  } else f.push({ level: "good", title: "Search title", detail: `"${title}"` });

  const desc = site.description?.trim() ?? "";
  if (!desc) f.push({ level: "problem", title: "No search description", detail: "Google shows a description under the title in results. Without one it picks random text from the page. Write 1 or 2 sentences (70 to 160 characters) on what you offer and where.", assistantCanFix: true });
  else if (ctx.starterDescription && desc === ctx.starterDescription.trim()) f.push({ level: "improve", title: "The search description is still the starter text", detail: "Replace it with 1 or 2 sentences in your own words: your main services, your area and why people choose you (70 to 160 characters).", assistantCanFix: true });
  else if (desc.length < 70) f.push({ level: "improve", title: "The search description is short", detail: `It has ${desc.length} characters. Aim for 70 to 160, naming your main services${city ? ` and ${city}` : ""}.`, assistantCanFix: true });
  else if (desc.length > 160) f.push({ level: "improve", title: "The search description is long", detail: `Google cuts it at about 160 characters; this one has ${desc.length}.`, assistantCanFix: true });
  else f.push({ level: "good", title: "Search description", detail: `"${desc}"` });

  if (city && !`${title} ${desc}`.toLowerCase().includes(city.toLowerCase())) {
    f.push({ level: "improve", title: `The title and description don't mention ${city}`, detail: `Most local searches include a place ("eye exam ${city}"). Naming ${city} in the description helps Google and searchers see you're local.`, assistantCanFix: true });
  }

  if (!b.address) f.push({ level: "problem", title: "No address on the website", detail: "Google needs the address to show the business in map and \"near me\" results. Add it under Website › Settings › Contact and address, written exactly as on your Google Business Profile.", assistantCanFix: true });
  else if (!parseAddress(b.address)) f.push({ level: "improve", title: "The address is hard to read for Google", detail: 'Write it as "street, city, province or state and postal code", e.g. "2150 Main St, Vancouver, BC V5T 3C9", the same as on your Google Business Profile.', assistantCanFix: true });
  else f.push({ level: "good", title: "Address", detail: b.address });
  if (!b.phone) f.push({ level: "problem", title: "No phone number on the website", detail: "Name, address and phone, the same everywhere, are what Google checks to trust a local business. Add the phone under Website › Settings › Contact and address.", assistantCanFix: true });
  else f.push({ level: "good", title: "Phone", detail: b.phone });

  const sections = [...site.sections, ...(site.pages ?? []).flatMap((p) => p.sections)];
  const hasHours = !!bp.scheduling?.hours && Object.keys(bp.scheduling.hours).length > 0;
  if (!hasHours) f.push({ level: "improve", title: "No opening hours Google can read", detail: "Hours show in Google results and maps. Set your hours in the app (Settings › Online booking), or keep them up to date on your Google Business Profile at least.", assistantCanFix: false });
  else f.push({ level: "good", title: "Opening hours", detail: "Google reads them from the site." });

  if (!b.logo) f.push({ level: "improve", title: "No logo", detail: "The logo shows in search results and link previews. Send it to the assistant in the chat and it goes on the website.", assistantCanFix: false });
  if (!site.image && !b.cover) f.push({ level: "improve", title: "No main photo", detail: "A good photo of the shop or your work shows when the site is shared and helps Google show it. Send one to the assistant in the chat and it goes on the website.", assistantCanFix: false });

  const text = sections.map((s) => (s.type === "about" ? s.text : s.type === "hero" ? `${s.title ?? ""} ${s.subtitle ?? ""}` : s.type === "services" || s.type === "team" || s.type === "contact" ? (s.intro ?? "") : s.type === "banner" ? s.text : s.type === "reviews" ? s.quotes.map((q) => q.text).join(" ") : s.type === "features" || s.type === "work" ? `${s.intro ?? ""} ${s.items.map((x) => `${x.title} ${x.text}`).join(" ")}` : s.type === "cta" ? (s.text ?? "") : "")).join(" ");
  const custom = sections.some((s) => s.type === "custom");
  const n = words(text);
  if (!custom && n < 150 && !(ctx.services && ctx.services >= 5)) {
    f.push({ level: "improve", title: "Little text for Google to read", detail: `The website has about ${n} words of its own. Google ranks pages that explain what you do: add an About section with your services, the brands or treatments you offer, who you help and the area you serve (200 to 400 words).`, assistantCanFix: true });
  }
  if (!sections.some((s) => s.type === "reviews")) f.push({ level: "improve", title: "No reviews on the website", detail: "Quotes from happy customers help people choose you. The assistant can add a reviews section with quotes you paste in.", assistantCanFix: true });
  if (!sections.some((s) => s.type === "gallery" || (s.type === "work" && s.items.some((x) => x.image)) || (s.type === "custom" && (s.images?.length ?? 0) > 0))) f.push({ level: "improve", title: "No photo gallery", detail: "Real photos of the shop, team and work help people and Google trust the business. Send a few to the assistant and it can add a gallery.", assistantCanFix: true });

  if (!b.reviewUrl) f.push({ level: "improve", title: "No Google review link", detail: "Reviews are one of the biggest reasons a business shows up in Google Maps. Add your Google review link under Settings › Integrations › Google Business Profile so review requests send customers straight there.", assistantCanFix: false });
  if (!b.listings?.google) f.push({ level: "improve", title: "Website and booking link not confirmed on Google", detail: "Put the website link and the booking link on your Google Business Profile, then tick it off under Settings › Integrations › Google Business Profile.", assistantCanFix: false });
  if (!ctx.customDomain) f.push({ level: "improve", title: "No own domain yet", detail: "On your own domain (yourbusiness.com) every link and mention builds up your own name, and you keep it if you ever move. Connect one under Website › Settings › Domain.", assistantCanFix: false });
  else f.push({ level: "good", title: "Own domain", detail: "The website is on the business's own domain." });

  const pages = site.pages ?? [];
  const noDesc = pages.filter((p) => !p.noindex && !p.description);
  if (noDesc.length) f.push({ level: "improve", title: `${noDesc.length} landing page${noDesc.length > 1 ? "s have" : " has"} no description`, detail: `${noDesc.slice(0, 5).map((p) => `"${p.title}"`).join(", ")}: a short description shows in search results and link previews.`, assistantCanFix: true });
  const dupes = [...new Set(pages.map((p) => p.title.toLowerCase()).filter((t, i, a) => a.indexOf(t) !== i))];
  if (dupes.length) f.push({ level: "improve", title: "Landing pages share a title", detail: `Give each page its own title so Google doesn't treat them as copies (${dupes.slice(0, 3).join(", ")}).`, assistantCanFix: true });

  f.push({ level: "good", title: "Sitemap, robots file and business details for Google", detail: "Every Tailor Waves site has a sitemap and robots file and tells Google its type, address, phone, hours and services." });
  const findings = sorted(f);
  return { score: score(findings), findings };
}

/** What the business does, in a few words for a title ("Eyeglasses & eye exams"); a placeholder when unsure. */
function kindWords(bp: Pick<Blueprint, "business">): string {
  const t = `${bp.business.type.replace(/_/g, " ")} ${bp.business.name}`.toLowerCase();
  const words: [RegExp, string][] = [
    [/optic|optom|eyewear|glasses/, "Eyeglasses & eye exams"],
    [/chiro/, "Chiropractor"],
    [/physio/, "Physiotherapy"],
    [/massage|\brmt\b/, "Massage therapy"],
    [/dent/, "Dentist"],
    [/nail/, "Nail salon"],
    [/barber/, "Barber"],
    [/hair|salon/, "Hair salon"],
    [/mechanic|auto|garage/, "Auto repair"],
    [/plumb/, "Plumber"],
    [/electric/, "Electrician"],
    [/contractor|renovat/, "Renovations"],
    [/gym|fitness/, "Gym"],
    [/yoga/, "Yoga studio"],
  ];
  return words.find(([re]) => re.test(t))?.[1] ?? "what you do";
}

// ---------- a checkup of any public page, from its HTML ----------

export interface FetchedPage {
  /** The address asked for, and where it ended up after redirects. */
  url: string;
  finalUrl: string;
  status: number;
  html: string;
  /** The X-Robots-Tag response header, if any. */
  robotsHeader?: string | null;
  ms?: number;
  /** robots.txt of the page's host (null: none or unreachable). */
  robotsTxt?: string | null;
  /** Whether /sitemap.xml (or a sitemap named in robots.txt) answered. */
  sitemap?: boolean;
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n) % 0x110000))
    .replace(/\s+/g, " ")
    .trim();

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) out[m[1].toLowerCase()] = decode(m[3] ?? m[4] ?? m[5] ?? "");
  return out;
}

const tags = (html: string, name: string) => [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map((m) => attrs(m[0]));

/** What a search engine reads from a page's HTML: title, description, headings, links, structured data. */
export function readPage(html: string) {
  const head = html.slice(0, 400_000);
  const metas = tags(head, "meta");
  const meta = (key: string) => metas.find((m) => (m.name ?? m.property ?? "").toLowerCase() === key)?.content;
  const title = decode(head.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const h1s = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => decode(m[1].replace(/<[^>]+>/g, " ")));
  const canonical = tags(head, "link").find((l) => (l.rel ?? "").toLowerCase().split(/\s+/).includes("canonical"))?.href;
  const lang = tags(html.slice(0, 5000), "html")[0]?.lang;
  const imgs = tags(html, "img");
  const ldTypes: string[] = [];
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      collectTypes(JSON.parse(m[1]), ldTypes);
    } catch {
      ldTypes.push("(unreadable)");
    }
  }
  const body = html
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  return {
    title,
    description: meta("description"),
    robots: meta("robots"),
    viewport: !!meta("viewport"),
    ogTitle: meta("og:title"),
    ogImage: meta("og:image"),
    canonical,
    lang,
    h1s,
    images: imgs.length,
    imagesWithoutAlt: imgs.filter((i) => !("alt" in i)).length,
    telLink: /href\s*=\s*["']?tel:/i.test(html),
    ldTypes: [...new Set(ldTypes)],
    words: words(decode(body)),
  };
}

function collectTypes(v: unknown, out: string[], depth = 0): void {
  if (depth > 6 || !v || typeof v !== "object") return;
  if (Array.isArray(v)) {
    for (const x of v) collectTypes(x, out, depth + 1);
    return;
  }
  const o = v as Record<string, unknown>;
  const t = o["@type"];
  if (typeof t === "string") out.push(t);
  else if (Array.isArray(t)) out.push(...t.filter((x): x is string => typeof x === "string"));
  for (const k of Object.keys(o)) if (k !== "@context") collectTypes(o[k], out, depth + 1);
}

const LOCAL = /business|store|shop|optician|dentist|physician|clinic|salon|spa|repair|plumber|electrician|contractor|restaurant|cafe|bakery|florist|gym|service|agent|care|physiotherapy|organization/i;

/** Whether robots.txt shuts every crawler out of the whole site. */
export function robotsBlocksAll(txt: string | null | undefined): boolean {
  if (!txt) return false;
  let applies = false;
  let blocked = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const [k, ...v] = line.split(":");
    const key = k?.trim().toLowerCase();
    const val = v.join(":").trim();
    if (key === "user-agent") applies = val === "*";
    else if (applies && key === "disallow" && val === "/") blocked = true;
    else if (applies && key === "allow" && val === "/") blocked = false;
  }
  return blocked;
}

/** A checkup of one public page as Google sees it, with what to fix first. */
export function checkPage(p: FetchedPage): SeoReport & { page: ReturnType<typeof readPage> } {
  const r = readPage(p.html);
  const f: Finding[] = [];
  if (p.status >= 400) f.push({ level: "problem", title: `The page answers with an error (${p.status})`, detail: "Google drops pages that don't load. Check the address and the hosting." });
  if (!p.finalUrl.startsWith("https://")) f.push({ level: "problem", title: "Not secure (no https)", detail: "Browsers warn visitors and Google prefers secure pages. The hosting can switch on https (free certificates)." });

  const noindex = /noindex/i.test(r.robots ?? "") || /noindex/i.test(p.robotsHeader ?? "");
  if (noindex) f.push({ level: "problem", title: "The page tells Google not to list it", detail: "It has a \"noindex\" setting, so it won't appear in search results. Remove it unless that's on purpose (an ads-only page)." });
  if (robotsBlocksAll(p.robotsTxt)) f.push({ level: "problem", title: "robots.txt blocks the whole site", detail: "The site's robots.txt says \"Disallow: /\" for every search engine, so Google can't read any page." });

  if (!r.title) f.push({ level: "problem", title: "No page title", detail: "The title is the blue link in Google results. Give every page one: business name, what you do and where, under 60 characters." });
  else if (r.title.length > 65) f.push({ level: "improve", title: "The page title is long", detail: `Google cuts it at about 60 characters; this one has ${r.title.length}: "${r.title}".` });
  else if (r.title.length < 15) f.push({ level: "improve", title: "The page title is very short", detail: `"${r.title}" says little. Add what you do and where.` });
  else f.push({ level: "good", title: "Page title", detail: `"${r.title}"` });

  if (!r.description) f.push({ level: "problem", title: "No meta description", detail: "Google shows it under the title. Without one it picks random text. Write 1 or 2 sentences (70 to 160 characters)." });
  else if (r.description.length < 60 || r.description.length > 170) f.push({ level: "improve", title: `The meta description is ${r.description.length < 60 ? "short" : "long"}`, detail: `It has ${r.description.length} characters; aim for 70 to 160.` });
  else f.push({ level: "good", title: "Meta description", detail: `"${r.description}"` });

  if (r.h1s.length === 0) f.push({ level: "improve", title: "No main heading (H1)", detail: "One clear main heading tells Google what the page is about." });
  else if (r.h1s.length > 1) f.push({ level: "improve", title: `${r.h1s.length} main headings (H1)`, detail: "Use one main heading per page; make the rest subheadings." });

  const local = r.ldTypes.filter((t) => LOCAL.test(t) && !/^(WebSite|WebPage|BreadcrumbList)$/i.test(t));
  if (!r.ldTypes.length) f.push({ level: "problem", title: "No business details for Google (structured data)", detail: "The page doesn't tell Google the business type, address, phone and hours in the format Google reads. Tailor Waves sites do this on every page." });
  else if (!local.length) f.push({ level: "improve", title: "Structured data doesn't describe the business", detail: `It only has ${r.ldTypes.slice(0, 4).join(", ")}. Add LocalBusiness details: type, address, phone, hours.` });
  else f.push({ level: "good", title: "Business details for Google", detail: local.slice(0, 3).join(", ") });

  if (!r.canonical) f.push({ level: "improve", title: "No canonical link", detail: "It tells Google which address is the real one when the same page opens on several (with and without www)." });
  if (!r.viewport) f.push({ level: "problem", title: "Not set up for phones", detail: "The page has no mobile viewport setting. Google ranks on the phone version of a page." });
  if (!r.ogImage) f.push({ level: "improve", title: "No link-preview picture", detail: "When the link is shared on Facebook, WhatsApp or Instagram, no picture shows." });
  if (r.imagesWithoutAlt > 0) f.push({ level: "improve", title: `${r.imagesWithoutAlt} of ${r.images} images have no description (alt text)`, detail: "Google Images and screen readers use it. Describe each photo in a few words." });
  if (r.words < 250) f.push({ level: "improve", title: "Little text on the page", detail: `About ${r.words} words Google can read. Pages that explain services, brands and the area served rank better (aim for 300+).` });
  if (!r.telLink) f.push({ level: "improve", title: "The phone number isn't tappable", detail: "Make it a call link so people on phones can tap to call." });
  if (p.sitemap === false) f.push({ level: "improve", title: "No sitemap found", detail: "A sitemap (/sitemap.xml) lists the pages so Google finds them all, and it can be sent to Google Search Console." });
  if (!r.lang) f.push({ level: "improve", title: "No page language set", detail: "Tell browsers and Google the page's language (lang=\"en\")." });
  if (p.ms && p.ms > 3000) f.push({ level: "improve", title: "The page is slow to answer", detail: `It took ${(p.ms / 1000).toFixed(1)} seconds before the page started to load. Over 3 seconds loses visitors.` });
  const findings = sorted(f);
  return { score: score(findings), findings, page: r };
}

// ---------- Google Business Profile ----------

/**
 * The Google Business Profile steps an owner does by hand (there's no API access yet): it decides
 * most "near me" and Maps results. Uses the exact name, address and phone the website shows.
 */
export function googleProfileGuide(bp: Pick<Blueprint, "business" | "scheduling">, links: { website?: string; booking?: string }): { why: string; steps: string[]; consistent: { name: string; address?: string; phone?: string } } {
  const b = bp.business;
  return {
    why: "The Google Business Profile decides most Maps and \"near me\" results. What counts most: the right category, the same name, address and phone as the website, real hours, many recent reviews with replies, and regular photos and posts.",
    consistent: { name: b.name, ...(b.address ? { address: b.address } : {}), ...(b.phone ? { phone: b.phone } : {}) },
    steps: [
      "Claim or open the profile at business.google.com and verify it (Google sends a code or asks for a short video).",
      `Primary category: the most specific one that fits (e.g. "${schemaType(bp) === "Optician" ? "Optician" : schemaType(bp) === "MedicalBusiness" ? "Chiropractor" : "your exact trade"}"), then a few secondary categories for other services.`,
      "Name, address and phone exactly as on the website (no extra keywords in the name: Google suspends profiles for that).",
      `Website link: ${links.website ?? "the website's address"}${links.booking ? `; Booking (appointment) link: ${links.booking}` : ""}.`,
      "Hours, plus holiday hours before each holiday.",
      "Services or products with short descriptions and prices, and the business description (750 characters) naming the main services and the area served.",
      "Photos: logo, cover, storefront outside and inside, team and work; add a few new ones every month.",
      "Reviews: ask every happy customer (the review link goes in Settings › Integrations › Google Business Profile, so review requests use it) and reply to every review, good or bad, within a few days.",
      "Posts: an offer, news or event every week or two; they show on the profile.",
      "To let someone manage it for you: Business Profile › Menu › Business Profile settings › Managers › Add, with their email (Manager, not Owner).",
    ],
  };
}

// ---------- photo descriptions ----------

/**
 * A photo's description (alt text) for Google Images and screen readers: its file name when that
 * says something ("red-frames-ray-ban.jpg" → "red frames ray ban"), else the fallback ("Our work at
 * Bright Eyes, photo 2"). Camera names (IMG_1234, DSC0042, PXL_…) say nothing.
 */
export function photoAlt(fileName: string | undefined, fallback: string): string {
  const base = (fileName ?? "").replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[_\-.+]+/g, " ").replace(/\s+/g, " ").trim();
  // What's left after camera and app prefixes, numbers, dates and times.
  const said = base
    .replace(/^(img|dscn?|dcim|pxl|mvimg|photo|image|picture|pic|screenshot|screen shot|whatsapp image|untitled|file|scan|copy of)(?=[\s\d]|$)/i, "")
    .replace(/\b(at|am|pm|copy|edited|final)\b/gi, "")
    .replace(/\b[0-9a-f]*\d[0-9a-f]*\b/gi, "")
    .trim();
  return /\p{L}{3,}/u.test(said) ? base.slice(0, 120) : fallback;
}
