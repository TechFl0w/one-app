import { readable } from "@/automations/check";
import type { ToolGroup } from "@/modules/registry";
import { singular } from "@/lib/words";
import { localLabel } from "@/engine/dates";

/**
 * Date-times are stored in UTC; the model is bad at converting them (DST, offsets), so each one
 * also comes as the business's local wall-clock time under `_local` — what the calendar shows.
 */
export function withLocalTimes<T extends Record<string, unknown>>(bp: { business: { timezone: string }; tables: { id: string; fields: { id: string; type: string }[] }[] }, tableId: string, row: T): T & { _local?: Record<string, string> } {
  const fields = bp.tables.find((t) => t.id === tableId)?.fields.filter((f) => f.type === "datetime") ?? [];
  const local: Record<string, string> = {};
  for (const f of fields) {
    const v = row[f.id];
    if (typeof v === "string" && !Number.isNaN(Date.parse(v))) local[f.id] = localLabel(v, bp.business.timezone);
  }
  return Object.keys(local).length ? { ...row, _local: local } : row;
}
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import { FieldId, TableId, type Blueprint } from "@/schema/blueprint";
import { OP_RISK, Operation } from "@/schema/changeSet";
import { FileList, FileValue, RecordFilter, RecordId } from "@/schema/records";
import { isVideoFile, MAX_FILE_BYTES, MAX_STORED_VIDEO_BYTES, sizeLabel } from "@/lib/files";
import { imageSize } from "@/engine/imageSize";
import { mimeFromName, uploadedFileType } from "@/lib/pictures";
import { previewChangeSet, type OpPreview } from "@/engine/changeSet";
import { recordLabel } from "@/engine/blockData";
import { checkInPlan, checkInUnit } from "@/engine/checkIn";
import { makeInvoiceFromQuote, invoiceWork } from "@/engine/documents";
import type { UndoToken } from "@/engine/commit";
import type { BuildPlan, OwnerBackend, PendingAction } from "./types";
import { recordUpdateIsRisky } from "@/engine/risk";
import { availableSlots, bookSlot, catalog } from "@/booking/service";
import { overlapFixOps } from "@/engine/editing";
import { allSiteSections, defaultSite, withLandingSection, withSiteSection } from "@/engine/site";
import { applyChangeSet } from "@/engine/changeSet";
import { applySiteSetupEdit, SiteSetupEdit, type SiteSetupState } from "@/engine/siteSetupState";
import { draftBlueprint, draftOtherChanges, draftPages, publishOps } from "@/engine/siteDraft";
import { changesWaitForPublish, websiteComponentIds } from "@/engine/sitePreview";
import { opsIntoDraft, siteForAssistant, SiteListEdit, siteListOps } from "@/engine/siteListEdit";
import { SiteSectionEdit, siteSectionOps, sitePageForAssistant } from "@/engine/siteSectionEdit";
import { LinkSitePage, linkSitePageOps, MakeSitePage, makeSitePageOps } from "@/engine/sitePageEdit";
import { compileComponent, compileFunction } from "@/codegen/compile";
import { checkDataRules } from "@/engine/dataRules";
import { describeCondition, describeStep, describeTrigger, planStep } from "@/automations/engine";
import { checkReferences } from "@/codegen/references";
import { checkStandards } from "@/codegen/standards";
import { siteTextError } from "@/codegen/siteText";
import { compileStyles } from "@/codegen/styles";
import { ComponentId, FunctionId, GRID_COLUMNS, Host, Label, LibraryPart, PageId } from "@/schema/blueprint";
import { libraryEntries, partUsage } from "@/engine/siteLibrary";
import { bookingLinkOp, cleanBookingUrl } from "@/engine/bookingLinks";
import type { Operation as Op } from "@/schema/changeSet";

/**
 * The owner agent's tools. Each has a zod schema (inputs are validated before running), a risk
 * level, and a run function over OwnerBackend. Risky tools never run inside the model loop: the
 * loop parks them as PendingActions and code runs them after the owner confirms.
 */

export type Risk = "read" | "safe" | "risky";

export interface ToolEffects {
  /** A website change is waiting in the preview: the chat shows the preview link and Publish. */
  sitePreview?: boolean;
  changed?: boolean;
  preview?: { summary: string; ops: OpPreview[]; undo: UndoToken };
  /** Components written this turn: the browser sends back a picture so the assistant can check them. */
  verify?: { componentId: string; pageId?: string; site?: boolean; sitePage?: string }[];
  /** The current multi-step build plan (the chat keeps going until every step is done). */
  plan?: BuildPlan;
  /** The website setup the owner has open in the browser (sent with the message), as edit_site_setup leaves it. */
  siteSetup?: SiteSetupState;
  /** edit_site_setup changed it: the browser shows the new setup. */
  siteSetupChanged?: boolean;
}

export interface OwnerTool<I = unknown> {
  name: string;
  description: string;
  input: z.ZodType<I>;
  /** Fixed risk, or decided from the input (e.g. price changes). */
  risk: Risk | ((input: I, bp: Blueprint) => Risk);
  /** Plain-language lines for a confirmation, for risky calls. */
  describe?: (input: I, bp: Blueprint) => string[];
  /** Like describe, but may read records (to name the record instead of showing its id). */
  describeWith?: (input: I, bp: Blueprint, backend: OwnerBackend) => Promise<string[]>;
  run: (backend: OwnerBackend, input: I, effects: ToolEffects, opts: { confirmed: boolean }) => Promise<unknown>;
  /** For risky calls that mix safe and risky parts: run `now` right away, confirm only `later`. Null when it can't be split. */
  split?: (input: I, bp: Blueprint) => { now: I; later: I } | null;
  /** For risky calls: checked before anything is sent to the owner, so a call that can't work is refused at once. */
  precheck?: (input: I, bp: Blueprint, backend: OwnerBackend) => Promise<void>;
  /** After a confirmed run: a short message for the owner about the result (e.g. a test run's output). */
  report?: (result: unknown) => string | null;
  /** Only in the in-app chat (it acts on what the owner has open in the browser), not for AI apps. */
  chatOnly?: boolean;
  /** Only for AI apps (the MCP server), not the in-app chat: e.g. upload links for a shell's curl. */
  appsOnly?: boolean;
  /** Only for businesses whose module brings this group (or that connected its service): see src/modules. */
  group?: ToolGroup;
}

/** The live links of landing pages a change made or updated, for the owner (and whether they're live yet). */
async function landingLinks(b: OwnerBackend, after: Blueprint, ops: Op[]): Promise<Record<string, unknown>> {
  const pages = ops.flatMap((o) => (o.op === "putSitePage" ? [o.page] : []));
  if (!pages.length) return {};
  const links = b.siteLinks ? await b.siteLinks().catch(() => null) : null;
  // Always a full address (never a placeholder): an AI app that gets a partial one goes looking on the web and can show someone else's site.
  const abs = (u: string | undefined) => (u && /^https?:\/\//.test(u) ? u : null);
  const live = !!after.site?.enabled;
  return {
    landing_pages: pages.map((p) => {
      const link = abs(links?.landing(p.slug));
      const edit = abs(links?.edit?.(p.id));
      // While the website is off the public address shows nothing yet, so it isn't offered as the link to open.
      // On a published website a new page waits in the preview: its address works once the owner publishes.
      const isLive = live && !!after.site?.pages?.some((x) => x.id === p.id && x.slug === p.slug);
      const pub = link ? (isLive ? { link } : { link_once_published: link }) : { link_missing: "The page's address couldn't be read: tell the owner it's under Landing pages in Tailor Waves." };
      return { id: p.id, title: p.title, ...pub, ...(edit ? { edit_in_tailor_waves: edit } : {}) };
    }),
    ...(live ? {} : { not_live_yet: "The website is switched off, so landing pages aren't public yet: give the owner the edit_in_tailor_waves link, and ask whether to publish the website (they switch it on under Website)." }),
    tell_owner: live
      ? "Give the owner each page's link exactly as written here, and its edit_in_tailor_waves link. Don't search the web for the page or show pictures from other sites: it's this business's own page (also under Landing pages in the menu, with visits, leads and tagged links per channel)."
      : "Give the owner each page's edit_in_tailor_waves link to see it now. Don't search the web for the page or show pictures from other sites: it's this business's own page.",
  };
}


/**
 * The website a change builds on: on a published site with changes waiting in the preview, the
 * preview's own version, so a section or page added now keeps the changes already waiting there
 * (the change itself lands in the preview: server/blueprints routes it).
 */
const siteBase = (bp: Blueprint): Blueprint => (bp.site?.enabled && bp.site.draft ? draftBlueprint(bp) : bp);

const tool = <I>(t: OwnerTool<I>) => t as unknown as OwnerTool<unknown>;

/** What to tell the owner after a website change: on a published site it waits in the preview (the chat shows the link and Publish). */
const IN_PREVIEW = "It's in the website preview; visitors see it once the owner publishes. The chat shows them the preview link and a Publish button under your reply: tell them to open the preview, and that they can publish there or by telling you.";
const LIVE_NOW = "It's on the website now (the website is hidden, so visitors don't see it yet).";
/** The change shows on the website: its words, pages, lists or website components. */
function touchesWebsite(bp: Blueprint, ops: readonly Op[]): boolean {
  if (ops.some((o) => o.op === "setSite" && !o.site)) return false;
  const web = websiteComponentIds(bp, ops);
  return ops.some((o) => o.op === "setSite" || o.op === "putSitePage" || o.op === "removeSitePage" || o.op === "setSiteList" || o.op === "setSiteDraft" || (o.op === "putComponent" && web.has(o.component.id)));
}
function siteChangeNote(bp: Blueprint, inDraft: boolean, fx: { sitePreview?: boolean }) {
  const waits = inDraft || changesWaitForPublish(bp);
  if (waits) fx.sitePreview = true;
  return { in_preview: waits, tell_owner: waits ? IN_PREVIEW : LIVE_NOW };
}

/** A service or team member by record id or name ("Dr Lee" finds "Dr. Jenny Lee" when only one fits). */
export function matchByName<T extends { id: string; name: string }>(list: T[], q: string, what: string): T {
  const norm = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const want = norm(q);
  const exact = list.find((x) => x.id === q.trim()) ?? list.find((x) => norm(x.name) === want);
  if (exact) return exact;
  const words = want.split(" ").filter(Boolean);
  const fits = list.filter((x) => {
    const has = norm(x.name).split(" ");
    return words.length > 0 && words.every((w) => has.includes(w));
  });
  if (fits.length === 1) return fits[0];
  const names = list.map((x) => x.name).join(", ") || "none";
  throw new Error(fits.length > 1 ? `More than one ${what} fits "${q}": ${fits.map((x) => x.name).join(", ")}. Say which.` : `There's no ${what} called "${q}" on the website. They are: ${names}.`);
}

/** A quote's or invoice's links, added to what the record tools return, so an AI app can hand them over. */
async function docLinks(b: OwnerBackend, table: string, id: string): Promise<{ links?: Record<string, unknown> }> {
  if (!b.documents) return {};
  const bp = await b.blueprint();
  if (!bp.documents?.some((d) => d.table === table)) return {};
  const l = await b.documents.links(table, id).catch(() => null);
  return l ? { links: { open_in_tailor_waves: l.in_app, customer_link: l.customer_link, note: "Give the owner these links. The customer link is private to this client; send_document emails it after the owner approves." } } : {};
}

const documentTable = (bp: Blueprint, table: string) => bp.documents?.find((d) => d.table === table);

/** edit_component: exact find-and-replace edits on a component's source, in order; each `find` must match exactly once. */
export function applySourceEdits(source: string, edits: { find: string; replace: string }[]): string {
  let out = source;
  edits.forEach((e, n) => {
    const at = out.indexOf(e.find);
    if (at < 0) throw new Error(`Edit ${n + 1}: its find text isn't in the source (read_component and copy it exactly). Nothing was changed.`);
    if (out.indexOf(e.find, at + 1) >= 0) throw new Error(`Edit ${n + 1}: its find text appears more than once — include more surrounding code. Nothing was changed.`);
    out = out.slice(0, at) + e.replace + out.slice(at + e.find.length);
  });
  if (out.length > 60_000) throw new Error("The edited component is over 60,000 characters. Nothing was changed.");
  return out;
}

/** The assistant's layout changes never leave blocks on top of each other: covered blocks move down. */
function withoutOverlaps(bp: Blueprint, ops: Op[]): Op[] {
  try {
    const after = applyChangeSet(bp, { baseVersion: bp.version, source: "ai", ops }, { confirmed: true }).blueprint;
    return [...ops, ...overlapFixOps(after, ops)];
  } catch {
    return ops; // invalid changes are reported by the commit itself
  }
}

const Values = z.record(FieldId, z.unknown()).describe("Field values keyed by field id (fld_…). Use null to clear a field.");

const tableLabel = (bp: Blueprint, id: string) => bp.tables.find((t) => t.id === id)?.label ?? id;

/** Private fields of a table (field.sensitive): left out of what the assistant reads by default. */
const sensitiveFields = (bp: Blueprint, table: string) => new Set(bp.tables.find((t) => t.id === table)?.fields.filter((f) => f.sensitive).map((f) => f.id) ?? []);
const redact = (data: Record<string, unknown>, hidden: Set<string>) =>
  hidden.size ? Object.fromEntries(Object.entries(data).map(([k, v]) => [k, hidden.has(k) && v != null && v !== "" ? "[private — get_record with reveal: true if needed]" : v])) : data;

export const OWNER_TOOLS: OwnerTool[] = [
  tool({
    name: "query_records",
    description:
      "List records of one table, with optional filters and sorting. Dates accept tokens like @today, @tomorrow, @this_week, @now. Returns at most `limit` rows plus the total count.",
    input: z.strictObject({
      table: TableId,
      filters: z.array(RecordFilter).max(20).optional(),
      sort: z.array(z.strictObject({ field: z.union([FieldId, z.enum(["_created_at", "_updated_at"])]), dir: z.enum(["asc", "desc"]) })).max(5).optional(),
      limit: z.int().min(1).max(100).optional(),
    }),
    risk: "read",
    run: async (b, i) => {
      const { records, total } = await b.query({ table: i.table, filters: i.filters ?? [], sort: i.sort ?? [], limit: i.limit ?? 25 });
      const bp = await b.blueprint();
      const hidden = sensitiveFields(bp, i.table);
      return { total, records: records.map((r) => withLocalTimes(bp, i.table, { id: r.id, ...redact(r.data, hidden) })) };
    },
  }),

  tool({
    name: "get_record",
    description: "Get one record by id. Private fields (alarm codes and the like) show as hidden unless you pass reveal: true — only when the task needs that value.",
    input: z.strictObject({ table: TableId, id: RecordId, reveal: z.boolean().optional() }),
    risk: "read",
    run: async (b, i) => {
      const r = await b.getRecord(i.table, i.id);
      const bp = await b.blueprint();
      const data = i.reveal ? r.data : redact(r.data, sensitiveFields(bp, i.table));
      return { ...withLocalTimes(bp, i.table, { id: r.id, ...data, _created_at: r.createdAt, _updated_at: r.updatedAt }), ...(await docLinks(b, i.table, r.id)) };
    },
  }),

  tool({
    name: "create_record",
    description: "Create a record in a table. Values are validated against the table's fields.",
    input: z.strictObject({ table: TableId, values: Values }),
    risk: "safe",
    run: async (b, i, fx) => {
      const r = await b.createRecord(i.table, i.values);
      fx.changed = true;
      return { created: { id: r.id, ...r.data }, ...(await docLinks(b, i.table, r.id)) };
    },
  }),

  tool({
    name: "update_record",
    description: "Change some fields of a record (others stay as they are). Changing money fields (prices, amounts) needs the owner's confirmation.",
    input: z.strictObject({ table: TableId, id: RecordId, values: Values }),
    risk: (i, bp) => {
      const table = bp.tables.find((t) => t.id === i.table);
      return table && recordUpdateIsRisky(table, i.values) ? "risky" : "safe";
    },
    describe: (i, bp) => {
      const table = bp.tables.find((t) => t.id === i.table);
      const fields = Object.keys(i.values).map((k) => table?.fields.find((f) => f.id === k)?.label ?? k);
      return [`Change ${fields.join(", ")} on a ${tableLabel(bp, i.table).toLowerCase()} record to ${JSON.stringify(i.values)}`];
    },
    describeWith: async (i, bp, b) => {
      const table = bp.tables.find((t) => t.id === i.table)!;
      const r = await b.getRecord(i.table, i.id);
      const name = recordLabel(table, r);
      const changes = Object.entries(i.values).map(([k, v]) => {
        const f = table.fields.find((x) => x.id === k);
        return `${f?.label ?? k}: ${readable(f, r.data[k], bp) || "—"} → ${readable(f, v, bp) || "—"}`;
      });
      return [`Change ${singular(table.label).toLowerCase()} “${name}”: ${changes.join("; ")}`];
    },
    run: async (b, i, fx, { confirmed }) => {
      const r = await b.updateRecord(i.table, i.id, i.values, { confirmed });
      fx.changed = true;
      return { updated: { id: r.id, ...r.data }, ...(await docLinks(b, i.table, r.id)) };
    },
  }),

  tool({
    name: "delete_record",
    description: "Delete a record. Always needs the owner's confirmation.",
    input: z.strictObject({ table: TableId, id: RecordId }),
    risk: "risky",
    describe: (i, bp) => [`Delete a record from ${tableLabel(bp, i.table)} (${i.id.slice(0, 8)})`],
    describeWith: async (i, bp, b) => {
      const table = bp.tables.find((t) => t.id === i.table)!;
      const r = await b.getRecord(i.table, i.id);
      // What points at it (a client's bookings) stays, but loses this link.
      const linked: string[] = [];
      for (const t of bp.tables) for (const f of t.fields) {
        if (f.type !== "link" || f.to !== i.table) continue;
        const { total } = await b.query({ table: t.id, filters: [{ field: f.id, op: f.multiple ? "contains" : "eq", value: i.id }], limit: 1 }).catch(() => ({ total: 0 }));
        if (total) linked.push(`${total} ${total === 1 ? singular(t.label).toLowerCase() : t.label.toLowerCase()}`);
      }
      return [`Delete ${singular(table.label).toLowerCase()} “${recordLabel(table, r)}”${linked.length ? ` (linked to ${linked.join(", ")}, which stay)` : ""}`];
    },
    run: async (b, i, fx) => {
      await b.deleteRecord(i.table, i.id);
      fx.changed = true;
      return { deleted: i.id };
    },
  }),

  tool({
    name: "change_setup",
    description:
      "Change the business setup (blueprint): rename things, add/remove tables, fields, pages and blocks, move/resize blocks, add or change automations. " +
      "Give all operations for one request together. Reference existing things by id; for new things invent ids like tbl_orders, fld_due_date, pg_orders, blk_orders_table. " +
      "Safe changes apply immediately and the owner can undo them; removing data or changing automations waits for the owner's confirmation.",
    input: z.strictObject({
      summary: z.string().min(1).max(300).describe("One short sentence describing the change for the owner."),
      ops: z.array(Operation).min(1).max(100),
    }),
    risk: (i, bp) => {
      const p = previewChangeSet(bp, { baseVersion: bp.version, source: "ai", ops: i.ops });
      return p.ok && p.requiresConfirmation ? "risky" : "safe";
    },
    describe: (i, bp) => {
      const p = previewChangeSet(bp, { baseVersion: bp.version, source: "ai", ops: i.ops });
      return p.ok ? p.ops.map((o) => o.description) : [i.summary];
    },
    split: (i, bp) => {
      const now = i.ops.filter((o) => OP_RISK[o.op] === "safe");
      const later = i.ops.filter((o) => OP_RISK[o.op] !== "safe");
      if (!now.length || !later.length) return null;
      // Only when the safe part stands on its own (it mustn't need anything from the risky part).
      const p = previewChangeSet(bp, { baseVersion: bp.version, source: "ai", ops: now });
      return p.ok && !p.requiresConfirmation ? { now: { ...i, ops: now }, later: { ...i, ops: later } } : null;
    },
    run: async (b, i, fx, { confirmed }) => {
      const bp = await b.blueprint();
      // A landing page needs the website it hangs off: make a first version when there's none.
      if (!bp.site && i.ops.some((o) => o.op === "putSitePage") && !i.ops.some((o) => o.op === "setSite")) i = { ...i, ops: [{ op: "setSite", site: defaultSite(bp) }, ...i.ops] };
      i = { ...i, ops: withoutOverlaps(bp, keepSitePages(bp, keepSiteStyle(bp, i.ops))) };
      // An open website draft takes website changes, like the owner's own edits in Website.
      const drafted = opsIntoDraft(bp, i.ops);
      if (drafted) i = { summary: `Draft: ${i.summary}`.slice(0, 300), ops: drafted };
      const r = await b.commitChangeSet({ baseVersion: bp.version, source: "ai", summary: i.summary, ops: i.ops }, confirmed);
      if (!r.ok) throw new Error(r.error);
      const p = previewChangeSet(bp, { baseVersion: bp.version, source: "ai", ops: i.ops });
      fx.changed = true;
      fx.preview = { summary: i.summary, ops: p.ok ? p.ops : [], undo: r.undo };
      // Data rules (docs/data-rules.md): drifting statuses, sends that don't re-check who they're for.
      const checks = checkDataRules(r.blueprint);
      const landing = await landingLinks(b, r.blueprint, i.ops);
      const site = touchesWebsite(bp, i.ops) ? siteChangeNote(bp, !!drafted, fx) : {};
      return { applied: r.summary, version: r.blueprint.version, ...site, ...landing, ...(checks.length ? { fix_these_next: checks.slice(0, 5) } : {}) };
    },
  }),

  tool({
    name: "write_component",
    description:
      "Write (or rewrite) a custom UI component in TSX and show it in the app — for anything the standard blocks can't do: collapsible sections, custom layouts, " +
      "bespoke cards, dashboards, multi-step flows, whole custom pages. The code is type-checked; if there are errors you get them back and must fix and call again. " +
      "Placement: `page` adds it as a block on an existing page (x/y/w/h on the 12-column grid), `newPage` creates a page that is just this component (full width, sized to content), " +
      "`replaceBlocks` removes those blocks from `page` first (e.g. to swap a standard form + board for one custom component). Omit placement when only updating an existing component's code.",
    input: z.strictObject({
      id: ComponentId.describe("cmp_… id; reuse an existing id to update that component"),
      label: Label.describe("Short owner-facing name, e.g. 'Bookings hub'"),
      source: z.string().min(1).max(60_000).describe("Complete TSX module; default export is the component. Import only from 'react' and '@one/kit'."),
      summary: z.string().min(1).max(300).describe("One short sentence for the owner describing the change."),
      page: PageId.optional(),
      replaceBlocks: z.array(z.string()).max(20).optional(),
      position: z.strictObject({ x: z.int().min(0).max(GRID_COLUMNS - 1), y: z.int().min(0), w: z.int().min(1).max(GRID_COLUMNS), h: z.int().min(1).max(50) }).optional(),
      newPage: z.strictObject({ id: PageId, label: Label, icon: z.string().max(40).optional() }).optional(),
      props: z.record(z.string(), z.unknown()).optional().describe("Values the component reads with useProps()"),
      inlineForm: z.boolean().optional().describe("Only when the owner asked for an add/edit form on the page itself instead of a pop-up"),
      site: z
        .strictObject({
          section: z.string().regex(/^sec_[a-z0-9_]{1,40}$/).describe("Section id; an existing id is replaced in place"),
          wholePage: z.boolean().optional().describe("The component IS the website: it replaces every section and brings its own nav and footer"),
          after: z.string().optional().describe("Put a new section after this section id (default: at the end)"),
          title: z.string().max(120).optional(),
          images: z.array(z.strictObject({ path: z.string().min(1).max(500), name: z.string().max(255) })).max(24).optional().describe("The owner's uploaded photos it shows (useSite().images, same order)"),
          fonts: z.array(z.string().regex(/^[A-Za-z0-9 ]{2,40}$/)).max(3).optional().describe("Google Fonts families the design uses, e.g. [\"Space Grotesk\"]"),
          page: z.string().regex(/^lp_[a-z0-9_]{1,40}$/).optional().describe("A landing page (lp_…) instead of the home page; a new one is made with slug and pageTitle"),
          slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,59}$/).optional().describe("New landing page's address: /s/<site>/<slug>"),
          pageTitle: z.string().min(1).max(80).optional().describe("Landing page title (browser tab, link previews)"),
          description: z.string().max(200).optional().describe("Landing page's link-preview text"),
        })
        .optional()
        .describe("Show it on the public website instead of in the app"),
      library: z
        .union([LibraryPart, z.literal(false)])
        .optional()
        .describe(
          "Website only: make it (or keep it) a part of the website library — { kind, name, description } — so other website components use it with import { <name> } from \"@site/library\" " +
            "and changing it changes every page that shows it. false takes it out of the library. Omit to leave it as it is.",
        ),
    }),
    risk: "safe",
    run: async (b, i, fx) => {
      const bp = await b.blueprint();
      const existing = bp.components?.find((x) => x.id === i.id);
      const library = i.library === false ? undefined : (i.library ?? existing?.library);
      // Website components (sections, pages, library parts) may use the library; app screens may not.
      const websiteOnly = !!i.site || !!library || allSiteSections(bp.site).some((x) => x.type === "custom" && x.component === i.id);
      const compiled = compileComponent(i.source, websiteOnly ? libraryEntries(bp, i.id) : undefined);
      if (!compiled.ok) throw new Error(`The component didn't compile — fix these and call write_component again:\n${compiled.errors.join("\n")}`);
      if (library && compiled.uses?.includes(library.name)) throw new Error(`The library part ${library.name} can't import itself — call write_component again without that import.`);
      const unknown = checkReferences(i.source, bp, i.newPage ? [i.newPage.id] : []);
      if (unknown.length) throw new Error(`The component refers to things that don't exist — fix these and call write_component again:\n${unknown.join("\n")}`);
      // Landing pages are public (a live link); an app page nobody outside can open is never one.
      if (i.newPage && /\blanding\b/i.test(`${i.newPage.label} ${i.newPage.id}`))
        throw new Error("A landing page is public: build it with site { page: \"lp_…\", slug, pageTitle, section, wholePage: true } (or change_setup putSitePage), not as an app page — then give the owner its live link.");
      // Website sections follow the design they copy, not the app's screen rules, and never see records
      // (also when only the code of a section already on the site changes).
      const onSite = !!i.site || [...allSiteSections(bp.site), ...allSiteSections(bp.site?.draft?.site)].some((x) => x.type === "custom" && x.component === i.id);
      if (onSite && /\b(useRecords|useRecord|records\.|openRecordForm|openRecord|RecordForm|useFreeTimes|bookTime)\b/.test(i.source))
        throw new Error("Website sections can't read or change records (visitors aren't signed in). Use useSite() for services, team, hours, photos and lists (tables the owner shows on the website: change_setup setSiteList adds one), sendContact for forms and <a href=\"#book\"> for booking — then call write_component again.");
      const rules = onSite ? { errors: [] as string[], warnings: [] as string[] } : checkStandards(i.source, bp, { inlineForm: i.inlineForm });
      // A website section's words and photos are the owner's to change in the editor; a library part's (header, footer) should be too.
      const words = onSite || library ? siteTextError(i.source) : null;
      if (words && onSite) rules.errors.push(words);
      else if (words) rules.warnings.push(words.replace(" Fix them and call write_component again.", " Fix them next."));
      if (rules.errors.length) throw new Error(`The component breaks the app rules — fix these and call write_component again:\n${rules.errors.join("\n")}`);
      const css = await compileStyles(i.source);
      const ops: Op[] = [
        { op: "putComponent", component: { id: i.id, label: i.label, source: i.source, compiled: compiled.compiled, ...(css ? { css } : {}), ...(library ? { library } : {}), ...(compiled.uses?.length ? { uses: compiled.uses } : {}) } },
      ];
      const blockId = `blk_${i.id.slice(4)}`.slice(0, 64);
      const block = (x: number, y: number, w: number, h: number) => ({ id: blockId, type: "custom" as const, x, y, w, h, options: { component: i.id, ...(i.props ? { props: i.props } : {}) } });
      const existingPage = i.newPage && bp.pages.find((pg) => pg.id === i.newPage!.id);
      if (existingPage) {
        // Rebuilding a page that already exists: the component replaces what's on it.
        for (const blk of existingPage.layout.blocks) if (blk.id !== blockId) ops.push({ op: "removeBlock", pageId: existingPage.id, blockId: blk.id });
        const has = existingPage.layout.blocks.some((x) => x.id === blockId);
        ops.push(has ? { op: "updateBlock", pageId: existingPage.id, block: block(0, 0, GRID_COLUMNS, 8) } : { op: "addBlock", pageId: existingPage.id, block: block(0, 0, GRID_COLUMNS, 8) });
        if (existingPage.label !== i.newPage!.label) ops.push({ op: "rename", target: { kind: "page", pageId: existingPage.id }, label: i.newPage!.label });
      } else if (i.newPage) {
        const order = Math.max(-1, ...bp.pages.map((p) => p.menuOrder)) + 1;
        ops.push({ op: "addPage", page: { id: i.newPage.id, label: i.newPage.label, ...(i.newPage.icon ? { icon: i.newPage.icon } : {}), menuOrder: order, hidden: false, layout: { columns: GRID_COLUMNS, blocks: [block(0, 0, GRID_COLUMNS, 8)] } } });
      } else if (i.site?.page) {
        if (!bp.site) ops.push({ op: "setSite", site: defaultSite(bp) });
        ops.push({ op: "putSitePage", page: withLandingSection(siteBase(bp), i.id, { ...i.site, page: i.site.page }, i.props) });
      } else if (i.site) {
        ops.push({ op: "setSite", site: withSiteSection(siteBase(bp), i.id, i.site, i.props) });
      } else if (i.page) {
        const page = bp.pages.find((p) => p.id === i.page);
        if (!page) throw new Error(`Unknown page ${i.page}`);
        for (const id of i.replaceBlocks ?? []) ops.push({ op: "removeBlock", pageId: page.id, blockId: id });
        const exists = page.layout.blocks.some((x) => x.id === blockId) && !(i.replaceBlocks ?? []).includes(blockId);
        const pos = i.position ?? { x: 0, y: 0, w: GRID_COLUMNS, h: 6 };
        if (exists) ops.push({ op: "updateBlock", pageId: page.id, block: block(pos.x, pos.y, pos.w, pos.h) });
        else ops.push({ op: "addBlock", pageId: page.id, block: block(pos.x, pos.y, pos.w, pos.h) });
      }
      const tidy = withoutOverlaps(bp, ops);
      const r = await b.commitChangeSet({ baseVersion: bp.version, source: "ai", summary: i.summary, ops: tidy }, false);
      if (!r.ok) throw new Error(r.error);
      const p = previewChangeSet(bp, { baseVersion: bp.version, source: "ai", ops: tidy });
      fx.changed = true;
      fx.preview = { summary: i.summary, ops: p.ok ? p.ops : [], undo: r.undo };
      // Where it shows on the website (home page, or a landing page), for the self-check.
      const sitePage = i.site ? (i.site.page ?? "home") : !i.newPage && !i.page ? (bp.site?.sections.some((x) => x.type === "custom" && x.component === i.id) ? "home" : bp.site?.pages?.find((p) => p.sections.some((x) => x.type === "custom" && x.component === i.id))?.id) : undefined;
      const shownOn = sitePage ? undefined : (i.newPage?.id ?? i.page ?? bp.pages.find((pg) => pg.layout.blocks.some((x) => x.type === "custom" && x.options?.component === i.id))?.id);
      (fx.verify ??= []).push({ componentId: i.id, ...(shownOn ? { pageId: shownOn } : {}), ...(sitePage ? { site: true, ...(sitePage !== "home" ? { sitePage } : {}) } : {}) });
      const landing = i.site?.page ? await landingLinks(b, r.blueprint, ops) : {};
      // A library part: every page that shows it has changed.
      const partPages = library ? (partUsage(r.blueprint)[library.name] ?? []).map((u) => u.page?.title ?? "Home page") : undefined;
      const site = touchesWebsite(bp, tidy) ? siteChangeNote(bp, false, fx) : {};
      return {
        applied: i.summary,
        ...site,
        component: i.id,
        ...(i.newPage ? { page: i.newPage.id } : i.page ? { page: i.page, block: blockId } : i.site ? { website: i.site.section, ...landing } : {}),
        ...(library ? { library_part: library.name, changed_pages: partPages?.length ? partPages : "none yet: import it in a page to show it" } : {}),
        ...(rules.warnings.length ? { fix_next: rules.warnings } : {}),
      };
    },
  }),

  tool({
    name: "plan_build",
    description:
      "For big jobs that take several turns (recreating an app from screenshots, building many pages): record the plan — one step per screen or part — and which steps are done. " +
      "Call it at the start, and again after finishing each step (mark it done). While steps remain, the app automatically sends you a “[Automatic] Continue” message (with the screenshots again) so you can do the next step. For each step, list in images which of the owner's screenshots (1 = first attached) it reproduces; only those are sent with that step.",
    input: z.strictObject({
      goal: z.string().min(1).max(200),
      steps: z.array(z.strictObject({ id: z.string().regex(/^[a-z0-9_]{1,40}$/), title: z.string().min(1).max(120), done: z.boolean(), images: z.array(z.int().min(1).max(8)).max(8).optional() })).min(1).max(20),
    }),
    risk: "read",
    run: async (_b, i, fx) => {
      fx.plan = i;
      const next = i.steps.find((s) => !s.done);
      return next ? { next: next.title, remaining: i.steps.filter((s) => !s.done).length } : { finished: true };
    },
  }),

  tool({
    name: "read_component",
    description: "The current TSX source of a custom component (read it before changing it).",
    input: z.strictObject({ id: ComponentId }),
    risk: "read",
    run: async (b, i) => {
      const c = draftBlueprint(await b.blueprint()).components?.find((x) => x.id === i.id);
      if (!c) throw new Error(`No component ${i.id}`);
      return { id: c.id, label: c.label, source: c.source };
    },
  }),

  tool({
    name: "edit_component",
    description:
      "Change part of an existing custom component (a website header, one button, a colour) without resending the whole source: exact find-and-replace edits, applied in order. " +
      "Each `find` must appear exactly once in the current source (read_component first; include enough surrounding code to make it unique). " +
      "The result is compiled and checked like write_component, and stays where it is shown.",
    input: z.strictObject({
      id: ComponentId,
      edits: z.array(z.strictObject({ find: z.string().min(1).max(20_000), replace: z.string().max(30_000) })).min(1).max(30),
      summary: z.string().min(1).max(300).describe("One short sentence for the owner describing the change."),
    }),
    risk: "safe",
    run: async (b, i, fx, opts) => {
      const c = draftBlueprint(await b.blueprint()).components?.find((x) => x.id === i.id);
      if (!c) throw new Error(`No component ${i.id}`);
      const source = applySourceEdits(c.source, i.edits);
      const write = OWNER_TOOLS.find((t) => t.name === "write_component")!;
      return write.run(b, { id: c.id, label: c.label, source, summary: i.summary }, fx, opts);
    },
  }),

  tool({
    name: "write_function",
    description:
      "Write (or rewrite) server code in TypeScript: talk to outside APIs (shipping, accounting, calendars, any REST API), sync data, handle webhooks. " +
      "It runs in an isolated sandbox that can only reach `hosts`, for about 30 seconds per run: code that loops over many items (every video on a channel, a whole catalogue) does a batch, checks timeLeft(), and returns how far it got so the next run continues. Use secret(NAME) for the business's saved API keys (list_api_keys). " +
      "To run it from an automation, add an automation with an action {type: \"run_function\", function: id} via change_setup. Set webhook: true to receive calls at the webhook URL. " +
      "Always waits for the owner's confirmation. Compile errors come back for you to fix.",
    input: z.strictObject({
      id: FunctionId,
      label: Label,
      source: z.string().min(1).max(60_000).describe("Complete TS module; default export async function run(ctx: RunContext). Import only from '@one/server'; fetch is built in."),
      hosts: z.array(Host).max(20).describe("Every outside host it calls, e.g. api.goshippo.com"),
      webhook: z.boolean().optional(),
    }),
    // Compile first: errors go straight back to the model instead of to the owner.
    risk: (i) => {
      const c = compileFunction(i.source);
      if (!c.ok) throw new Error(`The code didn't compile — fix these and call write_function again:\n${c.errors.join("\n")}`);
      return "risky";
    },
    describe: (i, bp) => {
      const exists = bp.functions?.some((f) => f.id === i.id);
      return [`${exists ? "Update" : "Add"} background task “${i.label}”${i.hosts.length ? ` that connects to ${i.hosts.join(", ")}` : ""}${i.webhook ? ", which other services can start" : ""}`];
    },
    run: async (b, i, fx) => {
      const c = compileFunction(i.source);
      if (!c.ok) throw new Error(c.errors.join("\n"));
      const bp = await b.blueprint();
      const ops: Op[] = [{ op: "putFunction", fn: { id: i.id, label: i.label, source: i.source, compiled: c.compiled, hosts: i.hosts, ...(i.webhook ? { webhook: true } : {}) } }];
      const r = await b.commitChangeSet({ baseVersion: bp.version, source: "ai", summary: `Server code: ${i.label}`, ops }, true);
      if (!r.ok) throw new Error(r.error);
      fx.changed = true;
      return { saved: i.id };
    },
  }),

  tool({
    name: "read_function",
    description: "The current source, hosts and webhook setting of a server function.",
    input: z.strictObject({ id: FunctionId }),
    risk: "read",
    run: async (b, i) => {
      const f = (await b.blueprint()).functions?.find((x) => x.id === i.id);
      if (!f) throw new Error(`No function ${i.id}`);
      return { id: f.id, label: f.label, source: f.source, hosts: f.hosts, webhook: !!f.webhook };
    },
  }),

  tool({
    name: "list_api_keys",
    description: "Names and hosts of the API keys saved for this business (Settings › API & code, for the shop's owners and admins). Use the name with secret(NAME) in server code. Values are never visible.",
    input: z.strictObject({}),
    risk: "read",
    run: async (b) => {
      if (!b.functions) return { keys: [], note: "Server code isn’t available here." };
      return { keys: await b.functions.apiKeys(), note: "Missing a key? It is added under Settings › API & code (name, host, header), by the shop's owner or an admin." };
    },
  }),

  tool({
    name: "test_function",
    description: "Run a server function once with sample input and return its result and log. It really runs (it may call outside services and change data), so it waits for the owner's confirmation.",
    input: z.strictObject({ id: FunctionId, input: z.unknown().optional() }),
    risk: "risky",
    describe: (i, bp) => [`Run “${bp.functions?.find((f) => f.id === i.id)?.label ?? i.id}” once as a test`],
    run: async (b, i) => {
      if (!b.functions) throw new Error("Server code can’t run here");
      return b.functions.test(i.id, i.input ?? null);
    },
    report: (r) => {
      const x = r as { ok: boolean; value?: unknown; error?: string; logs: string[] };
      const logs = x.logs?.length ? `\nLog: ${x.logs.slice(-5).join(" · ")}` : "";
      return x.ok ? `Test run finished. Result: ${JSON.stringify(x.value).slice(0, 500)}${logs}` : `Test run failed: ${x.error}${logs}`;
    },
  }),

  tool({
    name: "create_invoice_from_quote",
    description:
      "Make an invoice for an accepted quote, copying its client, title and every line — for the full amount (earlier invoices for the quote, like a deposit, are taken off) or a deposit (deposit_percent, e.g. 50). Returns the invoice's id and number. Use this instead of typing lines again.",
    input: z.strictObject({ quote: RecordId, deposit_percent: z.number().min(1).max(100).optional() }),
    risk: "safe",
    run: async (b, i, fx) => {
      const bp = await b.blueprint();
      const quote = bp.documents?.find((d) => d.kind === "quote");
      if (!quote) throw new Error("This business has no quotes set up.");
      const r = await makeInvoiceFromQuote(bp, b, quote.table, i.quote, { depositPercent: i.deposit_percent });
      fx.changed = true;
      return { invoice: r, ...(await docLinks(b, r.table, r.id)) };
    },
  }),

  tool({
    name: "invoice_work",
    description:
      "Invoice a client's finished work for a period (\"invoice November for Hannah\"): every done visit or job in those dates that isn't on an invoice yet becomes a line, and is marked as invoiced. Needs an invoice with `bill` set up (documents). Returns the draft invoice with its links; send it with send_document.",
    input: z.strictObject({ client: RecordId, from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
    risk: "safe",
    run: async (b, i, fx) => {
      const bp = await b.blueprint();
      const inv = bp.documents?.find((d) => d.kind === "invoice" && d.bill);
      if (!inv) throw new Error("Invoicing work isn’t set up: add bill to the invoice document (change_setup setDocument).");
      const r = await invoiceWork(bp, b, inv.table, i.client, { from: i.from, to: i.to });
      if (r.count) fx.changed = true;
      return "id" in r && r.count ? { invoice: r, ...(await docLinks(b, r.table, r.id)) } : { message: "Nothing to invoice: no finished, unbilled work for that client in those dates." };
    },
  }),

  tool({
    name: "document_links",
    description: "The links for a quote or invoice: where it opens in Tailor Waves, and the customer's private link (to read and accept a quote, or view and pay an invoice). Use when the owner asks for the link.",
    input: z.strictObject({ table: TableId, id: RecordId }),
    risk: "read",
    run: async (b, i) => {
      if (!b.documents) throw new Error("Links aren’t available here.");
      const bp = await b.blueprint();
      if (!documentTable(bp, i.table)) throw new Error(`${tableLabel(bp, i.table)} isn’t a quote or invoice table.`);
      const l = await b.documents.links(i.table, i.id);
      return { [l.label.toLowerCase()]: l.number ?? i.id, state: l.state, open_in_tailor_waves: l.in_app, customer_link: l.customer_link };
    },
  }),

  tool({
    name: "send_document",
    description: "Email a quote or invoice to its client, with their private link to accept or pay, and mark it sent. Always needs the owner's approval: they see the email first. Check it has lines and the client has an email address.",
    input: z.strictObject({ table: TableId, id: RecordId }),
    risk: "risky",
    precheck: async (i, bp, b) => {
      if (!b.documents) throw new Error("Sending isn’t available here.");
      if (!documentTable(bp, i.table)) throw new Error(`${tableLabel(bp, i.table)} isn’t a quote or invoice table.`);
      await b.documents.emailPreview(i.table, i.id);
    },
    describe: (i, bp) => [`Email a ${singular(tableLabel(bp, i.table)).toLowerCase()} to its client`],
    describeWith: async (i, _bp, b) => {
      const p = await b.documents!.emailPreview(i.table, i.id);
      const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: p.currency }).format(p.total);
      return [
        `Email ${p.label.toLowerCase()} ${p.number ?? ""} (${money}) to ${p.name} at ${p.to}${p.already_sent ? `, sent before on ${p.already_sent}` : ""}`.replace(/\s+/g, " "),
        `Subject: ${p.subject}`,
        `Message: ${p.text}`,
      ];
    },
    run: async (b, i, fx) => {
      if (!b.documents) throw new Error("Sending isn’t available here.");
      const r = await b.documents.send(i.table, i.id);
      fx.changed = true;
      return r;
    },
    report: (r) => {
      const x = r as { link: string; emailed: boolean; reason?: string };
      return x.emailed ? `Emailed. Customer link: ${x.link}` : `Not emailed: ${x.reason ?? "unknown reason"}. Customer link: ${x.link}`;
    },
  }),

  tool({
    name: "find_free_times",
    description: "Free appointment times for a service (optionally with one practitioner), from a date (YYYY-MM-DD, business timezone) for up to 7 days. Needs online booking set up.",
    input: z.strictObject({
      service: RecordId,
      practitioner: RecordId.optional(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      days: z.int().min(1).max(7).optional(),
    }),
    risk: "read",
    run: async (b, i) => {
      const bp = await b.blueprint();
      const [y, m, d] = i.date.split("-").map(Number);
      const slots = await availableSlots(bp, b, { serviceId: i.service, practitionerId: i.practitioner, from: { year: y, month: m, day: d }, days: i.days ?? 1, externalBusy: b.externalBusy });
      // Each slot also in the business's own clock, so nobody converts with a guessed offset.
      const tz = bp.business.timezone;
      return { timezone: tz, count: slots.length, slots: slots.slice(0, 40).map((s) => ({ ...s, local: localLabel(s.start, tz) })) };
    },
  }),

  tool({
    name: "book_appointment",
    description: "Book an appointment at a free time (use find_free_times first). Finds the client by email/phone or adds them. Starts as a request unless the business auto-confirms.",
    input: z.strictObject({
      service: RecordId,
      start: z.string().describe("Exact slot start (ISO) from find_free_times"),
      practitioner: RecordId.optional(),
      client: z.strictObject({ name: z.string().min(1).max(100), email: z.string().optional(), phone: z.string().optional() }),
    }),
    risk: "safe",
    run: async (b, i, fx) => {
      const bp = await b.blueprint();
      const r = await bookSlot(bp, b, { serviceId: i.service, practitionerId: i.practitioner, start: i.start, client: i.client }, new Date(), { externalBusy: b.externalBusy });
      fx.changed = true;
      return { booked: r };
    },
  }),

  tool({
    name: "create_payment_link",
    description: "Create a Stripe payment page for an amount (optionally tied to a record, e.g. a booking or order) and return its link to share with the customer. Use interval for recurring charges like weekly rent.",
    input: z.strictObject({
      amount: z.number().positive().max(100_000),
      currency: z.string().regex(/^[A-Za-z]{3}$/).optional(),
      description: z.string().min(1).max(200),
      interval: z.enum(["week", "month"]).optional(),
      table: TableId.optional(),
      record: RecordId.optional(),
      email: z.string().email().optional(),
    }),
    risk: "safe",
    run: async (b, i) => {
      if (!b.payments) throw new Error("Payments aren’t connected yet. The owner can connect Stripe in Settings → Payments.");
      const link = await b.payments.createLink({
        kind: i.interval ? "subscription" : "payment",
        amount: i.amount,
        currency: (i.currency ?? (await b.blueprint()).business.currency ?? process.env.DEFAULT_CURRENCY ?? "CAD").toUpperCase(),
        description: i.description,
        interval: i.interval,
        tableId: i.table,
        recordId: i.record,
        email: i.email,
      });
      return { link: link.url };
    },
  }),

  tool({
    name: "site_activity",
    description: "What visitors do on the website and landing pages over the last N days (default 30): visits, leads (contact forms) and clicks per page — booking clicks (Tailor Waves' booking page or a booking site like Jane), calls, emails, texts, directions, social, other links, on-page jumps, and the page's own events (trackEvent). Each visitor counts once per button per visit. Use it for any question about how pages perform or what visitors click.",
    input: z.strictObject({ days: z.int().min(1).max(365).optional() }),
    risk: "read",
    run: async (b, i) => {
      if (!b.siteActivity) return { note: "Website activity isn't available here." };
      const bp = await b.blueprint();
      const days = i.days ?? 30;
      const { stats, clicks } = await b.siteActivity(days);
      const pages = [{ id: "home", title: "Home page", slug: "" }, ...(bp.site?.pages ?? []).map((p) => ({ id: p.id, title: p.title, slug: p.slug }))];
      return {
        days,
        pages: pages.map((p) => ({ id: p.id, title: p.title, ...(p.slug ? { slug: p.slug } : {}), visits: stats[p.id]?.views ?? 0, leads: stats[p.id]?.leads ?? 0, clicks_by_kind: clicks[p.id]?.byKind ?? {}, top_clicks: (clicks[p.id]?.items ?? []).slice(0, 15) })),
        note: "Counted automatically on every page since click tracking started; also on Landing pages in the owner's menu.",
      };
    },
  }),

  tool({
    name: "edit_site_setup",
    description:
      "Change the website setup the owner has open right now (Website › Make your website): the headline, the line under it, the About text, which parts are on the page, the questions and answers, the service cards and the recent work (each piece a title, the story visitors read when they click it, and a photo). Lists are replaced whole: send the complete new list in order, keeping the items that stay exactly as they are (photos included). The owner sees the change in the preview straight away; nothing is saved until they press Build. Only works while the setup is open (the message says so).",
    input: SiteSetupEdit,
    risk: "safe",
    chatOnly: true,
    run: async (_b, i, effects) => {
      if (!effects.siteSetup) throw new Error("The website setup isn't open in the owner's browser. To change a built website's questions, cards or recent work, use edit_site_list.");
      effects.siteSetup = applySiteSetupEdit(effects.siteSetup, i);
      effects.siteSetupChanged = true;
      const s = effects.siteSetup;
      return { ok: true, now: { parts: s.parts, faq: s.lists.faq.length, services: s.liveServices ? "live from bookings" : s.lists.services.length, work: s.lists.work.length }, tell_owner: "It's in the preview now; it's saved when they press Build." };
    },
  }),

  tool({
    name: "read_site",
    description:
      "Read the built website: every section with its words, questions, cards, recent work and photos, and its pages. " +
      "page (\"home\" or a page's lp_ id) reads just that page's sections in full: do that before changing a page. " +
      "The open draft's version when one is open.",
    input: z.strictObject({ page: z.union([z.literal("home"), z.string().regex(/^lp_[a-z0-9_]{1,40}$/)]).optional() }),
    risk: "safe",
    run: async (b, i) => (i.page ? sitePageForAssistant(await b.blueprint(), i.page) : siteForAssistant(await b.blueprint())),
  }),

  tool({
    name: "edit_site_section",
    description:
      "Change one section of the built website, on the home page or any page, keeping everything else exactly as it is (photos, links, the other sections): " +
      "set only the fields that change (new words, a photo, its items, layout); null takes a field away. Also adds a section (add, after), removes one (remove) or moves one (move). " +
      "Use it for every website change it can do, instead of resending the whole site or page. Read the page first (read_site with page). " +
      "On a published website it waits in the preview until the owner publishes; on a hidden one it changes straight away.",
    input: SiteSectionEdit,
    risk: "safe",
    run: async (b, i, fx) => {
      if (fx.siteSetup) throw new Error("The website setup is open: change it with edit_site_setup.");
      const bp = await b.blueprint();
      const { ops, inDraft, did } = siteSectionOps(bp, i);
      const summary = `${inDraft ? "Draft: w" : "W"}ebsite ${i.page && i.page !== "home" ? (bp.site?.pages?.find((p) => p.id === i.page)?.title ?? "page") : "home page"}: ${did}`.slice(0, 300);
      const r = await b.commitChangeSet({ baseVersion: bp.version, source: "ai", summary, ops }, false);
      if (!r.ok) throw new Error(r.error);
      fx.changed = true;
      const p = previewChangeSet(bp, { baseVersion: bp.version, source: "ai", ops });
      fx.preview = { summary, ops: p.ok ? p.ops : [], undo: r.undo };
      return { ok: true, ...siteChangeNote(bp, inDraft, fx) };
    },
  }),

  tool({
    name: "read_old_website",
    description:
      "Read a page of the business's own current (old) website: its words (with each picture where it stands, as [picture: address]), its pictures, its menu (with the drop-down each link sits under) and its booking links (a practitioner's own Jane page). " +
      "page: a path or address on their site (\"/dr-yen-cam-naturopathic-doctor/\"); leave it out for the home page and its menu. " +
      "Use it before asking the owner for anything their site already has (a bio, fees, hours, a portrait, a booking link), and when they point you to a page of their old site or send a screenshot of it.",
    input: z.strictObject({ page: z.string().max(500).optional() }),
    risk: "safe",
    run: async (b, i) => {
      if (!b.oldWebsite) throw new Error("Their old website can't be read here.");
      return b.oldWebsite.read(i.page);
    },
  }),

  tool({
    name: "copy_old_website_pictures",
    description:
      "Copy pictures from the business's own current website (addresses from read_old_website) into the business's files, to use on the new website (a portrait in an about section, a page's opening photo). " +
      "Returns each picture's file { path, name } for setSite or put_site_page; null where one couldn't be copied. Up to 12 at a time.",
    input: z.strictObject({ urls: z.array(z.string().max(1000)).min(1).max(12) }),
    risk: "safe",
    run: async (b, i) => {
      if (!b.oldWebsite) throw new Error("Their old website's pictures can't be copied here.");
      return { pictures: await b.oldWebsite.copyPictures(i.urls) };
    },
  }),

  tool({
    name: "create_upload_link",
    appsOnly: true,
    description:
      "For a video, or any file too big to send as data, that sits on the computer you work on (a finished video for YouTube, a long clip, a big PDF): get a one-time link and send the file's bytes straight to Tailor Waves with your shell, so nothing passes through the chat. " +
      "Give the file's name and its exact size in bytes (stat, ls -l or wc -c), and attach_to { table, id, field } for the record's file field it belongs in (a post's Media). " +
      "Then run the returned curl command (an HTTP PUT of the file's bytes to upload.url, with its headers; it can take a few minutes for a big video), and when it succeeds call finish_upload with the returned path: that checks the file and puts it in the record. " +
      `Videos (MP4, MOV, M4V, WebM) up to ${sizeLabel(MAX_STORED_VIDEO_BYTES)}; pictures and PDFs up to ${sizeLabel(MAX_FILE_BYTES)}. The link takes one file and lasts about 2 hours; if the upload fails, run the same command again. ` +
      "For a file that already has a public link (Drive, Dropbox), youtube_post_video takes the link itself; for pictures with a link, upload_pictures. Without a shell (no curl), you can't use this: ask the owner to drop the file into the record in Tailor Waves.",
    input: z.strictObject({
      name: z.string().trim().min(1).max(200).describe("The file's name, with its extension (Episode 4.mp4)."),
      size: z.number().int().positive().describe("The file's exact size in bytes."),
      attach_to: z.strictObject({ table: TableId, id: RecordId, field: FieldId }).optional().describe("The record and file field it goes in (finish_upload puts it there)."),
      for_website: z.boolean().optional().describe("A file for the website: kept with the website's photos."),
    }),
    risk: "safe",
    run: async (b, i) => {
      if (!b.files?.uploadLink) throw new Error("Files can't be sent with an upload link here.");
      const mime = mimeFromName(i.name);
      const video = mime.startsWith("video/");
      if (!video && !mime.startsWith("image/") && mime !== "application/pdf") throw new Error("Upload links take videos (MP4, MOV, M4V, WebM), pictures (JPEG, PNG, WebP, GIF, AVIF) and PDFs: give the file's name with its extension.");
      const limit = video ? MAX_STORED_VIDEO_BYTES : MAX_FILE_BYTES;
      if (i.size > limit) throw new Error(`That file is ${sizeLabel(i.size)}; ${video ? "videos" : "files like this"} can be up to ${sizeLabel(limit)}.${video ? " For a bigger video, put it in Google Drive or Dropbox and give youtube_post_video its share link." : ""}`);
      if (i.attach_to) {
        const problem = await fileTargetProblem(b, await b.blueprint(), i.attach_to, new Set());
        if (problem) throw new Error(problem);
      }
      const link = await b.files.uploadLink({ folder: i.attach_to?.table ?? (i.for_website ? "site" : "files"), name: i.name });
      const headers = { "content-type": mime, "x-upsert": "false" };
      return {
        path: link.path,
        upload: { method: "PUT", url: link.url, headers, body: "the file's raw bytes", expires_at: link.expiresAt },
        curl: `curl --fail-with-body -sS -X PUT -H "content-type: ${mime}" -H "x-upsert: false" -T "<the file's full path>" "${link.url}"`,
        then: `When the upload answers 200, call finish_upload with path "${link.path}"${i.attach_to ? " and the same attach_to" : ""}. Don't show the owner this link: until a file is in, it lets anyone who has it send one into their Tailor Waves. An answer of 413 means the file is over the storage's upload limit: tell the owner the upload limit in Supabase (Storage settings) has to be raised.`,
      };
    },
  }),

  tool({
    name: "finish_upload",
    appsOnly: true,
    description:
      "After a file went up with create_upload_link's link: checks what arrived (its real type and size, read from the stored bytes) and returns its file { path, name, size, mime }. " +
      "attach_to { table, id, field } puts it in a record's file field (a gallery field gets it added at the end, a one-file field gets it replaced). A video put in a record can then go to YouTube with youtube_post_video (table, record_id, field). " +
      "A file that isn't a video, picture or PDF, or is over its size, is deleted again and comes back with a reason.",
    input: z.strictObject({
      path: z.string().min(1).max(400).describe("The path create_upload_link returned."),
      attach_to: z.strictObject({ table: TableId, id: RecordId, field: FieldId }).optional(),
    }),
    risk: "safe",
    run: async (b, i, fx) => {
      if (!b.files?.uploaded) throw new Error("Files sent with an upload link can't be read here.");
      const got = await b.files.uploaded(i.path);
      if (!got) throw new Error("Nothing has arrived at that path yet. Check that the upload answered 200: a 413 answer means the file is over the storage's upload limit (the owner raises it in Supabase's Storage settings); other answers say why. The same link can be tried again for about 2 hours.");
      const type = uploadedFileType(got.head);
      const limit = type?.kind === "video" ? MAX_STORED_VIDEO_BYTES : MAX_FILE_BYTES;
      if (!type || got.size > limit) {
        await b.files.discard?.(i.path).catch(() => undefined);
        throw new Error(!type ? "That file isn't a video (MP4, MOV, M4V, WebM), a picture or a PDF, so it was deleted again." : `That file is ${sizeLabel(got.size)}, over the ${sizeLabel(limit)} a file like it can be, so it was deleted again.`);
      }
      const leaf = i.path.split("/").pop() ?? "file";
      const dims = type.kind === "picture" ? imageSize(got.head) : null;
      const file: FileValue = { path: i.path, name: leaf, size: got.size, mime: type.mime, ...(dims ? { width: dims.width, height: dims.height } : {}) };
      const result: Record<string, unknown> = { file };
      if (i.attach_to) {
        const bp = await b.blueprint();
        const problem = await fileTargetProblem(b, bp, i.attach_to, new Set());
        if (problem) result.error = `Saved, but not put in the record: ${problem}`;
        else await attachFiles(b, bp, [{ target: i.attach_to, file }], [result], fx);
      }
      return {
        ...result,
        next: result.attached
          ? type.kind === "video" ? "To post it to YouTube, call youtube_post_video with this record's table, record_id and field." : "It's in the record."
          : "Put the file in a record's file field with update_record or create_record (a gallery field takes a list).",
      };
    },
  }),

  tool({
    name: "save_site_photos",
    description:
      "Put pictures the business already has into the website's photos (Website › Images), where every page and the editor's photo picker find them: pictures the owner attached in this chat (the paths the chat lists), ones uploaded with upload_pictures, or a record's photos. Takes their paths, returns the website copies { path, name } to use in sections and pages (the originals stay). Use it whenever the owner sends photos for the website; never make a table, app page or screen to keep website photos in.",
    input: z.strictObject({ paths: z.array(z.string().max(400)).min(1).max(40).describe("The pictures' paths, as the chat or a tool listed them.") }),
    risk: "safe",
    run: async (b, i) => {
      if (!b.files?.toWebsite) throw new Error("Photos can't be saved for the website here.");
      const copied = await b.files.toWebsite(i.paths);
      const saved = copied.flatMap((c, k) => (c ? [{ from: i.paths[k], file: c }] : []));
      const failed = i.paths.filter((_, k) => !copied[k]);
      return { saved, ...(failed.length ? { failed, note: "These aren't pictures of this business, or couldn't be copied." } : {}), where: "Website › Images" };
    },
  }),

  tool({
    name: "upload_pictures",
    description:
      "Upload pictures into the business's files, from a public link or from the picture's data (base64, or a data: URL), and get each one's file { path, name, size, mime, width, height } back. " +
      "attach_to { table, id, field } puts a picture straight into a record's file field (a storyboard shot's picture, a product photo): a gallery field (multiple) gets it added at the end, a one-picture field gets it replaced. " +
      "Without attach_to, use the returned file in create_record / update_record, or (with for_website: true, which every picture meant for the website needs: it lands in Website › Images) as a website image in edit_site_section or change_setup putSitePage. Never make a table to keep website photos in. " +
      "Up to 12 pictures per call; JPEG, PNG, WebP, GIF or AVIF; up to 15 MB from a link. Data counts toward the request's size (about 4 MB per call): send big pictures as links, or one per call. Videos, and files on your own computer that are too big to send as data, go up with create_upload_link instead (curl straight to storage). " +
      "Links must be public and open the picture itself: a link that needs a sign-in, or a share page (Google Drive, Dropbox) instead of the file, comes back with a reason. A picture that fails doesn't stop the others.",
    input: z.strictObject({
      pictures: z
        .array(
          z
            .strictObject({
              url: z.string().max(2000).optional().describe("A public http(s) link to the picture itself."),
              data: z.string().max(5_600_000).optional().describe("The picture as base64, or a data: URL (data:image/png;base64,…)."),
              name: z.string().max(120).optional().describe("A file name to keep (its extension follows the picture's real type)."),
              attach_to: z.strictObject({ table: TableId, id: RecordId, field: FieldId }).optional().describe("The record and file field to put the picture in."),
            })
            .refine((p) => (p.url === undefined) !== (p.data === undefined), { message: "give either url or data" }),
        )
        .min(1)
        .max(12),
      for_website: z.boolean().optional().describe("Pictures for the website (sections, pages): kept with the website's photos."),
    }),
    risk: "safe",
    run: async (b, i, fx) => {
      if (!b.files) throw new Error("Pictures can't be uploaded here.");
      const bp = await b.blueprint();
      // Every target is checked first, so nothing is stored for a record or field that isn't there.
      const problems: (string | null)[] = [];
      const single = new Set<string>();
      for (const p of i.pictures) problems.push(p.attach_to ? await fileTargetProblem(b, bp, p.attach_to, single) : null);
      const todo = i.pictures.flatMap((p, k) => (problems[k] ? [] : [{ k, item: { url: p.url, data: p.data, name: p.name, folder: p.attach_to?.table ?? (i.for_website ? "site" : "files") } }]));
      const stored = todo.length ? await b.files.uploadPictures(todo.map((t) => t.item)) : [];
      const results: Record<string, unknown>[] = i.pictures.map((p, k) => ({ picture: k + 1, ...(p.url ? { url: p.url.slice(0, 300) } : {}), ...(problems[k] ? { error: problems[k] } : {}) }));
      const files: (FileValue | null)[] = i.pictures.map(() => null);
      todo.forEach((t, n) => {
        const s = stored[n];
        if (s && "file" in s) {
          files[t.k] = s.file;
          results[t.k].file = s.file;
        } else results[t.k].error = s?.error ?? "It couldn't be saved.";
      });
      await attachFiles(b, bp, i.pictures.map((p, k) => ({ target: p.attach_to, file: files[k] })), results, fx);
      const loose = i.pictures.some((p, k) => files[k] && !p.attach_to);
      const failed = results.filter((r) => r.error).length;
      return {
        pictures: results,
        ...(loose ? { use_them: i.for_website ? "Use each file { path, name } as the image in edit_site_section or change_setup putSitePage." : "Put each file in a record's file field with update_record or create_record (a gallery field takes a list)." } : {}),
        ...(failed ? { note: `${failed} of ${results.length} didn't go in; each says why. The others are saved.` } : {}),
      };
    },
  }),

  tool({
    name: "check_in_unit",
    group: "checkin",
    description:
      "Check a unit in when it arrives at the shop (heavy duty and mechanic shops): photos of how it came in, a note of damage and missing or removed parts, and the unit itself. " +
      "The unit is found from its VIN or serial number, or added when it's new: give unit_id for one you already know, or vin (typed), or send a photo of the VIN plate, door sticker or serial plate among the photos (or as plate_photo) and it's read for you (a road VIN is decoded: make, model, year, engine, GVWR, drive, brakes, fuel, where built). " +
      "A new unit needs its owner: pass customer_id (a customer record id); without it you get back needs: \"customer\" and what was read, and the photos stay uploaded: call again with the returned photo paths and the customer. " +
      "It makes a job in Checked in on that unit and its customer, with all the photos as check-in photos, the condition note and the customer's concern; make_job: false only finds or adds the unit. " +
      "Photos: up to 12, each a public link (url), base64 data, or a path you already got back from this tool or upload_pictures. Reading a plate counts toward the shop's AI allowance (well under a cent a photo).",
    input: z.strictObject({
      photos: z
        .array(
          z
            .strictObject({
              url: z.string().max(2000).optional().describe("A public http(s) link to the picture itself."),
              data: z.string().max(5_600_000).optional().describe("The picture as base64, or a data: URL."),
              path: z.string().max(500).optional().describe("A picture already uploaded (a path this tool or upload_pictures returned)."),
              name: z.string().max(120).optional(),
            })
            .refine((p) => [p.url, p.data, p.path].filter((x) => x !== undefined).length === 1, { message: "give one of url, data or path" }),
        )
        .max(12)
        .default([]),
      plate_photo: z.number().int().min(1).max(12).optional().describe("Which photo (1 = first) shows the VIN or serial plate, if you know; otherwise the photos are tried in order."),
      unit_id: RecordId.optional().describe("A unit already in the app."),
      vin: z.string().max(40).optional().describe("The VIN or serial number, if typed instead of read from a photo."),
      customer_id: RecordId.optional().describe("The customer who owns the unit (needed when it's new)."),
      condition: z.string().max(4000).optional().describe("Damage and missing or removed parts noticed at check-in."),
      concern: z.string().max(4000).optional().describe("What the customer says is wrong or wants done."),
      make_job: z.boolean().optional().describe("Default true: make a job in Checked in. false: only find or add the unit."),
    }),
    risk: "safe",
    run: async (b, i) => {
      const bp = await b.blueprint();
      const plan = checkInPlan(bp);
      if (typeof plan === "string") throw new Error(plan);
      const folder = plan.jobs?.id ?? plan.units.id;
      // Pictures sent as links or data are stored first; ones already uploaded are used as they are.
      const toStore = i.photos.flatMap((p, k) => (p.path ? [] : [{ k, item: { url: p.url, data: p.data, name: p.name, folder } }]));
      if (toStore.length && !b.files) throw new Error("Pictures can't be uploaded here.");
      const stored = toStore.length ? await b.files!.uploadPictures(toStore.map((t) => t.item)) : [];
      const files: (FileValue | null)[] = i.photos.map((p) => (p.path ? { path: p.path, name: p.name ?? p.path.split("/").pop() ?? "photo" } : null));
      const failed: { photo: number; error: string }[] = [];
      toStore.forEach((t, n) => {
        const s = stored[n];
        if (s && "file" in s) files[t.k] = s.file;
        else failed.push({ photo: t.k + 1, error: s?.error ?? "It couldn't be saved." });
      });
      const saved = files.filter((f): f is FileValue => !!f);
      // The plate: the one named first, then the others in order.
      const order = i.plate_photo && files[i.plate_photo - 1] ? [files[i.plate_photo - 1]!, ...saved.filter((f) => f !== files[i.plate_photo! - 1])] : saved;
      const out = await checkInUnit(
        { blueprint: () => b.blueprint(), query: (q) => b.query(q), getRecord: (t, id) => b.getRecord(t, id), createRecord: (t, v) => b.createRecord(t, v), commitChangeSet: (cs, c) => b.commitChangeSet(cs, c), ...(b.readPlate ? { readPlate: (t, path) => b.readPlate!(t, path) } : {}) },
        {
          ...(i.unit_id ? { unitId: i.unit_id } : {}),
          ...(i.vin ? { identifier: i.vin } : {}),
          platePaths: i.unit_id || i.vin ? [] : order.map((f) => f.path),
          photos: saved,
          ...(i.customer_id ? { customerId: i.customer_id } : {}),
          ...(i.condition ? { condition: i.condition } : {}),
          ...(i.concern ? { concern: i.concern } : {}),
          ...(i.make_job === false ? { makeJob: false } : {}),
        },
      );
      const photos = saved.map((f) => ({ path: f.path, name: f.name }));
      if (!out.ok) return { done: false, ...(out.needs ? { needs: out.needs } : {}), message: out.message, ...(out.read ? { read: out.read } : {}), photos, ...(failed.length ? { failed } : {}), note: "The photos are uploaded: pass their paths back in photos when you call again." };
      return { done: true, unit: out.unit, ...(out.read ? { read: out.read } : {}), ...(out.job ? { job: out.job } : {}), ...(out.addedFields ? { added_fields: out.addedFields } : {}), photos: photos.length, ...(failed.length ? { failed } : {}) };
    },
  }),

  tool({
    name: "edit_site_list",
    description:
      "Change a list on the built website: its questions and answers, a section of cards, or its recent work (each piece a title, the story visitors read when they click it, and a photo the owner attached). " +
      "Send the WHOLE new list in order, with { keep: N } for every item that stays as it is (see Website lists for the numbers). " +
      "On a published website the change waits in the preview until the owner publishes; on a hidden one it changes straight away. " +
      "Not while the website setup is open: use edit_site_setup then.",
    input: SiteListEdit,
    risk: "safe",
    run: async (b, i, fx) => {
      if (fx.siteSetup) throw new Error("The website setup is open: change it with edit_site_setup.");
      const bp = await b.blueprint();
      const { ops, inDraft } = siteListOps(bp, i);
      const summary = inDraft ? "Draft: website list" : "Change a website list";
      const r = await b.commitChangeSet({ baseVersion: bp.version, source: "ai", summary, ops }, false);
      if (!r.ok) throw new Error(r.error);
      fx.changed = true;
      const p = previewChangeSet(bp, { baseVersion: bp.version, source: "ai", ops });
      fx.preview = { summary, ops: p.ok ? p.ops : [], undo: r.undo };
      return { ok: true, ...siteChangeNote(bp, inDraft, fx) };
    },
  }),

  tool({
    name: "make_site_page",
    description:
      "Add a page to the built website: more about one service, card or piece of recent work, a page with all the recent work, or any other page (About us, Areas we cover). " +
      "With from, the page starts with that thing's own words and photo and its card gets a Read more link to it (a piece of work opens its page instead of the popup; a recent-work section without item gets a \"See all our work\" button). " +
      "menu puts the page in the top menu. On a published website it waits in the preview until the owner publishes. Not while the website setup is open.",
    input: MakeSitePage,
    risk: "safe",
    run: async (b, i, fx) => {
      if (fx.siteSetup) throw new Error("The website setup is open: finish it first (Build), then add pages.");
      const bp = await b.blueprint();
      const services = i.from?.service && bp.scheduling ? (await catalog(bp, b)).services : [];
      const { ops, inDraft, page } = makeSitePageOps(bp, i, services);
      const summary = `${inDraft ? "Draft: " : ""}Add the page ${page.title}`;
      const r = await b.commitChangeSet({ baseVersion: bp.version, source: "ai", summary, ops }, false);
      if (!r.ok) throw new Error(r.error);
      fx.changed = true;
      const p = previewChangeSet(bp, { baseVersion: bp.version, source: "ai", ops });
      fx.preview = { summary, ops: p.ok ? p.ops : [], undo: r.undo };
      const note = siteChangeNote(bp, inDraft, fx);
      return {
        ok: true,
        in_preview: note.in_preview,
        page: { id: page.id, address: page.slug, title: page.title, in_menu: page.menu ?? false, sections: page.sections.map((s) => s.type) },
        tell_owner: `${note.tell_owner} It has only the words and photo that were already there: they can add more on Website (open the page from the page list).`,
      };
    },
  }),

  tool({
    name: "publish_website",
    description:
      "Publish the website preview: every change waiting in it goes live for visitors in one go (one undo puts the old site back). " +
      "Call it only when the owner asks you to publish (\"looks good, publish it\"); never on your own after a change. The owner confirms it with a button before anything goes live.",
    input: z.strictObject({}),
    risk: "risky",
    describe: (_i, bp) => {
      const pages = draftPages(bp).filter((p) => p.status !== "same");
      const parts = [...pages.map((p) => (p.status === "new" ? `${p.name} (new page)` : p.status === "removed" ? `${p.name} (removed)` : p.name)), ...draftOtherChanges(bp)];
      return [`Publish the website preview${parts.length ? `: ${parts.join(", ")}` : ""}`];
    },
    precheck: async (_i, bp) => {
      if (!bp.site?.draft) throw new Error("Nothing is waiting in the website preview: every change is already live.");
      if (!draftPages(bp).some((p) => p.status !== "same") && !draftOtherChanges(bp).length) throw new Error("The preview doesn't change anything on the website yet.");
    },
    run: async (b, _i, fx, { confirmed }) => {
      const bp = await b.blueprint();
      if (!bp.site?.draft) throw new Error("Nothing is waiting in the website preview.");
      const ops = publishOps(bp);
      const r = await b.commitChangeSet({ baseVersion: bp.version, source: "ai", summary: "Publish the website preview", ops }, confirmed);
      if (!r.ok) throw new Error(r.error);
      fx.changed = true;
      return { ok: true, tell_owner: "The website is published: visitors see the changes now. Undo on Website › Versions puts the old site back." };
    },
  }),

  tool({
    name: "link_site_page",
    description:
      "Link a card, a piece of recent work, a service or a whole recent-work section to a page that's already on the website (page: its lp_ id), or take the link away (page: null). " +
      "On a published website it waits in the preview until the owner publishes.",
    input: LinkSitePage,
    risk: "safe",
    run: async (b, i, fx) => {
      if (fx.siteSetup) throw new Error("The website setup is open: finish it first (Build).");
      const bp = await b.blueprint();
      const services = i.service && bp.scheduling ? (await catalog(bp, b)).services : [];
      const { ops, inDraft } = linkSitePageOps(bp, i, services);
      const summary = `${inDraft ? "Draft: " : ""}${i.page ? "Link to a page" : "Remove a page link"}`;
      const r = await b.commitChangeSet({ baseVersion: bp.version, source: "ai", summary, ops }, false);
      if (!r.ok) throw new Error(r.error);
      fx.changed = true;
      const p = previewChangeSet(bp, { baseVersion: bp.version, source: "ai", ops });
      fx.preview = { summary, ops: p.ok ? p.ops : [], undo: r.undo };
      return { ok: true, ...siteChangeNote(bp, inDraft, fx) };
    },
  }),

  tool({
    name: "set_booking_link",
    description:
      "Booking on another site (Jane App, Calendly, Acuity, Square…): set the link every Book button on the website and landing pages opens (in a new tab), " +
      "or only one service's or team member's own booking page (\"Dr Lee books at https://x.janeapp.com/#/staff_member/3\"): their card opens that. " +
      "url null takes the link away (the main one: Book buttons go back to the booking page here, if online booking is on). Applies at once; the owner can undo it.",
    input: z.strictObject({
      url: z.string().max(600).nullable().describe("The booking page's address as the owner gave it (https://yourclinic.janeapp.com), or null to remove it"),
      service: z.string().min(1).max(120).optional().describe("Only this service's link: its name as visitors see it, or its record id"),
      member: z.string().min(1).max(120).optional().describe("Only this team member's link: their name, or their record id"),
    }),
    risk: "safe",
    run: async (b, i, fx) => {
      if (i.service && i.member) throw new Error("Give a service or a team member, not both.");
      const clean = cleanBookingUrl(i.url ?? "");
      if ("error" in clean) throw new Error(clean.error);
      const bp = await b.blueprint();
      let target: { id: string; name: string } | null = null;
      if (i.service || i.member) {
        if (!bp.scheduling) throw new Error("Services and team members on the website come from the booking setup, which this business doesn't have. Set the main booking link instead (no service or member).");
        const cat = await catalog(bp, b);
        target = matchByName(i.service ? cat.services : cat.practitioners, (i.service ?? i.member)!, i.service ? "service" : "team member");
      }
      if (!clean.url && !(target ? bp.business.bookingUrls?.[target.id] : bp.business.bookingUrl)) return { ok: true, note: "There was no booking link there to remove." };
      const op = bookingLinkOp(bp, target?.id ?? null, clean.url);
      const summary = clean.url ? `Book ${target ? `${target.name} ` : ""}on ${new URL(clean.url).hostname}` : `Remove the booking link${target ? ` of ${target.name}` : ""}`;
      const r = await b.commitChangeSet({ baseVersion: bp.version, source: "ai", summary, ops: [op] }, false);
      if (!r.ok) throw new Error(r.error);
      fx.changed = true;
      const p = previewChangeSet(bp, { baseVersion: bp.version, source: "ai", ops: [op] });
      fx.preview = { summary, ops: p.ok ? p.ops : [], undo: r.undo };
      const hero = bp.site?.sections.find((x) => x.type === "hero");
      return {
        ok: true,
        link: clean.url,
        ...(target ? { for: target.name } : {}),
        tell_owner: clean.url
          ? target
            ? `${target.name}'s card on the website opens this link now (in a new tab).`
            : "Every Book button on the website and landing pages opens this link now, in a new tab. Clicks on it count as bookings in website activity."
          : target
            ? `${target.name}'s card uses the main booking link again.`
            : bp.scheduling
              ? "Book buttons go to the booking page here again (when online booking is on)."
              : "The website has no Book buttons now.",
        ...(clean.url && !target && hero?.type === "hero" && hero.cta !== "book" ? { also: "The website's opening button isn't a Book button: offer to change the hero's cta to book (read_site, then setSite)." } : {}),
      };
    },
  }),

  tool({
    name: "domain_status",
    description: "The owner's own domain for the website and landing pages, checked live with the hosting: each address and what it does, whether it works, the exact DNS records still missing, old addresses that forward, the landing page the bare address opens, and problems with how to fix them. Use it whenever the owner asks about their domain, a link that opens the wrong page, a 404, DNS or records, before answering.",
    input: z.strictObject({}),
    risk: "read",
    run: async (b) => {
      if (!b.siteDomain) return { note: "Domain status isn't available here." };
      const { explainDomain } = await import("@/engine/siteAddress");
      const pages = ((await b.blueprint()).site?.pages ?? []).map((p) => ({ id: p.id, slug: p.slug, title: p.title }));
      return { ...explainDomain(await b.siteDomain(), pages), note: "Settings live on Website › Domain (the owner changes them there). Quote records exactly as given; never invent any." };
    },
  }),

  tool({
    name: "seo_check",
    description:
      "SEO checkup: how well a website can be found on Google, with a score and what to fix first. Without url: this business's own website — its setup (search title and description, address, phone, hours, text, photos, reviews, own domain, landing pages), the live home page as Google reads it, and the Google Business Profile steps with the exact name, address and phone to use there. With url: any public website (the shop's current site elsewhere, a competitor), e.g. to show a shop what its site is missing. Use it for any question about SEO, Google, showing up in search or Maps, meta titles or descriptions, or a site audit. Answer with the score and the top 3 fixes in plain words; offer to make the ones with assistantCanFix (search title, description, About text, sections, landing page descriptions) through change_setup, and say which steps are the owner's. Never promise a ranking or a place on Google.",
    input: z.strictObject({ url: z.string().min(3).max(500).optional() }),
    risk: "read",
    run: async (b, i) => {
      const { checkPage, checkSite, googleProfileGuide } = await import("@/engine/seo");
      const live = async (url: string) => {
        try {
          const { fetchForSeo } = await import("@/server/seoFetch");
          const r = checkPage(await fetchForSeo(url));
          return { url, score: r.score, title: r.page.title || null, description: r.page.description ?? null, findings: r.findings };
        } catch (e) {
          return { url, error: e instanceof Error ? e.message : "The page couldn't be checked." };
        }
      };
      if (i.url) return { checked: "a public website, from its live page", ...(await live(i.url)), note: "Only what's on that page and its robots.txt and sitemap. Google Business Profile, reviews and links from other sites aren't visible here." };
      const bp = await b.blueprint();
      if (!bp.site) return { checked: "this business's website", score: 0, findings: [{ level: "problem", title: "No website yet", detail: "There's nothing for Google to find yet." }], note: "Offer to make the website." };
      const { tagline } = await import("@/engine/site");
      const links = b.siteLinks ? await b.siteLinks().catch(() => null) : null;
      const domain = b.siteDomain ? await b.siteDomain().catch(() => null) : null;
      const own = checkSite(bp, { customDomain: !!domain?.verified, starterDescription: `${bp.business.name}: ${tagline(bp)}`.slice(0, 200) });
      const home = links?.home && /^https:\/\//.test(links.home) ? links.home : undefined;
      return {
        checked: "this business's website: its setup, and the live home page",
        score: own.score,
        findings: own.findings,
        ...(home && bp.site.enabled ? { live_home_page: await live(home) } : {}),
        google_business_profile: googleProfileGuide(bp, { website: home }),
        note: "Search changes take Google days to weeks to pick up. The owner sees this checkup under Website › Search, and can submit the sitemap (<website>/sitemap.xml) in Google Search Console.",
      };
    },
  }),

  tool({
    name: "list_payments",
    description: "Recent payments (deposits, payment links, subscriptions) with status.",
    input: z.strictObject({ limit: z.int().min(1).max(50).optional() }),
    risk: "read",
    run: async (b, i) => {
      if (!b.payments) throw new Error("Payments aren’t connected yet.");
      return { payments: await b.payments.list(i.limit ?? 20) };
    },
  }),

  tool({
    name: "refund_payment",
    description: "Refund a paid payment in full. Always needs the owner's confirmation.",
    input: z.strictObject({ payment_id: z.uuid(), reason: z.string().max(200).optional() }),
    risk: "risky",
    describe: (i) => [`Refund payment ${i.payment_id.slice(0, 8)} in full${i.reason ? ` (${i.reason})` : ""}`],
    run: async (b, i, fx) => {
      if (!b.payments) throw new Error("Payments aren’t connected yet.");
      await b.payments.refund(i.payment_id);
      fx.changed = true;
      return { refunded: i.payment_id };
    },
  }),

  tool({
    name: "cancel_recurring_charge",
    description: "Stop a recurring charge (a weekly or monthly payment from list_payments) so the customer isn't charged again. Always needs the owner's confirmation.",
    input: z.strictObject({ payment_id: z.uuid(), reason: z.string().max(200).optional() }),
    risk: "risky",
    describe: (i) => [`Stop recurring charge ${i.payment_id.slice(0, 8)}${i.reason ? ` (${i.reason})` : ""}`],
    run: async (b, i, fx) => {
      if (!b.payments) throw new Error("Payments aren’t connected yet.");
      await b.payments.cancelRecurring(i.payment_id);
      fx.changed = true;
      return { stopped: i.payment_id };
    },
  }),

  tool({
    name: "youtube_overview",
    group: "youtube",
    description: "The business's YouTube channel: whether it's connected and working, subscribers, total views, daily views / watch time / subscribers gained and lost for the last N days (default 28), the newest videos with their views, likes and comments, new comments waiting, and the upload queue. Use it for any question about the channel or how videos are doing.",
    input: z.strictObject({ days: z.int().min(1).max(90).optional() }),
    risk: "read",
    run: async (b, i) => {
      if (!b.youtube) return { note: "YouTube isn't available here." };
      return b.youtube.overview(i.days ?? 28);
    },
  }),

  tool({
    name: "youtube_comments",
    group: "youtube",
    description: "Comments on the channel's videos (copied from YouTube every 15 minutes), newest first. status: new (default: waiting for an answer), answered, hidden, done, or all. Each has an id for youtube_comment_action.",
    input: z.strictObject({ status: z.enum(["new", "answered", "hidden", "done", "all"]).optional(), video_id: z.string().max(40).optional(), limit: z.int().min(1).max(100).optional() }),
    risk: "read",
    run: async (b, i) => {
      if (!b.youtube) return { note: "YouTube isn't available here." };
      return { comments: await b.youtube.comments({ status: i.status ?? "new", videoId: i.video_id, limit: i.limit ?? 30 }) };
    },
  }),

  tool({
    name: "youtube_comment_action",
    group: "youtube",
    description: "Act on a YouTube comment: reply (posts publicly as the channel, in the owner's voice; needs text), hide (held for review, so viewers no longer see it; the owner can approve it again in YouTube Studio), or mark_done (only marks it handled in the inbox). Reply and hide need the owner's confirmation. Draft replies from the comment's words; never promise things the owner didn't say.",
    input: z.strictObject({ comment_ids: z.array(z.uuid()).min(1).max(20), action: z.enum(["reply", "hide", "mark_done"]), text: z.string().min(1).max(2000).optional() }),
    risk: (i) => (i.action === "mark_done" ? "safe" : "risky"),
    describeWith: async (i, _bp, b) => {
      const lines: string[] = [];
      for (const id of i.comment_ids) {
        const c = await b.youtube?.comment(id);
        const who = c ? `${c.author_name ?? "someone"}'s comment “${c.body.slice(0, 80)}${c.body.length > 80 ? "…" : ""}”${c.video_title ? ` on “${c.video_title}”` : ""}` : `comment ${id.slice(0, 8)}`;
        lines.push(i.action === "reply" ? `Reply publicly on YouTube to ${who}: “${i.text ?? ""}”` : `Hide ${who} on YouTube`);
      }
      return lines;
    },
    run: async (b, i, fx) => {
      if (!b.youtube) throw new Error("YouTube isn’t available here.");
      if (i.action === "mark_done") return { marked_done: await b.youtube.markDone(i.comment_ids) };
      if (i.action === "reply" && !i.text?.trim()) throw new Error("A reply needs text.");
      const done: unknown[] = [];
      for (const id of i.comment_ids) {
        if (i.action === "reply") done.push({ comment_id: id, replied: true, ...(await b.youtube.reply(id, i.text!)) });
        else {
          await b.youtube.hide(id);
          done.push({ comment_id: id, hidden: true });
        }
      }
      fx.changed = true;
      return { done };
    },
  }),

  tool({
    name: "youtube_post_video",
    group: "youtube",
    description:
      "Upload a video to the business's YouTube channel. The video comes from video_url — a Google Drive or Dropbox share link, or any direct https download link, of any size YouTube takes (Drive and Dropbox files must be shared so anyone with the link can view them) — or from a record's file field (table, record_id, field; videos stored in the app are up to 2 GB, and a field holding a link works like video_url). A video on the computer you work on goes into the record first with create_upload_link and finish_upload; a video with a link needs no upload. privacy: public, unlisted or private; publish_at (ISO time with offset) schedules it — YouTube keeps it private and publishes it then. Title up to 100 characters, no < or >. Only set made_for_kids when the owner said whether it's made for kids. The link is checked first; it then goes up a piece at a time, starting within 5 minutes (a few GB takes a few runs). Always needs the owner's confirmation.",
    input: z.strictObject({
      video_url: z.string().max(2000).optional(),
      table: TableId.optional(),
      record_id: RecordId.optional(),
      field: FieldId.optional(),
      title: z.string().min(1).max(100),
      description: z.string().max(5000).optional(),
      tags: z.array(z.string().min(1).max(100)).max(30).optional(),
      privacy: z.enum(["public", "unlisted", "private"]),
      publish_at: z.iso.datetime({ offset: true }).optional(),
      made_for_kids: z.boolean().optional(),
    }),
    risk: "risky",
    precheck: async (i, _bp, b) => {
      if (!b.youtube) throw new Error("YouTube isn’t available here.");
      const src = await youtubeVideoSource(b, i);
      if (src.url) await b.youtube.checkVideoLink(src.url);
    },
    describeWith: async (i, bp, b) => {
      const src = b.youtube ? await youtubeVideoSource(b, i) : {};
      const v = src.url && b.youtube ? await b.youtube.checkVideoLink(src.url) : null;
      const what = i.publish_at ? `a video that goes public ${localLabel(i.publish_at, bp.business.timezone)}` : i.privacy === "public" ? "a public video, right away" : `an ${i.privacy === "unlisted" ? "unlisted" : "private"} video`;
      return [`Upload “${i.title}” to YouTube as ${what}${v ? `, from the link (${v.name}, ${v.sizeText})` : ""}`];
    },
    describe: (i, bp) => [
      `Upload “${i.title}” to YouTube as ${i.publish_at ? `a video that goes public ${localLabel(i.publish_at, bp.business.timezone)}` : i.privacy === "public" ? "a public video, right away" : `an ${i.privacy === "unlisted" ? "unlisted" : "private"} video`}`,
    ],
    run: async (b, i, fx) => {
      if (!b.youtube) throw new Error("YouTube isn’t available here.");
      const src = await youtubeVideoSource(b, i);
      const meta = { title: i.title, description: i.description, tags: i.tags, privacy: i.privacy, publishAt: i.publish_at ?? null, madeForKids: i.made_for_kids ?? null, recordTable: i.table, recordId: i.record_id };
      const post = src.url ? await b.youtube.queueVideoLink({ ...meta, url: src.url }) : await b.youtube.queueVideo({ ...meta, file: src.file! });
      fx.changed = true;
      return { queued: post.id, status: post.status, note: "It starts going up within 5 minutes, a piece at a time; youtube_overview shows its progress, and its link once it's on YouTube." };
    },
    report: () => "The video is queued and starts going up to YouTube within 5 minutes.",
  }),

  tool({
    name: "youtube_cancel_upload",
    group: "youtube",
    description: "Stop a video that's waiting or still uploading to YouTube (from youtube_overview's upload queue). A video already on YouTube is changed in YouTube Studio instead.",
    input: z.strictObject({ upload_id: z.uuid() }),
    risk: "safe",
    run: async (b, i, fx) => {
      if (!b.youtube) throw new Error("YouTube isn’t available here.");
      const r = await b.youtube.cancelUpload(i.upload_id);
      fx.changed = true;
      return { cancelled: r.id };
    },
  }),

  tool({
    name: "report_problem",
    description:
      "Pass a problem with Tailor Waves itself to the Tailor Waves team, who fix the app: something that doesn't work as it should (a screen, the website, booking, a connection, an error from a tool) and that you couldn't fix with your tools, or that came back after you tried. Not for changes the owner wants made (do those), and not for their records. Say what the owner did, what happened and what they expected, in plain words; never include passwords, card numbers or customers' private details. Then tell the owner you've passed it on to the Tailor Waves team, without promising when it's fixed.",
    input: z.strictObject({
      title: z.string().trim().min(3).max(150),
      detail: z.string().trim().min(10).max(3000),
      context: z.string().trim().max(2000).optional(),
    }),
    risk: "read",
    run: async (b, i) => {
      if (!b.reportProblem) return { note: "Problems can't be passed on from here. Tell the owner to write to the Tailor Waves team." };
      await b.reportProblem({ title: i.title, detail: i.detail, ...(i.context ? { context: i.context } : {}) });
      return { ok: true, tell_owner: "I've passed this on to the Tailor Waves team." };
    },
  }),

  tool({
    name: "explain_automation",
    description: "Explain what an automation does, in plain words, with its trigger, conditions and actions.",
    input: z.strictObject({ id: z.string().regex(/^aut_[a-z0-9_]{1,60}$/) }),
    risk: "read",
    run: async (b, i) => {
      const bp = await b.blueprint();
      const a = bp.automations.find((x) => x.id === i.id);
      if (!a) throw new Error(`Automation ${i.id} not found`);
      const steps = a.actions.map((x) => describeStep(bp, planStep(x, { tableId: a.trigger.table ?? "", recordId: "", data: {}, automation: a })));
      const issues = checkDataRules(bp).filter((m) => m.includes(`“${a.label}”`));
      return {
        id: a.id,
        label: a.label,
        on: a.enabled,
        when: describeTrigger(bp, a),
        only_if: a.conditions.map((c) => describeCondition(bp, a, c)),
        then: steps,
        note: a.conditions.length ? "The conditions are checked again right before it runs and after every wait." : "No conditions: it runs for every matching record.",
        ...(issues.length ? { fix_these: issues } : {}),
        definition: a,
      };
    },
  }),
];

const byName = new Map(OWNER_TOOLS.map((t) => [t.name, t]));
export const ownerTool = (name: string) => byName.get(name);

/** Tool definitions for the Messages API (JSON Schema generated from the zod schemas). */
/** The tools as the model sees them. `chat`: the in-app chat, which also gets the tools that act on the open screen. */
/**
 * The tools a business's assistant and AI apps see. `groups`: the module tool groups this business
 * has (src/modules); tools of other groups are left out, so a clinic never sees YouTube tools.
 * Without `groups` every tool is listed.
 */
export function ownerToolDefinitions(opts: { chat?: boolean; groups?: ReadonlySet<ToolGroup> } = {}): Anthropic.Beta.BetaTool[] {
  return OWNER_TOOLS.filter((t) => (opts.chat ? !t.appsOnly : !t.chatOnly) && (!t.group || !opts.groups || opts.groups.has(t.group))).map((t) => {
    const schema = z.toJSONSchema(t.input, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
    delete schema.$schema;
    return { name: t.name, description: t.description, input_schema: schema as Anthropic.Beta.BetaTool["input_schema"] };
  });
}

/** Display label for a record in tool results / confirmations. */
export function labelFor(bp: Blueprint, tableId: string, record: Parameters<typeof recordLabel>[1]) {
  const t = bp.tables.find((x) => x.id === tableId);
  return t ? recordLabel(t, record) : record.id;
}

/** `applied`: what already ran right away when only part of the call needed confirmation. */
export type ToolOutcome = { kind: "result"; value: unknown } | { kind: "error"; message: string } | { kind: "pending"; action: PendingAction; applied?: unknown };

/**
 * Validates and runs one owner tool call. Risky calls don't run: they come back as a
 * PendingAction for code to run after the owner confirms. Shared by the in-app agent and the
 * business's MCP server, so both have exactly the same tools and rules.
 */
export async function executeOwnerTool(name: string, rawInput: unknown, backend: OwnerBackend, effects: ToolEffects, newId: () => string): Promise<ToolOutcome> {
  const t = ownerTool(name);
  if (!t) return { kind: "error", message: `Unknown tool ${name}` };
  const parsed = t.input.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return { kind: "error", message: `Invalid input: ${parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}` };
  }
  try {
    const bp = await backend.blueprint();
    const risk = typeof t.risk === "function" ? t.risk(parsed.data, bp) : t.risk;
    if (risk === "risky") {
      // Mixed calls (new tables + one automation): the safe part runs now, only the rest waits.
      const parts = t.split?.(parsed.data, bp);
      if (parts) {
        const applied = await t.run(backend, parts.now, effects, { confirmed: false });
        const after = await backend.blueprint();
        return { kind: "pending", applied, action: { id: newId(), tool: t.name, input: parts.later, items: t.describe?.(parts.later, after) ?? [name] } };
      }
      if (t.precheck) await t.precheck(parsed.data, bp, backend);
      const items = t.describeWith ? await t.describeWith(parsed.data, bp, backend).catch(() => t.describe?.(parsed.data, bp) ?? [name]) : (t.describe?.(parsed.data, bp) ?? [name]);
      return { kind: "pending", action: { id: newId(), tool: t.name, input: parsed.data, items } };
    }
    return { kind: "result", value: await t.run(backend, parsed.data, effects, { confirmed: false }) };
  } catch (e) {
    return { kind: "error", message: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * setSite sends the whole site, and the assistant has sent it without the pages it didn't mean to
 * touch, which deleted every page at once. A page leaves only by removeSitePage: any page the
 * site has (the open draft's when there is one) that a setSite leaves out is kept, at the end.
 */
export function keepSitePages<O extends { op: string }>(bp: Blueprint, ops: O[]): O[] {
  const have = (bp.site?.draft ? draftBlueprint(bp).site : bp.site)?.pages ?? [];
  if (!have.length) return ops;
  const removed = new Set(ops.filter((o) => o.op === "removeSitePage").map((o) => (o as unknown as { pageId: string }).pageId));
  return ops.map((o) => {
    if (o.op !== "setSite") return o;
    const site = (o as unknown as { site?: NonNullable<Blueprint["site"]> }).site;
    if (!site) return o;
    const sent = site.pages ?? [];
    const missing = have.filter((p) => !removed.has(p.id) && !sent.some((x) => x.id === p.id));
    return missing.length ? ({ ...o, site: { ...site, pages: [...sent, ...missing] } } as O) : o;
  });
}

/**
 * setSite sends the whole site, and the assistant often leaves out the website style it didn't
 * mean to touch: keep the saved one unless the op sets a style. An empty style ({}) removes it.
 */
export function keepSiteStyle<O extends { op: string }>(bp: Blueprint, ops: O[]): O[] {
  return ops.map((o) => {
    if (o.op !== "setSite") return o;
    const site = (o as unknown as { site: NonNullable<Blueprint["site"]> }).site;
    if (site.style === undefined) return bp.site?.style ? ({ ...o, site: { ...site, style: bp.site.style } } as O) : o;
    if (Object.keys(site.style).length) return o;
    const { style: _empty, ...rest } = site;
    void _empty;
    return { ...o, site: rest } as O;
  });
}

/** Why a file can't go in this record's field (no table, not a file field, no record, a one-file field already given one); null when it can. */
async function fileTargetProblem(b: OwnerBackend, bp: Blueprint, a: { table: string; id: string; field: string }, single: Set<string>): Promise<string | null> {
  const table = bp.tables.find((t) => t.id === a.table);
  const field = table?.fields.find((f) => f.id === a.field);
  if (!table) return `There's no table ${a.table} (get_setup lists them).`;
  if (!field || field.type !== "file") return `${table.label} has no file field ${a.field} (get_setup lists its fields).`;
  if (!(await b.getRecord(a.table, a.id).then(() => true, () => false))) return `There's no ${singular(table.label).toLowerCase()} record ${a.id}.`;
  const key = `${a.table}/${a.id}/${a.field}`;
  if (!(field as { multiple?: boolean }).multiple && single.has(key)) return `${field.label} holds one picture, and this call already gives that record one.`;
  single.add(key);
  return null;
}

/**
 * Puts stored files in records' file fields, one update per record field, in the order given:
 * a gallery field keeps what it has and gets them at the end, a one-file field gets replaced.
 * Each result says where its file went (`attached`) or why it didn't (`error`).
 */
async function attachFiles(b: OwnerBackend, bp: Blueprint, items: { target?: { table: string; id: string; field: string }; file: FileValue | null }[], results: Record<string, unknown>[], fx: ToolEffects) {
  const groups = new Map<string, { table: string; id: string; field: string; ks: number[] }>();
  items.forEach((it, k) => {
    if (!it.target || !it.file) return;
    const key = `${it.target.table}/${it.target.id}/${it.target.field}`;
    const g = groups.get(key) ?? { ...it.target, ks: [] };
    g.ks.push(k);
    groups.set(key, g);
  });
  for (const g of groups.values()) {
    const table = bp.tables.find((t) => t.id === g.table)!;
    const field = table.fields.find((f) => f.id === g.field)!;
    const added = g.ks.map((k) => items[k].file!);
    try {
      let value: FileValue | FileValue[] = added[0];
      if ((field as { multiple?: boolean }).multiple) {
        const cur = (await b.getRecord(g.table, g.id)).data[g.field];
        value = [...(Array.isArray(cur) ? cur : cur ? [cur] : []), ...added] as FileValue[];
        if (value.length > 100) throw new Error(`${field.label} holds up to 100 files.`);
      }
      const r = await b.updateRecord(g.table, g.id, { [g.field]: value }, { confirmed: false });
      fx.changed = true;
      const where = `${field.label} of ${singular(table.label).toLowerCase()} “${recordLabel(table, r)}”`;
      for (const k of g.ks) results[k].attached = where;
    } catch (e) {
      for (const k of g.ks) results[k].error = `Saved, but not put in the record: ${e instanceof Error ? e.message : String(e)}. Put the file in with update_record.`;
    }
  }
}

/** Where youtube_post_video's video comes from: a link (given, or held in the record's field) or a stored file. */
async function youtubeVideoSource(b: OwnerBackend, i: { video_url?: string; table?: string; record_id?: string; field?: string }): Promise<{ url?: string; file?: FileValue }> {
  if (i.video_url?.trim()) return { url: i.video_url.trim() };
  if (!i.table || !i.record_id || !i.field) throw new Error("Give the video's link (video_url), or the record and field that hold it (table, record_id, field).");
  const r = await b.getRecord(i.table, i.record_id);
  const v = r.data[i.field];
  if (typeof v === "string" && /^https:\/\//i.test(v.trim())) return { url: v.trim() };
  const files = FileList.safeParse(v).success ? (v as FileValue[]) : FileValue.safeParse(v).success ? [v as FileValue] : [];
  const file = [...files].reverse().find((f) => isVideoFile(f));
  if (!file) throw new Error("That field has no video or video link. Give the video's link as video_url, or add the video to the record first.");
  return { file };
}
