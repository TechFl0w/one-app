import type { Blueprint, SiteSection } from "@/schema/blueprint";
import { draftBlueprint } from "./siteDraft";
import { siteFacts } from "./siteFacts";
import { templateFor } from "./siteTemplates";

const HERO_LOOK: Record<string, string> = {
  photo: "a full-width photo with the words over it",
  split: "the words beside a photo",
  centered: "centred words",
  type: "large words with no photo",
  band: "a dark band",
};
const FACTS_LOOK: Record<string, string> = {
  card: "a white card over the bottom of the opening photo",
  line: "a thin line of facts under the opening",
  strip: "a strip of facts under the opening",
  band: "a dark band of facts under the opening",
};

export interface OutlinePart {
  /** Where it is, in the words an owner would use ("the strip under the opening", "the FAQ"). */
  part: string;
  id?: string;
  /** Empty, half-empty or odd things the owner may be pointing at. */
  issues: string[];
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function sectionPart(s: SiteSection): OutlinePart {
  const name = s.title ? `"${s.title}"` : "";
  const issues: string[] = [];
  switch (s.type) {
    case "hero":
      if (!s.subtitle?.trim()) issues.push("no line under the heading");
      return { part: "the opening (top of the page)", id: s.id, issues };
    case "features": {
      const what = s.questions ? "questions" : "cards";
      if (!s.items.length) issues.push(`no ${what}: the section shows only its heading`);
      else if (s.items.length === 1 && !s.questions) issues.push("only 1 card, so the row looks half empty");
      if (s.items.some((x) => !x.title.trim() || !x.text.trim())) issues.push(`a ${what === "cards" ? "card" : "question"} with an empty title or text`);
      return { part: `${s.questions ? "questions (FAQ)" : s.numbered ? "numbered steps" : "cards"} ${name}`.trim(), id: s.id, issues };
    }
    case "work":
      if (!s.items.length) issues.push("no pieces of work yet");
      else {
        const noPhoto = s.items.filter((x) => !x.image).length;
        if (noPhoto) issues.push(`${plural(noPhoto, "piece")} without a photo (shows a plain block)`);
      }
      return { part: `recent work ${name}`.trim(), id: s.id, issues };
    case "gallery":
      if (!s.images.length) issues.push("no photos");
      return { part: `photo gallery ${name}`.trim(), id: s.id, issues };
    case "reviews":
      if (!s.quotes.length) issues.push("no reviews");
      return { part: `reviews ${name}`.trim(), id: s.id, issues };
    case "about":
      if (!s.text.trim()) issues.push("no text");
      if (!s.image) issues.push("no photo");
      return { part: `about ${name}`.trim(), id: s.id, issues };
    case "banner":
      if (!s.text.trim()) issues.push("no text");
      return { part: "notice banner", id: s.id, issues };
    case "cta":
      if (!s.text?.trim()) issues.push("no line under the heading");
      return { part: `closing band with one button ${name}`.trim(), id: s.id, issues };
    case "services":
      return { part: `services and prices ${name} (live from the booking setup)`.trim(), id: s.id, issues };
    case "team":
      return { part: `team ${name} (live from the staff list)`.trim(), id: s.id, issues };
    case "hours":
      return { part: "opening hours, address and phone", id: s.id, issues };
    case "contact":
      return { part: `contact form ${name}`.trim(), id: s.id, issues };
    case "custom":
      return { part: `custom section ${name} (${s.component})`.trim(), id: s.id, issues };
  }
}

/**
 * The website as a visitor sees it, top to bottom, in the owner's words: which template and
 * opening it has, the facts under the opening and the ones that don't show (and why), and every
 * section with anything empty or half empty. So when the owner says "the right side of that strip
 * looks odd" the assistant can tell which part they mean and fix it.
 */
export function siteOutline(bp: Blueprint, sections: SiteSection[], template: string | undefined, has: { booking: boolean; contact: boolean }) {
  const t = templateFor(template);
  const shown = sections.filter((s) => !s.hidden);
  const facts = siteFacts(bp, shown, has);
  const hero = shown.find((s) => s.type === "hero");
  const factIssues: string[] = [];
  if (hero) {
    if (!facts.shown.length) factIssues.push("no facts show, so the strip is left out");
    else if (facts.shown.length < 4) factIssues.push(`${plural(facts.shown.length, "fact")} of 4; the strip narrows to fit them`);
  }
  const parts: OutlinePart[] = [];
  for (const s of sections) {
    // Hidden by the owner: on the page for them only, so nothing in it shows to visitors.
    if (s.hidden) {
      parts.push({ part: `${sectionPart(s).part} (hidden from visitors by the owner)`, id: s.id, issues: [] });
      continue;
    }
    parts.push(sectionPart(s));
    if (s.type === "hero")
      parts.push({
        part: `the facts under the opening: ${FACTS_LOOK[t.layout.facts]}`,
        id: s.id,
        issues: [...factIssues, ...facts.gaps.map((g) => (g.why === "hidden" ? `"${g.label}" hidden by the owner` : `"${g.label}" missing: needs ${g.fill}`))],
      });
  }
  return {
    template: `${t.label}: the opening is ${HERO_LOOK[t.layout.hero]}`,
    facts_under_opening: facts.shown.map((f) => `${f.label}: ${f.value}`),
    parts,
    notes: [
      "Dashed boxes such as \"A line under the title\" or \"+ Add\" only show to the owner while editing; visitors never see them.",
      "Facts under the opening come from the business itself: Based in (address), Open (booking or opening hours), Booking or Quotes (online booking, or a contact form for a business that quotes), Call (phone). Hide one with setSite, hero hideFacts [\"place\" | \"open\" | \"book\" | \"call\"] (\"place\" also hides the town shown at the top of the opening); fill a missing one with updateBusiness (address, phone) or the hours.",
    ],
  };
}

/** One line per part with something empty, for the setup summary the assistant always sees. */
export function siteOutlineLines(bp: Blueprint): string[] {
  if (!bp.site) return [];
  const site = draftBlueprint(bp).site!;
  const o = siteOutline(bp, site.sections, site.template, { booking: !!bp.scheduling, contact: !!site.contact });
  const flagged = o.parts.filter((p) => p.issues.length);
  return [
    `Website look: ${o.template}. Facts under the opening: ${o.facts_under_opening.join(" · ") || "none"}.`,
    ...(flagged.length ? ["Website parts that look empty or half empty (read_site has the whole outline):", ...flagged.map((p) => `- ${p.part}${p.id ? ` (${p.id})` : ""}: ${p.issues.join("; ")}`)] : []),
  ];
}
