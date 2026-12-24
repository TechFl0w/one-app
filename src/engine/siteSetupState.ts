import { z } from "zod";
import { SITE_PARTS, type SiteLists, type SitePart } from "@/engine/siteStart";
import type { SiteWords } from "@/engine/siteTemplates";

/**
 * The website setup the owner has open (Website › Make your website), as the assistant sees it.
 * The browser sends it with each chat message while the setup is open; the assistant changes it
 * with edit_site_setup and the browser shows the result straight away. Nothing here is saved until
 * the owner builds the website.
 */
const PART_IDS = SITE_PARTS.map((p) => p.id) as [SitePart, ...SitePart[]];
const Part = z.enum(PART_IDS);
const Img = z.strictObject({ path: z.string().min(1).max(500), name: z.string().max(255) });
const Item = z.strictObject({ title: z.string().max(200), text: z.string().max(600) });
const Work = z.strictObject({ title: z.string().max(200), text: z.string().max(4000), image: Img.optional() });

export const SiteSetupState = z.strictObject({
  /** Which step is open: 1 Template, 2 Design. */
  step: z.int().min(1).max(2),
  words: z.strictObject({ headline: z.string().max(200), line: z.string().max(400), about: z.string().max(4000) }),
  /** The parts ticked to go on the page. */
  parts: z.array(Part).max(SITE_PARTS.length),
  /** The parts that can work for this business (the others aren't offered). */
  available: z.array(Part).max(SITE_PARTS.length),
  lists: z.strictObject({ faq: z.array(Item).max(12), services: z.array(Item).max(12), work: z.array(Work).max(12) }),
  /** Services come live from the app's bookings, so there are no service cards to edit. */
  liveServices: z.boolean(),
});
export type SiteSetupState = z.infer<typeof SiteSetupState>;

/** The setup sent with a message, checked; anything malformed is ignored (the chat still works). */
export function readSiteSetup(raw: unknown): SiteSetupState | undefined {
  const r = SiteSetupState.safeParse(raw);
  return r.success ? r.data : undefined;
}

export const SiteSetupEdit = z.strictObject({
  headline: z.string().max(120).optional().describe("New headline at the top of the page."),
  line: z.string().max(300).optional().describe("New one line under the headline."),
  about: z.string().max(3000).optional().describe("New About text (the whole text)."),
  add_parts: z.array(Part).max(SITE_PARTS.length).optional().describe("Parts to tick (put on the page)."),
  remove_parts: z.array(Part).max(SITE_PARTS.length).optional().describe("Parts to untick (take off the page)."),
  faq: z.array(z.strictObject({ title: z.string().max(80).describe("The question"), text: z.string().max(300).describe("The answer") })).max(12).optional().describe("The WHOLE new list of questions and answers, in order (copy the ones that stay, add or drop the rest)."),
  services: z.array(z.strictObject({ title: z.string().max(80), text: z.string().max(300) })).max(12).optional().describe("The WHOLE new list of service cards (only when services aren't live from bookings)."),
  work: z
    .array(z.strictObject({ title: z.string().max(80), text: z.string().max(2000).describe("The story a visitor reads when they click the piece"), image: Img.optional().describe("Keep an item's image exactly as given, or use a photo the owner attached (its saved { path, name }).") }))
    .max(12)
    .optional()
    .describe("The WHOLE new list of recent work, in order."),
});
export type SiteSetupEdit = z.infer<typeof SiteSetupEdit>;

/** The setup after an edit. Lists are replaced whole; parts that can't work for the business are ignored. */
export function applySiteSetupEdit(state: SiteSetupState, edit: SiteSetupEdit): SiteSetupState {
  const words: SiteWords = {
    headline: edit.headline ?? state.words.headline,
    line: edit.line ?? state.words.line,
    about: edit.about ?? state.words.about,
  };
  const add = (edit.add_parts ?? []).filter((p) => state.available.includes(p));
  // Writing questions or work means they should show: their part is ticked too.
  if (edit.faq?.length) add.push("faq");
  if (edit.work?.length) add.push("work");
  if (edit.services?.length && !state.liveServices) add.push("services");
  const remove = new Set(edit.remove_parts ?? []);
  const parts = SITE_PARTS.map((p) => p.id).filter((p) => state.available.includes(p) && !remove.has(p) && (state.parts.includes(p) || add.includes(p)));
  return {
    ...state,
    words,
    parts,
    lists: {
      faq: edit.faq ?? state.lists.faq,
      services: state.liveServices ? state.lists.services : (edit.services ?? state.lists.services),
      work: edit.work ?? state.lists.work,
    },
  };
}

/** What the assistant is told about the setup the owner has open. */
export function siteSetupNote(state: SiteSetupState): string {
  const steps = ["Template", "Design"];
  const label = (p: SitePart) => SITE_PARTS.find((x) => x.id === p)?.label ?? p;
  const lists: SiteLists = { faq: state.lists.faq, ...(state.liveServices ? {} : { services: state.lists.services }), work: state.lists.work };
  return [
    `[The owner is in Website › Make your website, step ${state.step} of 2 (${steps[state.step - 1] ?? steps[1]}). This website is being set up right now and isn't built or saved yet, so it isn't in the setup below: never say there's no website, and don't offer to make one.`,
    "Questions about its words, parts, questions and answers, service cards or recent work are about THIS setup: change it with edit_site_setup (the owner sees it in the preview at once, and it's saved when they press Build). Parts that aren't ticked are still built, hidden from visitors, so the owner can show them on the page after. After Build the owner edits everything on the page itself. Don't use change_setup setSite while the setup is open.",
    `Ticked parts: ${state.parts.map(label).join(", ") || "none"}. Parts that can also go on: ${state.available.filter((p) => !state.parts.includes(p)).map(label).join(", ") || "none"}.`,
    state.liveServices ? "Services come live from the booking setup (no cards to edit here)." : "",
    `Words and lists now (JSON): ${JSON.stringify({ words: state.words, ...lists })}]`,
  ]
    .filter(Boolean)
    .join("\n");
}
