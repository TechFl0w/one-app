import type { Site, SitePage, SiteSection } from "@/schema/blueprint";

/** At most this many cards, questions, pieces of work or reviews in one section. */
export const MAX_SITE_ITEMS = 12;

type Img = { path: string; name: string };
const blank = () => ({ title: "", text: "" });

/** The sections an owner can add on the page, in the order the menu shows them. */
export const SITE_SECTION_KINDS = [
  { kind: "points", label: "Cards side by side", hint: "Reasons, what to expect", make: (id: string): SiteSection => ({ id, type: "features", title: "Why people choose us", items: [blank(), blank(), blank()] }) },
  { kind: "steps", label: "Steps", hint: "How it works", make: (id: string): SiteSection => ({ id, type: "features", title: "How it works", numbered: true, items: [blank(), blank(), blank()] }) },
  { kind: "faq", label: "Questions and answers", hint: "What people often ask", make: (id: string): SiteSection => ({ id, type: "features", title: "Questions people ask", questions: true, items: [blank(), blank()] }) },
  { kind: "work", label: "Recent work", hint: "Photos with a short story", make: (id: string): SiteSection => ({ id, type: "work", title: "Recent work", items: [blank()] }) },
  { kind: "gallery", label: "Photo gallery", hint: "A few photos", make: (id: string): SiteSection => ({ id, type: "gallery", title: "Our work", images: [] }) },
  { kind: "reviews", label: "Reviews", hint: "What clients say", make: (id: string): SiteSection => ({ id, type: "reviews", title: "What clients say", quotes: [{ text: "", name: "" }] }) },
  { kind: "about", label: "About", hint: "Your story", make: (id: string): SiteSection => ({ id, type: "about", title: "About us", text: "" }) },
  { kind: "banner", label: "Notice", hint: "A special or a notice", make: (id: string): SiteSection => ({ id, type: "banner", text: "" }) },
  { kind: "cta", label: "Closing band", hint: "One big button", make: (id: string): SiteSection => ({ id, type: "cta", title: "Ready when you are", cta: "contact" }) },
  { kind: "contact", label: "Contact form", hint: "People send you a message", make: (id: string): SiteSection => ({ id, type: "contact", title: "Get in touch" }) },
  { kind: "services", label: "Services and prices", hint: "From your booking setup", make: (id: string): SiteSection => ({ id, type: "services", title: "Services & prices" }) },
  { kind: "team", label: "Team", hint: "From your staff list", make: (id: string): SiteSection => ({ id, type: "team", title: "Meet the team" }) },
  { kind: "hours", label: "Hours and address", hint: "From your settings", make: (id: string): SiteSection => ({ id, type: "hours", title: "Visit us" }) },
] as const;
export type SiteSectionKind = (typeof SITE_SECTION_KINDS)[number]["kind"];

/** A section's name as the owner sees it ("Questions and answers", "Closing band"). */
export function sectionLabel(s: SiteSection): string {
  switch (s.type) {
    case "hero": return "Top of the page";
    case "features": return s.questions ? "Questions and answers" : s.numbered ? "Steps" : "Cards";
    case "work": return "Recent work";
    case "gallery": return "Photo gallery";
    case "reviews": return "Reviews";
    case "about": return "About";
    case "banner": return "Notice";
    case "cta": return "Closing band";
    case "contact": return "Contact form";
    case "services": return "Services and prices";
    case "team": return "Team";
    case "hours": return "Hours and address";
    case "custom": return "Custom section";
  }
}

/** A free section id: unique across the whole website, and a landing page's carry its own id. */
export function newSectionId(site: Pick<Site, "sections" | "pages">, current: SiteSection[], kind: string, page?: Pick<SitePage, "id">): string {
  const taken = new Set([...site.sections, ...(site.pages ?? []).flatMap((p) => p.sections), ...current].map((s) => s.id));
  const pre = page ? `sec_${page.id.slice(3, 24)}_${kind}` : `sec_${kind}`;
  let n = 1;
  while (taken.has(`${pre}_${n}`)) n++;
  return `${pre}_${n}`;
}

/** What the owner does to a section or one of its items, on the page. */
export type SiteEditOp =
  | { op: "hide" }
  | { op: "show" }
  | { op: "remove" }
  | { op: "move"; by: -1 | 1 }
  | { op: "ground"; ground: "white" | "soft" | "brand" | null }
  | { op: "button"; cta: "book" | "contact" | "call" | null }
  | { op: "numbered"; on: boolean }
  | { op: "photo"; image: Img | null }
  /** A custom section's own photo for its <SitePhoto id> part; null puts back the photo in its code. */
  | { op: "slot"; key: string; image: Img | null }
  | { op: "addPhotos"; images: Img[] }
  | { op: "removePhoto"; index: number }
  | { op: "item"; index: number; action: "up" | "down" | "copy" | "delete" }
  | { op: "addItem"; after?: number }
  | { op: "media"; index: number; media: { icon: string } | { image: Img } | null };

const swap = <T,>(xs: T[], i: number, j: number) => {
  if (i < 0 || j < 0 || i >= xs.length || j >= xs.length) return xs;
  const c = [...xs];
  [c[i], c[j]] = [c[j], c[i]];
  return c;
};

/** The list a section's items live in (cards, questions, work, reviews), under its own name. */
function listOf(s: SiteSection): { key: "items" | "quotes"; list: unknown[]; empty: () => unknown } | null {
  if (s.type === "features") return { key: "items", list: s.items, empty: blank };
  if (s.type === "work") return { key: "items", list: s.items, empty: blank };
  if (s.type === "reviews") return { key: "quotes", list: s.quotes, empty: () => ({ text: "", name: "" }) };
  return null;
}

/**
 * One change made on the page: hide or show a section, move it, take it off, give it a ground, or
 * move, copy, add or delete one of its cards, questions, pieces of work or reviews, or give a card
 * a photo or an icon. Anything that doesn't fit the section changes nothing. The opening stays.
 */
export function editSection(sections: SiteSection[], id: string, e: SiteEditOp): SiteSection[] {
  const at = sections.findIndex((s) => s.id === id);
  if (at < 0) return sections;
  const s = sections[at];
  const put = (next: SiteSection) => sections.map((x, n) => (n === at ? next : x));
  const without = <K extends string>(x: SiteSection, k: K) => {
    const c = { ...x } as Record<string, unknown>;
    delete c[k];
    return c as unknown as SiteSection;
  };
  switch (e.op) {
    case "hide":
      return s.type === "hero" ? sections : put({ ...s, hidden: true });
    case "show":
      return put(without(s, "hidden"));
    case "remove":
      return s.type === "hero" ? sections : sections.filter((_, n) => n !== at);
    case "move": {
      const to = at + e.by;
      // The opening stays on top.
      if (s.type === "hero" || to < 0 || to >= sections.length || sections[to].type === "hero") return sections;
      return swap(sections, at, to);
    }
    case "ground":
      return e.ground ? put({ ...s, ground: e.ground }) : put(without(s, "ground"));
    case "button":
      if (s.type !== "hero" && s.type !== "cta") return sections;
      return e.cta ? put({ ...s, cta: e.cta }) : put(without(s, "cta"));
    case "numbered":
      if (s.type !== "features" || s.questions) return sections;
      return e.on ? put({ ...s, numbered: true }) : put(without(s, "numbered"));
    case "photo":
      if (s.type !== "hero" && s.type !== "about" && s.type !== "cta") return sections;
      return e.image ? put({ ...s, image: e.image }) : put(without(s, "image"));
    case "slot": {
      if (s.type !== "custom" || !/^[a-z][a-z0-9_]{0,48}$/.test(e.key)) return sections;
      const { [e.key]: _old, ...rest } = s.slots ?? {};
      void _old;
      const slots = e.image ? { ...rest, [e.key]: e.image } : rest;
      return put(Object.keys(slots).length ? { ...s, slots } : without(s, "slots"));
    }
    case "addPhotos":
      return s.type === "gallery" ? put({ ...s, images: [...s.images, ...e.images].slice(0, 24) }) : sections;
    case "removePhoto":
      return s.type === "gallery" ? put({ ...s, images: s.images.filter((_, n) => n !== e.index) }) : sections;
    case "addItem": {
      const l = listOf(s);
      if (!l || l.list.length >= MAX_SITE_ITEMS) return sections;
      const i = e.after === undefined ? l.list.length : Math.min(e.after + 1, l.list.length);
      return put({ ...s, [l.key]: [...l.list.slice(0, i), l.empty(), ...l.list.slice(i)] } as SiteSection);
    }
    case "item": {
      const l = listOf(s);
      if (!l || !l.list[e.index]) return sections;
      const i = e.index;
      const list =
        e.action === "up" ? swap(l.list, i, i - 1)
        : e.action === "down" ? swap(l.list, i, i + 1)
        : e.action === "copy" ? (l.list.length >= MAX_SITE_ITEMS ? l.list : [...l.list.slice(0, i + 1), structuredClone(l.list[i]), ...l.list.slice(i + 1)])
        : l.list.filter((_, n) => n !== i);
      return put({ ...s, [l.key]: list } as SiteSection);
    }
    case "media": {
      // Recent work takes a photo (no icon).
      if (s.type === "work") {
        if (!s.items[e.index] || (e.media && !("image" in e.media))) return sections;
        return put({ ...s, items: s.items.map((x, n) => (n !== e.index ? x : e.media && "image" in e.media ? { ...x, image: e.media.image } : (({ image: _p, ...rest }) => (void _p, rest))(x))) });
      }
      if (s.type !== "features" || !s.items[e.index]) return sections;
      const items = s.items.map((x, n) => {
        if (n !== e.index) return x;
        const { icon: _i, image: _p, ...rest } = x;
        void _i;
        void _p;
        return e.media ? { ...rest, ...e.media } : rest;
      });
      return put({ ...s, items });
    }
  }
}

/** A new section of this kind, put right after the one with afterId (at the top when it isn't there). */
export function addSection(sections: SiteSection[], afterId: string | null, kind: SiteSectionKind, id: string): SiteSection[] {
  const k = SITE_SECTION_KINDS.find((x) => x.kind === kind);
  if (!k) return sections;
  const at = afterId ? sections.findIndex((s) => s.id === afterId) : -1;
  // Never above the opening.
  const i = at >= 0 ? at + 1 : sections[0]?.type === "hero" ? 1 : 0;
  return [...sections.slice(0, i), k.make(id), ...sections.slice(i)];
}
