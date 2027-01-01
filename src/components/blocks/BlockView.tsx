import type { Block, Blueprint, Table } from "@/schema/blueprint";
import type { RecordStore } from "@/engine/store";
import { loadBlockData, recordLabel } from "@/engine/blockData";
import { blockQuery, DATE_FILTERS, filterableFields, matchingLinks, type Params } from "@/engine/search";
import { buildRecordQuery } from "@/engine/records";
import { BlockSearch, type FilterField } from "./BlockSearch";
import { BlockFrame } from "./BlockFrame";
import { computedCurrencies } from "./format";
import { BoardBlock, DetailsBlock, Empty, GalleryBlock, ListBlock, NotesBlock, NumberBlock, TableBlock } from "./RecordBlocks";
import { displayTable } from "@/engine/blockData";
import { blockAddForm } from "@/engine/recordPage";
import { AddRecordButton } from "./RecordOpener";
import { CalendarBlock } from "./CalendarBlock";
import { ClockBlock } from "./ClockBlock";
import { calendarState } from "@/engine/calendarView";
import { localToday } from "@/engine/dates";
import { HeaderBlock } from "./HeaderBlock";
import { ActivityBlock } from "./ActivityBlock";
import { DocumentView, documentFontHref } from "@/components/documents/DocumentView";
import { DocumentActions } from "@/components/documents/DocumentActions";
import { FormBlock, type FormAction } from "./FormBlock";
import type { FormatCtx } from "./format";
import { SandboxFrame } from "@/components/sandbox/SandboxFrame";
import { sandboxSchema } from "@/sandbox/schema";
import type { SandboxBridge } from "@/sandbox/protocol";
import type { RecordFilter } from "@/schema/records";
import { allLabel, calendarLayers, scopeCookie, scopeField, scopeFieldTo } from "@/engine/scope";
import { singular } from "@/lib/words";
import { ScopeBar } from "./ScopeBar";

/** Title shown on a block: options.title, else the source table's label, else the block type. */
/** For a calendar of bookings: the status option that means "requested, waiting for the owner". */
function requestedStatus(blueprint: Blueprint, tableId: string): { field: string; option: string } | undefined {
  const sc = blueprint.scheduling;
  const option = sc?.statuses.requested;
  return sc && option && sc.bookings.table === tableId ? { field: sc.bookings.status, option } : undefined;
}

export function blockTitle(block: Block, blueprint: Blueprint): string {
  const t = block.options?.title;
  if (typeof t === "string" && t.trim()) return t;
  const table = block.source && blueprint.tables.find((x) => x.id === block.source!.table);
  return table?.label ?? block.type[0].toUpperCase() + block.type.slice(1);
}

export interface BlockEnv {
  blueprint: Blueprint;
  store: RecordStore;
  /** Server action for a form block, bound to its table and fields. */
  formAction: (tableId: string, fields: string[] | undefined) => FormAction;
  now?: Date;
  /** Data access for generated components (server actions) and where the app's pages live. */
  sandbox?: { bridge: SandboxBridge; basePath: string };
  /** On a record page: the record the page is about. */
  recordId?: string;
  /** The page address's query (search boxes and filters of tables and lists). */
  params?: Params;
  /** Online payments: ready, or not yet connected (then invoices offer to connect Stripe). */
  payments?: { ready: boolean; settingsHref: string };
  /** Signed link to the business's logo, for quotes and invoices. */
  documentLogo?: string;
  /** Where the owner changes how quotes and invoices look. */
  documentSettingsHref?: string;
  /** The place picked above boards and calendars, by place list (tbl_sites → a build site), from cookies. */
  scopes?: Record<string, string>;
}

/** The switcher above a block that mixes places: its choices, and the pick if it's still there. */
async function scopeChoices(bp: Blueprint, store: BlockEnv["store"], block: Block, picked: Record<string, string> | undefined, now?: Date) {
  const scope = scopeField(bp, block);
  if (!scope) return undefined;
  const { target, field } = scope;
  const sort = target.primaryField ? [{ field: target.primaryField, dir: "asc" as const }] : [];
  const { records, total } = await store.query(buildRecordQuery(bp, { table: target.id, sort, limit: 100 }, { now })).catch(() => ({ records: [], total: 0 }));
  const options = records.map((r) => ({ value: r.id, label: recordLabel(target, r) }));
  let active = picked?.[target.id];
  if (active && !options.some((o) => o.value === active)) {
    // Past the first 100 (or deleted since): still the pick if it exists.
    const [hit] = await store.getMany(target.id, [active]).catch(() => []);
    if (hit) options.unshift({ value: hit.id, label: recordLabel(target, hit) });
    else active = undefined;
  }
  // One place (or none) has nothing to switch between.
  if (total < 2 && !active) return undefined;
  return { field, target, options, active, cookie: scopeCookie(target.id) };
}

/** The filters a block offers, with their choices in plain words. */
async function filterOptions(bp: Blueprint, store: BlockEnv["store"], table: Table, block: Block, now?: Date, skip?: string): Promise<FilterField[]> {
  // A board already splits by its column field; filters on the block's own fixed filters are left out,
  // and so is the build site (or unit) switched above the block.
  const fixed = new Set([...(block.source?.filters ?? []).map((f) => f.field), ...(skip ? [skip] : [])]);
  // Link filters each look up their short list; they load side by side, in field order.
  const out = await Promise.all(
    filterableFields(table).map(async (f): Promise<FilterField | null> => {
      if (fixed.has(f.id) || (block.type === "board" && block.source?.groupBy === f.id)) return null;
      if (f.type === "status" || f.type === "choice") return { id: f.id, label: f.label, options: f.options.map((o) => ({ value: o.id, label: o.label })) };
      if (f.type === "checkbox") return { id: f.id, label: f.label, options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] };
      if (f.type === "date" || f.type === "datetime") return { id: f.id, label: f.label, options: Object.entries(DATE_FILTERS).map(([value, d]) => ({ value, label: d.label })) };
      if (f.type !== "link") return null;
      const target = bp.tables.find((t) => t.id === f.to);
      if (!target) return null;
      const { records, total } = await store.query(buildRecordQuery(bp, { table: target.id, limit: 25 }, { now })).catch(() => ({ records: [], total: 0 }));
      // Only short lists (staff, bays, categories) make sense as filter buttons; search covers the rest.
      return total > 0 && total <= 25 ? { id: f.id, label: f.label, options: records.map((r) => ({ value: r.id, label: recordLabel(target, r) })) } : null;
    }),
  );
  return out.filter((x): x is FilterField => x !== null).slice(0, 8);
}

export async function BlockView({ block, env, fullPage = false }: { block: Block; env: BlockEnv; fullPage?: boolean }) {
  const { blueprint, store, now } = env;
  const ctx: FormatCtx = { timezone: blueprint.business.timezone, currency: blueprint.business.currency ?? process.env.DEFAULT_CURRENCY ?? "CAD", computedCurrency: computedCurrencies(blueprint) };
  const title = blockTitle(block, blueprint);

  if (block.type === "custom") {
    const component = blueprint.components?.find((c) => c.id === block.options?.component);
    if (!component || !env.sandbox) {
      return (
        <BlockFrame title={title}>
          <Empty>{component ? "Custom parts can’t be shown here." : "This custom part was removed."}</Empty>
        </BlockFrame>
      );
    }
    const props = { ...(block.options?.props && typeof block.options.props === "object" ? (block.options.props as Record<string, unknown>) : {}), ...(env.recordId ? { recordId: env.recordId } : {}) };
    return (
      // Sized to its content: outside Edit mode the page lets rows shrink and grow around it.
      <div className={fullPage ? "" : "h-full overflow-hidden rounded-card"}>
        <SandboxFrame
          title={component.label}
          componentId={component.id}
          theme={blueprint.theme}
          compiled={component.compiled} css={component.css}
          props={props}
          schema={sandboxSchema(blueprint)}
          bridge={env.sandbox.bridge}
          basePath={env.sandbox.basePath}
          autoHeight
        />
      </div>
    );
  }
  // Tables and lists get a search box and filters (in the page address).
  const searchable = ["table", "list", "gallery", "board"].includes(block.type) && block.source ? blueprint.tables.find((t) => t.id === block.source!.table) : undefined;
  const asked = searchable ? blockQuery(searchable, block.id, env.params) : undefined;
  const links = asked?.q ? await matchingLinks(blueprint, store, searchable!, asked.q, { now }).catch(() => []) : [];
  // The build site (or unit, project) picked above a board or calendar narrows it, and its layers.
  const scope = await scopeChoices(blueprint, store, block, env.scopes, now);
  const scoped: RecordFilter[] = scope?.active ? [{ field: scope.field.id, op: "eq", value: scope.active }] : [];
  const filters = [...(asked?.filters ?? []), ...scoped];
  const extra = asked?.q || filters.length ? { filters, ...(asked?.q ? { search: { q: asked.q, links } } : {}) } : undefined;
  const layerFilters: Record<string, RecordFilter[] | null> = {};
  if (scope?.active)
    for (const l of calendarLayers(blueprint, block)) {
      const f = scopeFieldTo(l.table, scope.target.id);
      // A layer that can't say which place it's at shows nothing while one place is picked.
      layerFilters[l.table.id] = f ? [{ field: f.id, op: "eq", value: scope.active }] : null;
    }
  // A calendar's view (day / week / month) and the stretch shown, from the page address.
  const calendar = block.type === "calendar" ? calendarState(block, env.params, localToday(now ?? new Date(), blueprint.business.timezone)) : undefined;
  const data = await loadBlockData(block, blueprint, store, { now, recordId: env.recordId, ...(extra ? { extra } : {}), ...(calendar ? { calendar } : {}), ...(Object.keys(layerFilters).length ? { layerFilters } : {}) });

  switch (data.kind) {
    case "error":
      return (
        <BlockFrame title={title}>
          <Empty>{data.message}</Empty>
        </BlockFrame>
      );
    case "unsupported":
      return (
        <BlockFrame title={title}>
          <Empty>{block.type[0].toUpperCase() + block.type.slice(1)} blocks are coming soon.</Empty>
        </BlockFrame>
      );
    case "static":
      return (
        <BlockFrame title={title}>
          <NotesBlock block={block} />
        </BlockFrame>
      );
    case "number": {
      const target = typeof block.options?.page === "string" ? blueprint.pages.find((p) => p.id === block.options!.page) : undefined;
      return <NumberBlock value={data.value} field={data.field} agg={block.source?.agg ?? "count"} ctx={ctx} title={title} options={block.options} href={target && env.sandbox ? `${env.sandbox.basePath}/p/${target.id}` : undefined} />;
    }
    case "document": {
      const view = env.documentLogo ? { ...data.view, business: { ...data.view.business, logo: env.documentLogo } } : data.view;
      const fontHref = documentFontHref(view.look.font);
      return (
        <section className="card flex h-full flex-col gap-3 overflow-hidden p-4">
          {fontHref && <link rel="stylesheet" href={fontHref} precedence="default" />}
          <DocumentActions table={block.source!.table} recordId={env.recordId!} kind={data.view.kind} label={data.view.label} sent={data.view.state !== "draft"} canInvoice={data.canInvoice} invoice={data.invoice} linkKept={data.linkKept} />
          {data.view.kind === "invoice" && env.payments && !env.payments.ready && data.view.state !== "paid" && (
            <a href={env.payments.settingsHref} className="no-print flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 hover:underline">
              <span className="font-medium">Connect Stripe to get paid online.</span> Until then {data.view.customer.name || "your client"} can’t pay this invoice from the link.
            </a>
          )}
          {/* The paper on a desk: it keeps its own margins in any width, light or dark. */}
          <div className="doc-print-host min-h-0 flex-1 overflow-y-auto rounded-md bg-rail p-2 sm:p-4">
            <DocumentView doc={view} className="mx-auto rounded-md shadow-[0_1px_3px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.04)]" />
            {env.documentSettingsHref && (
              <p className="no-print mt-3 text-center text-xs text-muted">
                Change the layout, colours and wording of your {view.label.toLowerCase()}s in{" "}
                <a href={env.documentSettingsHref} className="font-medium text-ink underline underline-offset-2">
                  Settings › Documents
                </a>
                .
              </p>
            )}
          </div>
        </section>
      );
    }
    case "activity":
      return (
        <BlockFrame title={typeof block.options?.title === "string" ? block.options.title : "Activity"}>
          <ActivityBlock rows={data.rows} blueprint={blueprint} tableId={block.source!.table} recordId={env.recordId!} ctx={ctx} />
        </BlockFrame>
      );
    case "header":
      return (
        <HeaderBlock
          block={block}
          blueprint={blueprint}
          stats={data.stats}
          ctx={ctx}
          now={now}
          // Real businesses only (the demo has no settings): the owner's booking link lives in Settings › Booking.
          bookingHref={blueprint.scheduling && env.sandbox?.basePath?.startsWith("/b/") ? `${env.sandbox.basePath}/settings/booking` : undefined}
        />
      );
    case "form": {
      const wanted = Array.isArray(block.options?.fields) ? (block.options.fields as string[]) : undefined;
      return (
        <BlockFrame title={title}>
          <FormBlock
            fields={data.fields}
            choices={data.choices}
            narrow={data.narrow}
            action={env.formAction(data.table.id, wanted)}
            submitLabel={typeof block.options?.submitLabel === "string" ? block.options.submitLabel : "Save"}
          />
        </BlockFrame>
      );
    }
    case "clock":
      return (
        <BlockFrame title={title}>
          <ClockBlock table={data.table.id} rows={data.rows} jobs={data.jobs} fields={data.fields} jobLabel={data.jobLabel} peopleLabel={data.peopleLabel} timezone={ctx.timezone} />
        </BlockFrame>
      );
    case "details":
      return <DetailsBlock table={displayTable(blueprint, data.table)} record={data.record} labels={data.labels} ctx={ctx} blueprint={blueprint} basePath={env.sandbox?.basePath} options={block.options} />;
    case "records": {
      const props = { block, table: displayTable(blueprint, data.table), records: data.records, total: data.total, labels: data.labels, ctx };
      // Adding from a list on a record page links the new record to it (a line to its job).
      const add = blockAddForm(block, data.table.fields.map((f) => f.id), env.recordId);
      return (
        <BlockFrame title={title} action={<span className="flex items-center gap-2 text-xs text-muted"><span className="num">{data.total}</span><AddRecordButton table={data.table.id} label={data.table.label.toLowerCase()} defaults={scope?.active ? { [scope.field.id]: scope.active, ...add.defaults } : add.defaults} fields={add.fields} scope={scope ? { field: scope.field.id, cookie: scope.cookie } : undefined} /></span>}>
          {scope && (
            <ScopeBar cookie={scope.cookie} path={env.sandbox?.basePath ?? "/"} noun={singular(scope.target.label)} all={allLabel(scope.target)} options={scope.options} active={scope.active} />
          )}
          {searchable && asked && (block.type === "table" || data.total > 6 || asked.q || Object.keys(asked.active).length > 0) && (
            <BlockSearch blockId={block.id} q={asked.q} active={asked.active} fields={await filterOptions(blueprint, store, searchable, block, now, scope?.field.id)} />
          )}
          {block.type === "table" && <TableBlock {...props} />}
          {block.type === "list" && <ListBlock {...props} />}
          {block.type === "gallery" && <GalleryBlock {...props} />}
          {block.type === "board" && <BoardBlock {...props} groups={data.groups} />}
          {block.type === "calendar" && (
            <CalendarBlock
              {...props}
              groups={data.groups}
              now={now}
              view={calendar!.view}
              anchor={calendar!.anchor}
              cloth
              requested={requestedStatus(blueprint, data.table.id)}
              layers={data.layers}
            />
          )}
        </BlockFrame>
      );
    }
  }
}
