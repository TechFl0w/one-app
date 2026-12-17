import { z } from "zod";
import { SiteSection, type Blueprint, type Site } from "@/schema/blueprint";
import type { Operation } from "@/schema/changeSet";
import { draftBlueprint, draftFromVirtual, liveContent } from "./siteDraft";

/**
 * The assistant's way to change ONE section of the built website (home or a page) without sending
 * the whole site or page back: the rest stays exactly as it is, photos and links included. Before
 * this, every change rewrote the page from what the assistant had read, and a long site read back
 * cut off, so photos it hadn't seen were lost.
 */

const SecId = z.string().regex(/^sec_[a-z0-9_]{1,40}$/);
const Where = z.union([z.literal("home"), z.string().regex(/^lp_[a-z0-9_]{1,40}$/)]);

export const SiteSectionEdit = z.strictObject({
  page: Where.optional().describe('Where the section is: "home" (the default) or the page\'s lp_ id from read_site'),
  section: SecId.optional().describe("The section to change or remove (its sec_ id from read_site). Leave out to add one."),
  set: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("Only the fields to change, with their new values (title, text, subtitle, items, image, …); null takes a field away. Everything else in the section stays."),
  remove: z.boolean().optional().describe("true takes the section off the page"),
  add: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("A whole new section ({ id: \"sec_…\" (new), type, … }) to put on the page"),
  after: z.union([SecId, z.literal("start")]).optional().describe("With add: the section it goes after (\"start\" for the top); leave out for the end"),
  move: z.union([SecId, z.literal("start")]).optional().describe("Move the section to just after this one (\"start\" for the top)"),
});
export type SiteSectionEdit = z.infer<typeof SiteSectionEdit>;

const why = (e: z.ZodError) => e.issues.slice(0, 4).map((x) => `${x.path.join(".") || "section"}: ${x.message}`).join("; ");

function parse(raw: unknown): SiteSection {
  const r = SiteSection.safeParse(raw);
  if (!r.success) throw new Error(`That section isn't valid: ${why(r.error)}`);
  return r.data;
}

function place(xs: SiteSection[], s: SiteSection, after: string | undefined): SiteSection[] {
  if (after === undefined) return [...xs, s];
  if (after === "start") return [s, ...xs];
  const i = xs.findIndex((x) => x.id === after);
  if (i < 0) throw new Error(`There's no section ${after} on that page.`);
  return [...xs.slice(0, i + 1), s, ...xs.slice(i + 1)];
}

/** The page's sections after the edit, and what was done (for the owner). */
export function editSections(xs: SiteSection[], e: SiteSectionEdit, allIds: Set<string>): { sections: SiteSection[]; did: string } {
  if (e.add) {
    if (e.section || e.set || e.remove || e.move) throw new Error("Add a section on its own (no section, set, remove or move with it).");
    const s = parse(e.add);
    if (allIds.has(s.id)) throw new Error(`${s.id} is already on the website: give the new section a new id.`);
    return { sections: place(xs, s, e.after), did: `added ${s.type}` };
  }
  if (!e.section) throw new Error("Say which section (its sec_ id from read_site), or add one.");
  const i = xs.findIndex((x) => x.id === e.section);
  if (i < 0) throw new Error(`There's no section ${e.section} on that page. Use one from read_site (with the page).`);
  if (e.remove) {
    if (e.set || e.move) throw new Error("Remove a section on its own.");
    return { sections: xs.filter((x) => x.id !== e.section), did: `removed ${xs[i].type}` };
  }
  let s = xs[i];
  if (e.set) {
    if ("id" in e.set || "type" in e.set) throw new Error("A section keeps its id and type: remove it and add a new one instead.");
    const next: Record<string, unknown> = { ...s };
    for (const [k, v] of Object.entries(e.set)) {
      if (v === null) delete next[k];
      else next[k] = v;
    }
    s = parse(next);
  }
  let out = xs.map((x, j) => (j === i ? s : x));
  if (e.move !== undefined) {
    if (e.move === e.section) throw new Error("A section can't go after itself.");
    out = place(
      out.filter((x) => x.id !== e.section),
      s,
      e.move,
    );
  }
  if (!e.set && e.move === undefined) throw new Error("Nothing to change: send set, remove or move.");
  return { sections: out, did: `changed ${s.type}` };
}

function withEdit(site: Site, e: SiteSectionEdit): { site: Site; did: string } {
  const page = e.page ?? "home";
  const allIds = new Set([...site.sections, ...(site.pages ?? []).flatMap((p) => p.sections)].map((s) => s.id));
  if (page === "home") {
    const r = editSections(site.sections, e, allIds);
    return { site: { ...site, sections: r.sections }, did: r.did };
  }
  const p = site.pages?.find((x) => x.id === page);
  if (!p) throw new Error(`There's no page ${page}. Use a page id from read_site.`);
  const r = editSections(p.sections, e, allIds);
  return { site: { ...site, pages: site.pages!.map((x) => (x.id === page ? { ...x, sections: r.sections } : x)) }, did: r.did };
}

/** The change to make: into the draft when one is open, else straight to the live site. */
export function siteSectionOps(bp: Blueprint, e: SiteSectionEdit): { ops: Operation[]; inDraft: boolean; did: string } {
  if (!bp.site) throw new Error("There's no website yet.");
  const d = bp.site.draft;
  if (d) {
    const virtual = draftBlueprint(bp);
    const r = withEdit(virtual.site as Site, e);
    return { ops: [{ op: "setSiteDraft", draft: draftFromVirtual(bp, { ...virtual, site: r.site }, d) }], inDraft: true, did: r.did };
  }
  const r = withEdit(liveContent(bp.site) as Site, e);
  return { ops: [{ op: "setSite", site: r.site }], inDraft: false, did: r.did };
}

/** read_site for one page: its sections in full (the whole site can be too long to read back in one go). */
export function sitePageForAssistant(bp: Blueprint, page: string) {
  if (!bp.site) return { website: "none yet" };
  const site = draftBlueprint(bp).site as Site;
  if (page === "home") return { page: "home", sections: site.sections };
  const p = site.pages?.find((x) => x.id === page);
  if (!p) throw new Error(`There's no page ${page}. Pages: ${(site.pages ?? []).map((x) => `${x.id} "${x.title}"`).join(", ") || "none"}.`);
  return { page: p.id, ...p };
}
