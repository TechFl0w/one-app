import { cleanOrder } from "@/sandbox/siteItems";
import { isoDate, localToday } from "@/engine/dates";
import { SITE_FACT_IDS, type SiteFactId } from "./siteFacts";
import { RESERVED_PAGE_SLUGS, type Blueprint, type Component, type Site, type SitePage, type SiteSection } from "@/schema/blueprint";
import { partsFor } from "@/engine/siteLibrary";
import { stockSetFor } from "@/engine/siteStock";
import { ENQUIRY_TABLE } from "@/engine/enquiries";
import type { SiteData } from "@/sandbox/protocol";
import { bookingHref, takesBookings } from "@/engine/bookingLinks";
import { siteListPaths, siteListsForSite, type SiteLists } from "@/engine/siteLists";

/**
 * The opening line under the business's name, in its own field: a clinic gets clinic words, an
 * electrician gets trade words (whole words only, so "Spark" isn't a spa). A business that doesn't
 * take bookings gets the line without its "book online" part.
 */
export function tagline(bp: Pick<Blueprint, "business" | "scheduling">): string {
  const line = stockSetFor(bp).line;
  const [first, ...rest] = line.split(/(?<=\.) /);
  return !bp.scheduling && /\bbook\b/i.test(rest.join(" ")) ? first : line;
}

/** The table a contact form can add people to: leads first, else clients or customers. */
export function contactTarget(bp: Blueprint): Site["contact"] {
  // Never the Enquiries inbox itself: every message lands there anyway, next to this record.
  const tables = bp.tables.filter((t) => t.id !== ENQUIRY_TABLE);
  const pick = tables.find((t) => /lead|enquir|inquir/i.test(t.label)) ?? (bp.scheduling ? tables.find((t) => t.id === bp.scheduling!.clients.table) : undefined) ?? tables.find((t) => /client|customer/i.test(t.label));
  if (!pick) return undefined;
  const name = pick.fields.find((f) => f.id === pick.primaryField && f.type === "text") ?? pick.fields.find((f) => f.type === "text");
  if (!name) return undefined;
  const email = pick.fields.find((f) => f.type === "email");
  const phone = pick.fields.find((f) => f.type === "phone");
  const message = pick.fields.find((f) => f.type === "long_text" && /note|message|request|detail/i.test(f.label)) ?? pick.fields.find((f) => f.type === "long_text");
  return { table: pick.id, name: name.id, ...(email ? { email: email.id } : {}), ...(phone ? { phone: phone.id } : {}), ...(message ? { message: message.id } : {}) };
}

/**
 * The first version of a business's website, made from its own setup: a hero with its name, its
 * services and team (live), opening hours and where to find it, and a contact form that adds a
 * lead or client. The owner (or the assistant) changes it from there.
 */
export function defaultSite(bp: Blueprint): Site {
  const sc = bp.scheduling;
  const contact = contactTarget(bp);
  const sections: SiteSection[] = [
    { id: "sec_hero", type: "hero", title: bp.business.name, subtitle: tagline(bp), cta: takesBookings(bp) ? "book" : contact ? "contact" : bp.business.phone ? "call" : undefined },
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
export type SiteTextKey = "title" | "subtitle" | "intro" | "text" | "button" | `quote.${number}.text` | `quote.${number}.name` | `item.${number}.title` | `item.${number}.text` | `item.${number}.price` | `fact.${SiteFactId}` | `content.${string}` | `order.${string}`;

const LIMITS: Record<string, number> = { button: 40, title: 120, subtitle: 300, intro: 500, text: 3000, banner: 300, quoteText: 600, quoteName: 80, itemTitle: 80, itemText: 300, workText: 2000 };

/**
 * One text edit made on the page itself. Trimmed and clipped to what the site allows; clearing an
 * optional line (a subtitle, an intro, a title) removes it, so the page falls back to its default.
 * Unknown keys, or keys a section doesn't have (services have no "text"), change nothing.
 */
export function setSectionText(sections: SiteSection[], id: string, key: SiteTextKey, raw: string): SiteSection[] {
  return sections.map((s) => {
    if (s.id !== id) return s;
    // A fact under the opening: "hide" takes it off, anything else puts it back.
    // A custom section's own words (<SiteText id="…">): emptied, the words in the code show again.
    // A custom section's repeating part (useSiteItems): the item keys, comma separated; empty, the code's items show again.
    const order = /^order\.([a-z][a-z0-9_]{0,48})$/.exec(key);
    if (order) {
      if (s.type !== "custom") return s;
      const keys = cleanOrder(raw.split(","));
      const { [order[1]]: _old, ...rest } = s.order ?? {};
      void _old;
      const next = keys ? { ...rest, [order[1]]: keys } : rest;
      const { order: _o, ...base } = s;
      void _o;
      return Object.keys(next).length ? { ...base, order: next } : base;
    }
    const own = /^content\.([a-z][a-z0-9_]{0,48})$/.exec(key);
    if (own) {
      if (s.type !== "custom") return s;
      const value = raw.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 3000);
      const { [own[1]]: _old, ...rest } = s.content ?? {};
      void _old;
      const content = value ? { ...rest, [own[1]]: value } : rest;
      const { content: _c, ...base } = s;
      void _c;
      return Object.keys(content).length ? { ...base, content } : base;
    }
    const fact = /^fact\.(place|open|book|call)$/.exec(key);
    if (fact) {
      if (s.type !== "hero") return s;
      const id = fact[1] as SiteFactId;
      const rest = (s.hideFacts ?? []).filter((x) => x !== id);
      const hideFacts = raw === "hide" ? SITE_FACT_IDS.filter((x) => x === id || rest.includes(x)) : rest;
      const { hideFacts: _old, ...base } = s;
      void _old;
      return hideFacts.length ? { ...base, hideFacts } : base;
    }
    const quote = /^quote\.(\d+)\.(text|name)$/.exec(key);
    if (quote) {
      if (s.type !== "reviews") return s;
      const i = Number(quote[1]);
      const part = quote[2] as "text" | "name";
      if (!s.quotes[i]) return s;
      const value = raw.trim().slice(0, part === "text" ? LIMITS.quoteText : LIMITS.quoteName);
      return { ...s, quotes: s.quotes.map((q, n) => (n === i ? { ...q, [part]: value } : q)) };
    }
    const price = /^item\.(\d+)\.price$/.exec(key);
    if (price) {
      if (s.type !== "features") return s;
      const i = Number(price[1]);
      if (!s.items[i]) return s;
      const value = raw.replace(/\s+/g, " ").trim().slice(0, 40);
      return { ...s, items: s.items.map((x, n) => (n !== i ? x : value ? { ...x, price: value } : (({ price: _p, ...rest }) => (void _p, rest))(x))) };
    }
    const item = /^item\.(\d+)\.(title|text)$/.exec(key);
    if (item) {
      if (s.type !== "features" && s.type !== "work") return s;
      const i = Number(item[1]);
      const part = item[2] as "title" | "text";
      if (!s.items[i]) return s;
      // A work write-up keeps its paragraphs; every other item line is one line.
      const value =
        part === "text" && s.type === "work"
          ? raw.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, LIMITS.workText)
          : raw.replace(/\s+/g, " ").trim().slice(0, part === "title" ? LIMITS.itemTitle : LIMITS.itemText);
      if (s.type === "work") return { ...s, items: s.items.map((x, n) => (n === i ? { ...x, [part]: value } : x)) };
      return { ...s, items: s.items.map((x, n) => (n === i ? { ...x, [part]: value } : x)) } as SiteSection;
    }
    if (key === "text" && s.type === "cta") {
      const value = raw.replace(/\s+/g, " ").trim().slice(0, LIMITS.banner);
      const { text: _old, ...rest } = s;
      void _old;
      return value ? { ...rest, text: value } : rest;
    }
    if (key === "text") {
      if (s.type !== "about" && s.type !== "banner") return s;
      // Required: an emptied text stays empty here; saving leaves blank sections out (as the form does).
      return { ...s, text: raw.trim().slice(0, s.type === "banner" ? LIMITS.banner : LIMITS.text) };
    }
    const allowed = key === "title" || (key === "button" && (s.type === "hero" || s.type === "cta")) || (key === "subtitle" && s.type === "hero") || (key === "intro" && (s.type === "services" || s.type === "team" || s.type === "contact" || s.type === "features" || s.type === "work"));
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
    .map((s) => (s.type === "reviews" ? { ...s, quotes: s.quotes.filter((q) => q.text.trim()) } : s.type === "features" ? { ...s, items: s.items.filter((x) => x.title.trim() || x.text.trim() || x.image || x.icon) } : s.type === "work" ? { ...s, items: s.items.filter((x) => x.title.trim() || x.text.trim() || x.image) } : s))
    .filter((s) => !(s.type === "banner" && !s.text.trim()) && !(s.type === "about" && !s.text.trim()) && !(s.type === "features" && !s.items.length && !s.intro?.trim()) && !(s.type === "work" && !s.items.length));
}

/** The currency prices show in: the services' money field, else the business's, else CAD. */
export function siteCurrency(bp: Blueprint): string {
  const sc = bp.scheduling;
  const f = sc?.services.price ? bp.tables.find((t) => t.id === sc.services.table)?.fields.find((x) => x.id === sc.services.price) : undefined;
  return (f && f.type === "money" && f.currency) || bp.business.currency || "CAD";
}

/** Every photo the site shows (signed for the browser by the page that renders it). */
export function sitePhotoPaths(bp: Blueprint, cat: { services: { photo?: string }[]; practitioners: { photo?: string }[] } | null, lists?: SiteLists | null): (string | undefined)[] {
  return [
    bp.business.logo?.path,
    bp.business.cover?.path,
    bp.site?.image?.path,
    ...(bp.site?.pages ?? []).map((p) => p.image?.path),
    ...allSiteSections(bp.site).flatMap((x) => ("image" in x && x.image ? [x.image.path] : "images" in x && x.images ? x.images.map((i) => i.path) : x.type === "work" || x.type === "features" ? x.items.flatMap((w) => (w.image ? [w.image.path] : [])) : [])),
    ...allSiteSections(bp.site).flatMap((x) => (x.type === "custom" && x.slots ? Object.values(x.slots).map((i) => i.path) : [])),
    ...(cat?.services.map((x) => x.photo) ?? []),
    ...(cat?.practitioners.map((p) => p.photo) ?? []),
    ...siteListPaths(lists),
  ];
}

// ---------- custom sections ----------

/**
 * The compiled code a page needs for its custom sections, by component id. `library`: the website
 * library parts the component uses (by import name), sent along so the frame can load them; `css`
 * then covers the parts' classes too. Only parts a section actually uses are sent, so pages stay light.
 */
export type SiteCode = Record<string, { compiled: string; css?: string; label: string; library?: Record<string, string> }>;

/** Every section of the website: the home page's, then each landing page's. */
export function allSiteSections(site: Site | undefined): SiteSection[] {
  return [...(site?.sections ?? []), ...(site?.pages ?? []).flatMap((p) => p.sections)];
}

/** Only the components these sections show (default: the home page's), never the app's other screens. */
export function siteCode(bp: Blueprint, sections: SiteSection[] = bp.site?.sections ?? []): SiteCode {
  const used = new Set(sections.flatMap((s) => (s.type === "custom" ? [s.component] : [])));
  return Object.fromEntries((bp.components ?? []).filter((c) => used.has(c.id)).map((c) => [c.id, sectionCode(bp, c)]));
}

/** One component with the library parts it needs. */
export function sectionCode(bp: Blueprint, c: Component): SiteCode[string] {
  const parts = partsFor(bp, c);
  if (!parts.length) return { compiled: c.compiled, label: c.label, ...(c.css ? { css: c.css } : {}) };
  // Styles are built per component; a part without its own falls back to the in-browser compiler for the lot.
  const css = [c, ...parts].every((x) => x.css) ? [c, ...parts].map((x) => x.css).join("\n") : undefined;
  return {
    compiled: c.compiled,
    label: c.label,
    ...(css ? { css } : {}),
    library: Object.fromEntries(parts.map((p) => [p.library!.name, p.compiled])),
  };
}

/**
 * What a custom section can see (useSite()): exactly what the standard site shows — business
 * details, services and prices, team, opening hours — plus its own photos. Never records.
 */
export function siteData(
  bp: Blueprint,
  cat: { services: { id: string; name: string; description?: string; category?: string; price: number | null; durationMin: number; photo?: string }[]; practitioners: { id: string; name: string; photo?: string }[] } | null,
  photos: Record<string, string>,
  o: { booking: boolean; contact: boolean; currency: string; images?: { path: string }[]; lists?: SiteLists | null; content?: Record<string, string>; slots?: Record<string, { path: string }>; order?: Record<string, string[]> },
): SiteData {
  const b = bp.business;
  const url = (p?: string) => (p ? photos[p] : undefined);
  const opt = <K extends string>(k: K, v: string | undefined) => (v ? { [k]: v } : {}) as Partial<Record<K, string>>;
  const hours = bp.scheduling?.hours;
  // A booking site of the business's own (Jane App…): each service and team member carries its link (their own, else the main one).
  const bookUrl = (o: { serviceId?: string; memberId?: string }) => opt("bookUrl", bookingHref(bp, o) ?? undefined);
  return {
    business: { name: b.name, ...opt("phone", b.phone), ...opt("address", b.address), ...opt("logo", url(b.logo?.path)), ...opt("cover", url(b.cover?.path)) },
    services: (cat?.services ?? []).map((x) => ({ id: x.id, name: x.name, price: x.price, durationMin: x.durationMin, ...opt("description", x.description), ...opt("category", x.category), ...opt("photo", url(x.photo)), ...bookUrl({ serviceId: x.id }) })),
    team: (cat?.practitioners ?? []).map((p) => ({ id: p.id, name: p.name, ...opt("photo", url(p.photo)), ...bookUrl({ memberId: p.id }) })),
    hours: hours ? Object.fromEntries(Object.entries(hours).map(([d, r]) => [d, (r ?? []).map(([start, end]) => ({ start, end }))])) : null,
    currency: o.currency,
    images: (o.images ?? []).map((i) => photos[i.path]).filter((u): u is string => !!u),
    booking: o.booking,
    contact: o.contact,
    lists: siteListsForSite(o.lists, photos),
    content: o.content ?? {},
    slots: Object.fromEntries(Object.entries(o.slots ?? {}).flatMap(([k, i]) => (photos[i.path] ? [[k, photos[i.path]]] : []))),
    order: o.order ?? {},
  };
}

/** Where a custom section goes: the home page, or a landing page (made if it doesn't exist yet). */
export type SiteSectionTarget = {
  section: string;
  wholePage?: boolean;
  after?: string;
  title?: string;
  images?: { path: string; name: string }[];
  fonts?: string[];
  /** A landing page (lp_…); a new one also needs slug and pageTitle. */
  page?: string;
  slug?: string;
  pageTitle?: string;
  description?: string;
};

/** Places a section among others: replaces the one with that id, or goes after `after` (else at the end). */
function placeSection<T extends { sections: SiteSection[]; chrome?: "standard" | "none" }>(holder: T, component: string, at: SiteSectionTarget, props?: Record<string, unknown>): T {
  const old = holder.sections.find((s) => s.id === at.section);
  const keep = old?.type === "custom" ? old : undefined;
  const section: SiteSection = {
    id: at.section,
    type: "custom",
    component,
    ...(at.title ? { title: at.title } : keep?.title ? { title: keep.title } : {}),
    ...(props ? { props } : keep?.props ? { props: keep.props } : {}),
    ...(at.images ? { images: at.images } : keep?.images ? { images: keep.images } : {}),
    ...(at.fonts ? { fonts: at.fonts } : keep?.fonts ? { fonts: keep.fonts } : {}),
    // The owner's own words and photos (typed over in the editor) stay when the code is written again.
    ...(keep?.content ? { content: keep.content } : {}),
    ...(keep?.slots ? { slots: keep.slots } : {}),
    ...(keep?.order ? { order: keep.order } : {}),
  } as SiteSection;
  if (at.wholePage) return { ...holder, sections: [section], chrome: "none" };
  const rest = holder.sections.filter((s) => s.id !== at.section);
  let sections: SiteSection[];
  if (old) sections = holder.sections.map((s) => (s.id === at.section ? section : s));
  else {
    const i = at.after ? rest.findIndex((s) => s.id === at.after) : -1;
    sections = i >= 0 ? [...rest.slice(0, i + 1), section, ...rest.slice(i + 1)] : [...rest, section];
  }
  return { ...holder, sections: sections.slice(0, 24) };
}

/**
 * The home page with a component shown as a section: `wholePage` makes it the whole page (its own
 * nav and footer, so Tailor Waves' are hidden); otherwise it replaces the section with that id, or is
 * added after `after` (else at the end). A business without a website gets one, made from its setup.
 */
export function withSiteSection(bp: Blueprint, component: string, at: SiteSectionTarget, props?: Record<string, unknown>): Site {
  return placeSection(bp.site ?? defaultSite(bp), component, at, props);
}

/** The same on a landing page; a page that doesn't exist yet is made (it needs a slug and a title). */
export function withLandingSection(bp: Blueprint, component: string, at: SiteSectionTarget & { page: string }, props?: Record<string, unknown>): SitePage {
  const existing = bp.site?.pages?.find((p) => p.id === at.page);
  const base: SitePage = existing ?? {
    id: at.page,
    slug: at.slug ?? landingSlug(at.pageTitle ?? at.page.slice(3), bp),
    title: at.pageTitle ?? "Landing page",
    ...(at.description ? { description: at.description } : {}),
    sections: [],
  };
  const page = placeSection(base, component, at, props);
  return { ...page, ...(at.pageTitle ? { title: at.pageTitle } : {}), ...(at.description ? { description: at.description } : {}), ...(at.slug && !existing ? { slug: at.slug } : {}) };
}

// ---------- landing pages ----------

/** A free address for a new landing page, from its title ("Winter sale!" → "winter-sale"). */
export function landingSlug(title: string, bp: Blueprint): string {
  const base = title.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "offer";
  const taken = new Set([...(bp.site?.pages ?? []).map((p) => p.slug), ...RESERVED_PAGE_SLUGS]);
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

/** A free lp_… id for a new landing page. */
export function landingId(slug: string, bp: Blueprint): string {
  const base = `lp_${slug.replace(/-/g, "_").slice(0, 34)}`;
  const taken = new Set((bp.site?.pages ?? []).map((p) => p.id));
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}_${n}`;
  return id;
}

/**
 * A first version of a landing page for one offer: a top banner with the offer and one action
 * (book, or the contact form), the live services when booking is on, and the contact form. The
 * owner (or the assistant) designs it from there.
 */
export function newLandingPage(bp: Blueprint, o: { title: string; offer?: string; slug?: string }): SitePage {
  const slug = o.slug || landingSlug(o.title, bp);
  const id = landingId(slug, bp);
  const n = id.slice(3);
  const booking = !!bp.scheduling;
  const contact = !!(bp.site?.contact ?? contactTarget(bp));
  const sections: SiteSection[] = [
    { id: `sec_${n}_hero`.slice(0, 44), type: "hero", title: o.title.slice(0, 120), ...(o.offer ? { subtitle: o.offer.slice(0, 300) } : {}), ...(takesBookings(bp) ? { cta: "book" as const } : contact ? { cta: "contact" as const } : {}) },
    ...(booking ? [{ id: `sec_${n}_services`.slice(0, 44), type: "services" as const, title: "Book now" }] : []),
    ...(contact ? [{ id: `sec_${n}_contact`.slice(0, 44), type: "contact" as const, title: booking ? "Questions? Get in touch" : "Claim this offer", intro: booking ? undefined : "Leave your details and we’ll get back to you." }] : []),
  ];
  return { id, slug, title: o.title.slice(0, 80), ...(o.offer ? { description: o.offer.slice(0, 200) } : {}), sections };
}

/**
 * Where a lead came from, for the lead's record: the landing page and the ad or post's UTM tags
 * ("Winter sale page · instagram / story / dec-promo"). Empty for the home page without tags.
 */
export function leadSource(page: { title: string } | null, utm: { source?: string; medium?: string; campaign?: string }): string {
  const tags = [utm.source, utm.medium, utm.campaign].map((x) => (x ?? "").replace(/[^\w .:@-]/g, "").trim().slice(0, 60)).filter(Boolean);
  return [page ? `${page.title} page` : tags.length ? "Website" : "", tags.join(" / ")].filter(Boolean).join(" · ").slice(0, 200);
}

/** The contact table's field for where a lead came from ("Source", "Campaign", "How did you hear…"), if it has one. */
export function sourceField(bp: Blueprint): string | undefined {
  const c = bp.site?.contact;
  const t = c ? bp.tables.find((x) => x.id === c.table) : undefined;
  return t?.fields.find((f) => (f.type === "text" || f.type === "long_text") && /source|campaign|channel|hear|referr/i.test(f.label))?.id;
}

/**
 * Whether a landing page's offer is over: worked out from its end date and the business's today
 * whenever it's shown (never stored), so an ended offer can't keep running in an ad.
 */
export function offerState(page: { endsOn?: string }, tz: string, now = new Date()): { state: "open" | "ended"; daysLeft?: number } {
  if (!page.endsOn) return { state: "open" };
  const today = isoDate(localToday(now, tz));
  if (today > page.endsOn) return { state: "ended" };
  const days = Math.round((Date.parse(`${page.endsOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return { state: "open", daysLeft: days };
}

/** A copy of a landing page for the next campaign or a variant: new id, address and section ids. */
export function duplicateLandingPage(bp: Blueprint, page: SitePage): SitePage {
  const slug = landingSlug(`${page.slug}-copy`, bp);
  const id = landingId(slug, bp);
  const taken = new Set(allSiteSections(bp.site).map((x) => x.id));
  const n = id.slice(3, 24);
  const sections = page.sections.map((sec, i) => {
    const kind = sec.id.replace(/^sec_/, "").split("_").pop() || sec.type;
    let sid = `sec_${n}_${kind}`.slice(0, 44);
    for (let k = 2; taken.has(sid); k++) sid = `sec_${n}_${i}_${k}`.slice(0, 44);
    taken.add(sid);
    return { ...structuredClone(sec), id: sid };
  });
  const copy: SitePage = { ...structuredClone(page), id, slug, title: `${page.title} (copy)`.slice(0, 80), sections };
  delete copy.endsOn;
  return copy;
}
