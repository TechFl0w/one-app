import type { Blueprint, Site, SiteSection } from "@/schema/blueprint";
import type { SiteData } from "@/sandbox/protocol";

/**
 * The first version of a business's website, made from its own setup: a hero with its name, its
 * services and team (live), opening hours and where to find it, and a contact form that adds a
 * lead or client. The owner (or the assistant) changes it from there.
 */
const TAGLINES: [RegExp, string][] = [
  [/nail|beauty|spa|lash|brow/, "Treat yourself — book online any time."],
  [/salon|hair|barber/, "Cuts, colour and care — book in a minute."],
  [/groom|pet|dog/, "Happy, clean pets — book their next groom online."],
  [/clean/, "A spotless home, every time."],
  [/mechanic|auto|garage/, "Honest repairs, done right the first time."],
  [/landscap|garden/, "Beautiful outdoor spaces, built to last."],
  [/electric/, "Safe, certified electrical work."],
  [/plumb/, "Fast, reliable plumbing."],
  [/contractor|build|reno/, "Quality work, clear quotes."],
  [/rent/, "Space that works for you."],
];

export function tagline(bp: Blueprint): string {
  const t = `${bp.business.type} ${bp.business.name}`.toLowerCase();
  return TAGLINES.find(([re]) => re.test(t))?.[1] ?? "Get in touch — we’d love to help.";
}

/** The table a contact form can add people to: leads first, else clients or customers. */
export function contactTarget(bp: Blueprint): Site["contact"] {
  const pick = bp.tables.find((t) => /lead|enquir|inquir/i.test(t.label)) ?? (bp.scheduling ? bp.tables.find((t) => t.id === bp.scheduling!.clients.table) : undefined) ?? bp.tables.find((t) => /client|customer/i.test(t.label));
  if (!pick) return undefined;
  const name = pick.fields.find((f) => f.id === pick.primaryField && f.type === "text") ?? pick.fields.find((f) => f.type === "text");
  if (!name) return undefined;
  const email = pick.fields.find((f) => f.type === "email");
  const phone = pick.fields.find((f) => f.type === "phone");
  const message = pick.fields.find((f) => f.type === "long_text" && /note|message|request|detail/i.test(f.label)) ?? pick.fields.find((f) => f.type === "long_text");
  return { table: pick.id, name: name.id, ...(email ? { email: email.id } : {}), ...(phone ? { phone: phone.id } : {}), ...(message ? { message: message.id } : {}) };
}

export function defaultSite(bp: Blueprint): Site {
  const sc = bp.scheduling;
  const contact = contactTarget(bp);
  const sections: SiteSection[] = [
    { id: "sec_hero", type: "hero", title: bp.business.name, subtitle: tagline(bp), cta: sc ? "book" : contact ? "contact" : bp.business.phone ? "call" : undefined },
    ...(sc ? [{ id: "sec_services", type: "services" as const, title: "Services & prices" }] : []),
    ...(sc ? [{ id: "sec_team", type: "team" as const, title: "Meet the team" }] : []),
    ...(sc || bp.business.address ? [{ id: "sec_hours", type: "hours" as const, title: sc ? "Opening hours" : "Find us" }] : []),
    ...(contact ? [{ id: "sec_contact", type: "contact" as const, title: sc ? "Questions? Get in touch" : "Ask for a quote", intro: sc ? undefined : "Tell us what you need and we’ll get back to you with a quote." }] : []),
  ];
  return {
    enabled: true,
    title: bp.business.name,
    description: `${bp.business.name}: ${tagline(bp)}`.slice(0, 200),
    sections,
    ...(contact ? { contact } : {}),
  };
}

// ---------- editing words in place ----------

/** Which words of a section can be typed over on the page: "title", "subtitle", "quote.2.name"… */
export type SiteTextKey = "title" | "subtitle" | "intro" | "text" | `quote.${number}.text` | `quote.${number}.name`;

const LIMITS: Record<string, number> = { title: 120, subtitle: 300, intro: 500, text: 3000, banner: 300, quoteText: 600, quoteName: 80 };

/**
 * One text edit made on the page itself. Trimmed and clipped to what the site allows; clearing an
 * optional line (a subtitle, an intro, a title) removes it, so the page falls back to its default.
 * Unknown keys, or keys a section doesn't have (services have no "text"), change nothing.
 */
export function setSectionText(sections: SiteSection[], id: string, key: SiteTextKey, raw: string): SiteSection[] {
  return sections.map((s) => {
    if (s.id !== id) return s;
    const quote = /^quote\.(\d+)\.(text|name)$/.exec(key);
    if (quote) {
      if (s.type !== "reviews") return s;
      const i = Number(quote[1]);
      const part = quote[2] as "text" | "name";
      if (!s.quotes[i]) return s;
      const value = raw.trim().slice(0, part === "text" ? LIMITS.quoteText : LIMITS.quoteName);
      return { ...s, quotes: s.quotes.map((q, n) => (n === i ? { ...q, [part]: value } : q)) };
    }
    if (key === "text") {
      if (s.type !== "about" && s.type !== "banner") return s;
      // Required: an emptied text stays empty here; saving leaves blank sections out (as the form does).
      return { ...s, text: raw.trim().slice(0, s.type === "banner" ? LIMITS.banner : LIMITS.text) };
    }
    const allowed = key === "title" || (key === "subtitle" && s.type === "hero") || (key === "intro" && (s.type === "services" || s.type === "team" || s.type === "contact"));
    if (!allowed) return s;
    const value = raw.replace(/\s+/g, " ").trim().slice(0, LIMITS[key]);
    const next = { ...s } as Record<string, unknown>;
    if (value) next[key] = value;
    else delete next[key];
    return next as SiteSection;
  });
}

/** What's published: blank reviews, banners and about texts are left out rather than shown empty. */
export function publishableSections(sections: SiteSection[]): SiteSection[] {
  return sections
    .map((s) => (s.type === "reviews" ? { ...s, quotes: s.quotes.filter((q) => q.text.trim()) } : s))
    .filter((s) => !(s.type === "banner" && !s.text.trim()) && !(s.type === "about" && !s.text.trim()));
}

/** The currency prices show in: the services' money field, else the business's, else CAD. */
export function siteCurrency(bp: Blueprint): string {
  const sc = bp.scheduling;
  const f = sc?.services.price ? bp.tables.find((t) => t.id === sc.services.table)?.fields.find((x) => x.id === sc.services.price) : undefined;
  return (f && f.type === "money" && f.currency) || bp.business.currency || "CAD";
}

/** Every photo the site shows (signed for the browser by the page that renders it). */
export function sitePhotoPaths(bp: Blueprint, cat: { services: { photo?: string }[]; practitioners: { photo?: string }[] } | null): (string | undefined)[] {
  return [
    bp.business.logo?.path,
    bp.business.cover?.path,
    ...(bp.site?.sections ?? []).flatMap((x) => ("image" in x && x.image ? [x.image.path] : "images" in x && x.images ? x.images.map((i) => i.path) : [])),
    ...(cat?.services.map((x) => x.photo) ?? []),
    ...(cat?.practitioners.map((p) => p.photo) ?? []),
  ];
}

// ---------- custom sections ----------

/** The compiled code a page needs for its custom sections, by component id. */
export type SiteCode = Record<string, { compiled: string; css?: string; label: string }>;

/** Only the components the site's custom sections show (never the app's other screens). */
export function siteCode(bp: Blueprint): SiteCode {
  const used = new Set((bp.site?.sections ?? []).flatMap((s) => (s.type === "custom" ? [s.component] : [])));
  return Object.fromEntries((bp.components ?? []).filter((c) => used.has(c.id)).map((c) => [c.id, { compiled: c.compiled, label: c.label, ...(c.css ? { css: c.css } : {}) }]));
}

/**
 * What a custom section can see (useSite()): exactly what the standard site shows — business
 * details, services and prices, team, opening hours — plus its own photos. Never records.
 */
export function siteData(
  bp: Blueprint,
  cat: { services: { id: string; name: string; description?: string; category?: string; price: number | null; durationMin: number; photo?: string }[]; practitioners: { id: string; name: string; photo?: string }[] } | null,
  photos: Record<string, string>,
  o: { booking: boolean; contact: boolean; currency: string; images?: { path: string }[] },
): SiteData {
  const b = bp.business;
  const url = (p?: string) => (p ? photos[p] : undefined);
  const opt = <K extends string>(k: K, v: string | undefined) => (v ? { [k]: v } : {}) as Partial<Record<K, string>>;
  const hours = bp.scheduling?.hours;
  return {
    business: { name: b.name, ...opt("phone", b.phone), ...opt("address", b.address), ...opt("logo", url(b.logo?.path)), ...opt("cover", url(b.cover?.path)) },
    services: (cat?.services ?? []).map((x) => ({ id: x.id, name: x.name, price: x.price, durationMin: x.durationMin, ...opt("description", x.description), ...opt("category", x.category), ...opt("photo", url(x.photo)) })),
    team: (cat?.practitioners ?? []).map((p) => ({ id: p.id, name: p.name, ...opt("photo", url(p.photo)) })),
    hours: hours ? Object.fromEntries(Object.entries(hours).map(([d, r]) => [d, (r ?? []).map(([start, end]) => ({ start, end }))])) : null,
    currency: o.currency,
    images: (o.images ?? []).map((i) => photos[i.path]).filter((u): u is string => !!u),
    booking: o.booking,
    contact: o.contact,
  };
}

/**
 * The site with a component shown as a section: `wholePage` makes it the whole website (its own
 * nav and footer, so One App's are hidden); otherwise it replaces the section with that id, or is
 * added after `after` (else at the end). A business without a website gets one, made from its setup.
 */
export function withSiteSection(
  bp: Blueprint,
  component: string,
  at: { section: string; wholePage?: boolean; after?: string; title?: string; images?: { path: string; name: string }[]; fonts?: string[] },
  props?: Record<string, unknown>,
): Site {
  const site = bp.site ?? defaultSite(bp);
  const old = site.sections.find((s) => s.id === at.section);
  const keep = old?.type === "custom" ? old : undefined;
  const section: SiteSection = {
    id: at.section,
    type: "custom",
    component,
    ...(at.title ? { title: at.title } : keep?.title ? { title: keep.title } : {}),
    ...(props ? { props } : keep?.props ? { props: keep.props } : {}),
    ...(at.images ? { images: at.images } : keep?.images ? { images: keep.images } : {}),
    ...(at.fonts ? { fonts: at.fonts } : keep?.fonts ? { fonts: keep.fonts } : {}),
  } as SiteSection;
  if (at.wholePage) return { ...site, sections: [section], chrome: "none" };
  const rest = site.sections.filter((s) => s.id !== at.section);
  let sections: SiteSection[];
  if (old) sections = site.sections.map((s) => (s.id === at.section ? section : s));
  else {
    const i = at.after ? rest.findIndex((s) => s.id === at.after) : -1;
    sections = i >= 0 ? [...rest.slice(0, i + 1), section, ...rest.slice(i + 1)] : [...rest, section];
  }
  return { ...site, sections: sections.slice(0, 24) };
}
