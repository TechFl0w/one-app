import { z } from "zod";
import type { Blueprint, Site, SiteSection } from "@/schema/blueprint";
import type { Operation } from "@/schema/changeSet";
import { applyChangeSet } from "./changeSet";
import { DRAFT_OPS, draftBlueprint, draftFromVirtual, liveContent } from "./siteDraft";
import { siteOutline } from "./siteOutline";

/**
 * The assistant's way to change the lists on a built website: questions and answers, the cards
 * of a features section and recent work. While a draft is open the change goes in the draft
 * (visitors see it once the owner publishes); otherwise it goes live, like the owner's own edit.
 */

const Img = z.strictObject({ path: z.string().min(1).max(500), name: z.string().max(255) });
const Item = z.strictObject({
  title: z.string().max(80).describe("The question, or the card's / piece's title"),
  text: z.string().max(2000).describe("The answer, or the card's text (up to 300 characters), or the story a visitor reads when they click a piece of work (up to 2000)"),
  image: Img.optional().describe("Recent work only: a photo the owner attached in the chat (its saved { path, name })."),
});
const Keep = z.strictObject({ keep: z.int().min(1).max(12).describe("Keep item number N (as listed under Website lists) exactly as it is, photo included") });

export const SiteListEdit = z.strictObject({
  section: z.string().regex(/^sec_[a-z0-9_]{1,40}$/).describe("The section's id, as listed under Website lists"),
  title: z.string().max(120).optional().describe("A new heading for the section"),
  intro: z.string().max(500).optional().describe("A new line under the heading"),
  items: z
    .array(z.union([Keep, Item]))
    .max(12)
    .optional()
    .describe("The WHOLE new list, in order: { keep: N } for each item that stays as it is, a new { title, text } for new or changed ones. Leave an item out to remove it."),
});
export type SiteListEdit = z.infer<typeof SiteListEdit>;

type ListSection = Extract<SiteSection, { type: "features" | "work" }>;
const isList = (s: SiteSection): s is ListSection => s.type === "features" || s.type === "work";

/** A photo from the business's own website or chat uploads (foreign paths are never shown anyway). */
const photoOk = (p: string) => {
  const parts = p.split("/");
  return parts.length === 4 && ["site", "chat"].includes(parts[1]) && parts.every((x) => x && x !== "." && x !== "..");
};

function edited(s: ListSection, e: SiteListEdit): ListSection {
  const one = (t: string) => t.replace(/\s+/g, " ").trim();
  const story = (t: string) => t.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  let next: ListSection = { ...s };
  if (e.title !== undefined) next = { ...next, title: one(e.title) || undefined };
  if (e.intro !== undefined) next = { ...next, intro: one(e.intro) || undefined };
  if (e.items) {
    const old = s.items as { title: string; text: string; image?: { path: string; name: string }; page?: string }[];
    /** A changed item keeps its page link when its title stays the same. */
    const linkOf = (title: string) => old.find((o) => o.page && o.title.trim().toLowerCase() === one(title).toLowerCase())?.page;
    const items = e.items.map((x, i) => {
      if ("keep" in x) {
        const o = old[x.keep - 1];
        if (!o) throw new Error(`Item ${i + 1}: there's no item ${x.keep} to keep (the section has ${old.length}).`);
        return o;
      }
      if (s.type === "features") {
        if (x.image) throw new Error("Only recent work has photos.");
        const text = one(x.text);
        if (text.length > 300) throw new Error(`Item ${i + 1}: keep the text under 300 characters (it's ${text.length}).`);
        const page = linkOf(x.title);
        return { title: one(x.title), text, ...(page ? { page } : {}) };
      }
      if (x.image && !photoOk(x.image.path)) throw new Error(`Item ${i + 1}: use a photo the owner attached in the chat (its saved path).`);
      const page = linkOf(x.title);
      return { title: one(x.title), text: story(x.text), ...(x.image ? { image: x.image } : {}), ...(page ? { page } : {}) };
    });
    next = { ...next, items: items.filter((x) => x.title || x.text || ("image" in x && x.image)) } as ListSection;
  }
  return next;
}

function withEdit(site: Site, e: SiteListEdit): Site {
  let found: SiteSection | undefined;
  const map = (xs: SiteSection[]) =>
    xs.map((s) => {
      if (s.id !== e.section) return s;
      found = s;
      return isList(s) ? edited(s, e) : s;
    });
  const out = { ...site, sections: map(site.sections), ...(site.pages ? { pages: site.pages.map((p) => ({ ...p, sections: map(p.sections) })) } : {}) };
  if (!found) throw new Error(`There's no section ${e.section} on the website. Use one listed under Website lists.`);
  if (!isList(found)) throw new Error(`${e.section} isn't a list (it's ${found.type}). Change it with change_setup setSite.`);
  return out;
}

/** The change to make: into the draft when one is open, else straight to the live site. */
export function siteListOps(bp: Blueprint, e: SiteListEdit): { ops: Operation[]; inDraft: boolean } {
  if (!bp.site) throw new Error("There's no website yet.");
  const d = bp.site.draft;
  if (d) {
    const virtual = draftBlueprint(bp);
    const site = withEdit(virtual.site as Site, e);
    return { ops: [{ op: "setSiteDraft", draft: draftFromVirtual(bp, { ...virtual, site }, d) }], inDraft: true };
  }
  return { ops: [{ op: "setSite", site: withEdit(liveContent(bp.site) as Site, e) }], inDraft: false };
}

/** The lists as the assistant sees them (the draft's when one is open), with item numbers for `keep`. */
export function siteListLines(bp: Blueprint): string[] {
  if (!bp.site) return [];
  const site = draftBlueprint(bp).site!;
  const where = [{ name: "Home page", sections: site.sections }, ...(site.pages ?? []).map((p) => ({ name: `page ${p.id} "${p.title}"${p.menu ? ` (in the top menu as "${p.menu}")` : ""}`, sections: p.sections }))];
  const out: string[] = [];
  for (const w of where)
    for (const s of w.sections.filter(isList)) {
      const kind = s.type === "work" ? "recent work" : s.questions ? "questions and answers" : "cards";
      const all = s.type === "work" && s.page ? `, links to ${s.page} (all the work)` : "";
      out.push(`- ${s.id} (${kind}, ${w.name})${s.title ? ` "${s.title}"` : ""}${all}:`);
      (s.items as { title: string; text: string; image?: unknown; page?: string }[]).forEach((x, i) => {
        const t = x.text.length > 160 ? `${x.text.slice(0, 160)}…` : x.text;
        out.push(`  ${i + 1}. ${x.title || "(no title)"}: ${t.replace(/\n+/g, " ")}${x.image ? " [photo]" : ""}${x.page ? ` → ${x.page}` : ""}`);
      });
      if (!s.items.length) out.push("  (empty)");
    }
  if (!out.length) return [];
  return [`Website lists${bp.site.draft ? " (as in the open draft)" : ""}, changed with edit_site_list:`, ...out];
}

/**
 * While a website draft is open, the assistant's website changes (setSite, landing pages) go in the
 * draft like the owner's own edits, so visitors don't see half-done work. Null when there's no
 * draft or the change touches more than the website (then it's applied as usual).
 */
export function opsIntoDraft(bp: Blueprint, ops: Operation[]): Operation[] | null {
  const d = bp.site?.draft;
  if (!d || !ops.length || ops.some((o) => !DRAFT_OPS.has(o.op))) return null;
  if (ops.some((o) => o.op === "setSite" && !o.site)) return null;
  const virtual = applyChangeSet(draftBlueprint(bp), { baseVersion: bp.version, source: "ai", ops }).blueprint;
  return [{ op: "setSiteDraft", draft: draftFromVirtual(bp, virtual, d) }];
}

/** The whole website as the assistant should edit it: the draft when one is open, else the live site. */
export function siteForAssistant(bp: Blueprint) {
  if (!bp.site) return { website: "none yet" };
  const full = draftBlueprint(bp).site as Site;
  const whole = liveContent(full);
  // A big website (many pages) doesn't fit in one reply: then the pages come as an index, read one with page.
  const long = JSON.stringify(whole).length > 30_000;
  const site = long
    ? { ...whole, pages: (whole.pages ?? []).map((p) => ({ id: p.id, title: p.title, slug: p.slug, ...(p.menu ? { menu: p.menu } : {}), sections: p.sections.map((s) => `${s.id} (${s.type}${"title" in s && s.title ? `: ${s.title}` : ""})`) })) }
    : whole;
  return {
    in_draft: !!bp.site.draft,
    published: !!bp.site.enabled,
    // What a visitor sees, top to bottom, with the empty or half-empty parts, to match the owner's own words to.
    page_outline: siteOutline(bp, full.sections, full.template, { booking: !!bp.scheduling, contact: !!full.contact }),
    site,
    ...(long ? { pages_in_short: "The pages are listed in short here: read_site with page (its lp_ id) gives one page's sections in full." } : {}),
    how_to_change:
      "One section (its words, photo, items, layout), adding, removing or moving a section on the home page or any page: edit_site_section, which keeps everything else exactly as it is. Lists (questions, cards, recent work): edit_site_list. Only for the site's style or many sections at once: change_setup setSite with the WHOLE site as read here, every section and its words kept." +
      (bp.site.draft ? " The draft is open, so the change goes in the draft." : ""),
  };
}
