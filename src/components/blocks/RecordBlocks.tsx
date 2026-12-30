import type { Block, Blueprint, Field, Table } from "@/schema/blueprint";
import type { RecordRow } from "@/schema/records";
import { groupField, recordLabel, type Group, type LinkLabels } from "@/engine/blockData";
import { FieldValue, formatMoney, Pill, valueText, type FormatCtx } from "./format";
import { EditRecordButton, OpenRecord, RecordFile, RecordRowLink } from "./RecordOpener";
import { HeroPhoto, StageStepper } from "./RecordHero";
import { QuickSet } from "./QuickSet";
import { singular } from "@/lib/words";
import { recordPath } from "@/engine/recordPage";
import { isoDate, localToday } from "@/engine/dates";
import { DragBoard } from "./DragBoard";
import { NextStepButton } from "./NextStep";
import { COLUMN_COLORS, TONE, toneOf } from "./tone";
import { CoverImage } from "@/components/media/Media";
import { PageIcon } from "@/components/shell/Icon";
import Link from "next/link";

type RecordsProps = {
  block: Block;
  table: Table;
  records: RecordRow[];
  total: number;
  labels: LinkLabels;
  ctx: FormatCtx;
};

const strings = (v: unknown) => (Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : undefined);

/** Columns for a table block: options.columns, else every field except long text. */
function columnsFor(block: Block, table: Table): Field[] {
  const wanted = strings(block.options?.columns);
  if (wanted) return wanted.map((id) => table.fields.find((f) => f.id === id)).filter((f): f is Field => !!f);
  return table.fields.filter((f) => f.type !== "long_text").slice(0, 8);
}

/** Figures line up on the right in tables (money, counts, computed numbers). */
const alignsRight = (f: Field) => f.type === "money" || f.type === "number" || ((f.type === "formula" || f.type === "rollup") && !!f.format);

export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 p-4">
      <div className="flex min-h-14 flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line px-4 py-4 text-center text-sm text-muted">
        {/* Under Tailor Waves' own look: a pinked swatch of sand cloth, and the words in the serif. */}
        <span aria-hidden className="tw-swatch" />
        <span className="tw-empty-words">{children}</span>
      </div>
    </div>
  );
}

function More({ shown, total }: { shown: number; total: number }) {
  if (total <= shown) return null;
  return <p className="border-t border-line px-4 py-2 text-xs text-muted">Showing <span className="num">{shown}</span> of <span className="num">{total}</span></p>;
}

/**
 * options.quickSet = { field, buttons: [{ value, label, also? }] }: one-tap buttons in that
 * field's column. On a choice: value is an option id ("Approve"). On a date: value "@today"
 * ("Paid today"), shown while the date is empty; `also` sets more fields at the same time
 * (e.g. the payment method).
 */
function quickSetOf(block: Block, table: Table, ctx: FormatCtx) {
  const q = block.options?.quickSet as { field?: unknown; buttons?: unknown } | undefined;
  const field = table.fields.find((f) => f.id === q?.field);
  if (!field || ("derive" in field && field.derive) || !Array.isArray(q?.buttons)) return undefined;
  const raw = q.buttons as { value?: unknown; label?: unknown; also?: unknown }[];
  const also = (b: { also?: unknown }) => (b.also && typeof b.also === "object" ? Object.fromEntries(Object.entries(b.also as object).filter(([k]) => table.fields.some((f) => f.id === k))) : undefined);
  if (field.type === "date" || field.type === "datetime") {
    const today = isoDate(localToday(new Date(), ctx.timezone));
    const buttons = raw
      .filter((b) => b.value === "@today" || b.value === "@now")
      .map((b) => ({ value: field.type === "date" ? today : new Date().toISOString(), label: typeof b.label === "string" ? b.label : "Today", also: also(b) }))
      .slice(0, 3);
    return buttons.length ? { field, buttons, whenEmpty: true } : undefined;
  }
  if (field.type !== "status" && field.type !== "choice") return undefined;
  const buttons = raw
    .map((b) => {
      const o = field.options.find((x) => x.id === b.value);
      return o && { value: o.id, label: typeof b.label === "string" ? b.label : o.label, color: o.color, also: also(b) };
    })
    .filter((b): b is { value: string; label: string; color: string | undefined; also: Record<string, unknown> | undefined } => !!b)
    .slice(0, 3);
  return buttons.length ? { field, buttons, whenEmpty: false } : undefined;
}

/** "No repairs yet." for a list of one kind of record (options.emptyText), else the table's own words. */
const emptyText = (block: RecordsProps["block"], table: RecordsProps["table"]) =>
  typeof block.options?.emptyText === "string" && block.options.emptyText.trim() ? block.options.emptyText.slice(0, 120) : `No ${table.label.toLowerCase()} yet.`;

export function TableBlock({ block, table, records, total, labels, ctx }: RecordsProps) {
  const cols = columnsFor(block, table);
  const quick = quickSetOf(block, table, ctx);
  if (!records.length) return <Empty>{emptyText(block, table)}</Empty>;
  return (
    <div className="h-full overflow-auto">
      <table className="w-full min-w-max border-separate border-spacing-0 text-sm [&_tbody_tr:last-child_td]:border-b-0">
        <thead className="sticky top-0 z-10 bg-card">
          <tr>
            {cols.map((f) => (
              <th key={f.id} scope="col" className={`h-8 whitespace-nowrap border-b border-line px-4 text-[11px] font-medium tracking-wide text-faint ${alignsRight(f) ? "text-right" : "text-left"}`}>
                {f.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {records.map((r) => (
            <RecordRowLink key={r.id} table={table.id} recordId={r.id}>
              {cols.map((f, i) => (
                <td key={f.id} className={`h-10 whitespace-nowrap border-b border-line-soft px-4 ${i === 0 ? "font-medium" : ""} ${alignsRight(f) ? "text-right" : ""}`}>
                  {quick && quick.field.id === f.id && (quick.whenEmpty ? r.data[f.id] == null || r.data[f.id] === "" : !quick.buttons.some((b) => b.value === r.data[f.id])) ? (
                    <QuickSet table={table.id} recordId={r.id} field={f.id} buttons={quick.buttons} current={<FieldValue field={f} value={r.data[f.id]} labels={labels} ctx={ctx} />} />
                  ) : (
                    <FieldValue field={f} value={r.data[f.id]} labels={labels} ctx={ctx} />
                  )}
                </td>
              ))}
            </RecordRowLink>
          ))}
        </tbody>
      </table>
      <More shown={records.length} total={total} />
    </div>
  );
}

/** Secondary fields shown under a record's title in lists and cards. */
function detailFields(table: Table, exclude: (string | undefined)[], max: number): Field[] {
  const primary = table.fields.find((f) => f.id === table.primaryField) ?? table.fields.find((f) => f.type === "text");
  const skip = new Set([primary?.id, ...exclude]);
  const rank = (f: Field) => (f.type === "datetime" || f.type === "date" ? 0 : f.type === "status" ? 1 : f.type === "long_text" ? 9 : 2);
  return table.fields.filter((f) => !skip.has(f.id) && f.type !== "formula" && f.type !== "rollup").sort((a, b) => rank(a) - rank(b)).slice(0, max);
}

/** Numbers and amounts say what they are ("In stock 3", "Balance $305"); names, badges and dates speak for themselves. */
function Labelled({ field }: { field: Field }) {
  const numeric = field.type === "number" || field.type === "money" || field.type === "formula" || (field.type === "rollup" && field.agg !== "latest");
  return numeric ? <span className="mr-1 text-faint">{field.label}</span> : null;
}

/** Fields a list item or card shows under its title: options.fields, else a sensible few. */
function shownFields(block: Block, table: Table, exclude: (string | undefined)[], max: number): Field[] {
  const wanted = strings(block.options?.fields);
  if (wanted) return wanted.map((id) => table.fields.find((f) => f.id === id)).filter((f): f is Field => !!f && !exclude.includes(f.id));
  return detailFields(table, exclude, max);
}

/** The photo a card or row leads with: options.cover (a file field), else the table's first file field. */
export function coverField(block: Block, table: Table): Field | undefined {
  if (block.options?.cover === false) return undefined;
  const explicit = table.fields.find((f) => f.id === block.options?.cover && f.type === "file");
  return explicit ?? table.fields.find((f) => f.type === "file");
}

/** Status-like values (badges) go on a row of chips; the rest form a "·" line under the title. */
const isChip = (f: Field) => f.type === "status" || f.type === "choice" || (f.type === "rollup" && f.agg === "latest");

function Facts({ fields, record, labels, ctx }: { fields: Field[]; record: RecordRow; labels: LinkLabels; ctx: FormatCtx }) {
  const has = (f: Field) => record.data[f.id] != null && record.data[f.id] !== "";
  const line = fields.filter((f) => !isChip(f) && has(f));
  const chips = fields.filter((f) => isChip(f) && has(f));
  return (
    <>
      {line.length > 0 && (
        <p className="mt-0.5 truncate text-[13px] text-muted">
          {line.map((f, i) => (
            <span key={f.id}>
              {i > 0 && <span className="mx-1.5 text-faint">·</span>}
              <Labelled field={f} />
              <FieldValue field={f} value={record.data[f.id]} labels={labels} ctx={ctx} />
            </span>
          ))}
        </p>
      )}
      {chips.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {chips.map((f) => (
            <FieldValue key={f.id} field={f} value={record.data[f.id]} labels={labels} ctx={ctx} />
          ))}
        </div>
      )}
    </>
  );
}

/** Rows with the record's photo (when the table has one), its title, a line of facts and its badges. */
export function ListBlock({ block, table, records, total, labels, ctx }: RecordsProps) {
  if (!records.length) return <Empty>Nothing here right now.</Empty>;
  const cover = coverField(block, table);
  const details = shownFields(block, table, [cover?.id], 3);
  const tone = block.options?.tone ? TONE[toneOf(block.options.tone)] : undefined;
  return (
    <div className="h-full overflow-auto">
      <ul className="divide-y divide-line-soft">
        {records.map((r) => (
          <OpenRecord
            as="li"
            key={r.id}
            table={table.id}
            recordId={r.id}
            className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-ink/[0.025]"
            style={tone ? { background: tone.tint } : undefined}
          >
            {cover && <CoverImage value={r.data[cover.id]} label={recordLabel(table, r, labels)} className="h-12 w-16 shrink-0 rounded-md sm:h-14 sm:w-20" />}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{recordLabel(table, r, labels)}</p>
              <Facts fields={details} record={r} labels={labels} ctx={ctx} />
            </div>
          </OpenRecord>
        ))}
      </ul>
      <More shown={records.length} total={total} />
    </div>
  );
}

/**
 * Cards in a grid, each led by its photo: products, cars, rooms, styles. options.colorBy (a
 * status, or a rollup of one) fills each card with its colour — a bay map, rooms by occupancy;
 * cards where it's empty show as free spaces.
 */
export function GalleryBlock({ block, table, records, total, labels, ctx }: RecordsProps) {
  if (!records.length) return <Empty>{emptyText(block, table)}</Empty>;
  const colorBy = table.fields.find((f) => f.id === block.options?.colorBy && (f.type === "status" || f.type === "choice"));
  const cover = coverField(block, table);
  const details = shownFields(block, table, [cover?.id, colorBy?.id], 3);
  return (
    <div className="h-full overflow-auto p-4">
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
        {records.map((r) => {
          const title = recordLabel(table, r, labels);
          if (colorBy) {
            const v = r.data[colorBy.id];
            const o = colorBy.type === "status" || colorBy.type === "choice" ? colorBy.options.find((x) => x.id === v) : undefined;
            if (!o)
              return (
                <OpenRecord as="li" key={r.id} table={table.id} recordId={r.id} className="flex min-h-56 flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-line bg-card p-4 text-center transition-colors hover:border-[color-mix(in_srgb,var(--ink)_22%,var(--line))]">
                  <span className="text-xs font-medium text-muted">{title}</span>
                  <span className="text-lg font-semibold text-faint">{typeof block.options?.emptyLabel === "string" ? block.options.emptyLabel : "Free"}</span>
                </OpenRecord>
              );
            const color = o.color ?? "var(--muted)";
            return (
              <OpenRecord
                as="li"
                key={r.id}
                table={table.id}
                recordId={r.id}
                className="flex min-h-56 flex-col overflow-hidden rounded-lg border transition-colors"
                // The status's own colour as a tint, so the map reads at a glance in light and dark.
                style={{ background: `color-mix(in srgb, ${color} 12%, var(--card))`, borderColor: `color-mix(in srgb, ${color} 38%, var(--card))` }}
              >
                <div className="flex items-center justify-between gap-2 px-4 pt-3.5">
                  <span className="truncate text-xs font-medium text-muted">{title}</span>
                  <Pill label={o.label} color={o.color} />
                </div>
                {cover && <CoverImage value={r.data[cover.id]} label={title} className="mx-4 mt-3 h-28 rounded-md" />}
                <div className="space-y-1 px-4 pb-4 pt-3 text-sm">
                  {details.map((f) =>
                    r.data[f.id] == null || r.data[f.id] === "" ? null : (
                      <p key={f.id} className={`truncate ${f === details[0] ? "text-[15px] font-semibold" : "text-muted"}`}>
                        <FieldValue field={f} value={r.data[f.id]} labels={labels} ctx={ctx} />
                      </p>
                    ),
                  )}
                </div>
              </OpenRecord>
            );
          }
          return (
            <OpenRecord as="li" key={r.id} table={table.id} recordId={r.id} className="card overflow-hidden transition-colors hover:border-[color-mix(in_srgb,var(--ink)_22%,var(--line))]">
              {cover && <CoverImage value={r.data[cover.id]} label={title} className="aspect-[4/3] w-full" />}
              <div className="p-3.5">
                <p className="truncate text-sm font-medium">{title}</p>
                <Facts fields={details} record={r} labels={labels} ctx={ctx} />
              </div>
            </OpenRecord>
          );
        })}
      </ul>
      <More shown={records.length} total={total} />
    </div>
  );
}

/**
 * Board columns with a filled, coloured header; cards lead with the record's photo and end with a
 * one-tap "→ next stage" button. Cards can always be dragged between columns too.
 */
export function BoardBlock({ block, table, records, labels, ctx, groups = [] }: RecordsProps & { groups?: Group[] }) {
  const gf = groupField(table, block)!;
  const shownCover = coverField(block, table);
  const details = shownFields(block, table, [gf.id, shownCover?.id], 3);
  const derived = "derive" in gf && !!gf.derive;
  const colored = groups.map((g, i) => ({ ...g, color: g.color ?? COLUMN_COLORS[i % COLUMN_COLORS.length] }));
  const valid = (v: unknown) => typeof v === "string" && colored.some((g) => g.id === v);
  const hasNone = records.some((r) => !valid(r.data[gf.id]));
  const columns: Group[] = [...colored, ...(hasNone ? [{ id: null, label: `No ${gf.label.toLowerCase()}`, color: "var(--faint)" }] : [])];
  // A pipeline (options.nextButton: stages run left to right) gets a "→ next stage" button on each card.
  const steps = gf.type === "status" && !derived && block.options?.nextButton === true ? colored.map((g) => g.id!) : undefined;
  const cards = records.map((r) => {
    const v = r.data[gf.id];
    const title = recordLabel(table, r, labels);
    return {
      id: r.id,
      group: valid(v) ? (v as string) : null,
      node: (
        <OpenRecord as="article" table={table.id} recordId={r.id} className="overflow-hidden rounded-md border border-line bg-card transition-colors hover:border-[color-mix(in_srgb,var(--ink)_22%,var(--line))]">
          {shownCover && <CoverImage value={r.data[shownCover.id]} label={title} className="h-24 w-full" />}
          <div className="p-3">
            <p className="text-sm font-medium leading-snug">{title}</p>
            <Facts fields={details} record={r} labels={labels} ctx={ctx} />
            {steps && <NextStepButton recordId={r.id} />}
          </div>
        </OpenRecord>
      ),
    };
  });
  // Drag cards between columns to change their stage; a column field that follows rules can't be set by hand.
  const locked = derived ? `${gf.label} follows the dates, so cards move by themselves.` : undefined;
  return <DragBoard table={table.id} field={gf.id} columns={columns} cards={cards} locked={locked} steps={steps} />;
}

/**
 * A KPI tile: icon, label, big number, a line underneath. `tone` colours it; `alert` makes it
 * stand out only while the number isn't zero (late jobs, low stock). `page` makes it a link.
 */
export function NumberBlock({
  value,
  field,
  agg,
  ctx,
  title,
  options = {},
  href,
}: {
  value: number | null;
  field?: Field;
  agg: string;
  ctx: FormatCtx;
  title?: string;
  options?: Record<string, unknown>;
  href?: string;
}) {
  let text: string;
  if (value === null) text = agg === "count" ? "0" : "—";
  else if (agg !== "count" && field?.type === "money") text = formatMoney(value, field.currency ?? ctx.currency, ctx.locale);
  else if (agg !== "count" && field) text = valueText(field, Math.round(value * 100) / 100, {}, ctx);
  else text = new Intl.NumberFormat(ctx.locale ?? "en-CA").format(value);
  const tone = TONE[toneOf(options.tone)];
  const icon = typeof options.icon === "string" ? options.icon : agg !== "count" && field?.type === "money" ? "money" : undefined;
  const raised = options.alert === true && !!value;
  const sub = typeof options.sub === "string" ? options.sub : typeof options.subtitle === "string" ? options.subtitle : "";
  const body = (
    <>
      <div className="flex items-center gap-2.5">
        {icon && (
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md" style={{ background: raised ? "var(--card)" : tone.tint, color: tone.color }}>
            <PageIcon name={icon} className="h-3.5 w-3.5" />
          </span>
        )}
        {title && <span className="truncate text-[13px] font-medium text-muted">{title}</span>}
      </div>
      {/* Figures in ink; a non-accent tone (or a raised alert) colours them. */}
      <p className="num mt-3 text-[26px] font-medium leading-none tracking-[-0.03em]" style={{ color: raised || (options.tone && options.tone !== "accent" && options.alert !== true) ? tone.color : undefined }}>
        {text}
      </p>
      {sub && <p className="mt-2 truncate text-xs text-muted">{sub}</p>}
    </>
  );
  const cls = "card flex h-full min-h-0 flex-col overflow-hidden px-4 pb-4 pt-3.5";
  const style = raised ? { background: tone.tint, borderColor: `color-mix(in srgb, ${tone.color} 35%, var(--card))` } : {};
  return href ? (
    <Link href={href} className={`${cls} transition-colors hover:border-[color-mix(in_srgb,var(--ink)_22%,var(--line))]`} style={style}>
      {body}
    </Link>
  ) : (
    <section className={cls} style={style}>
      {body}
    </section>
  );
}

export function NotesBlock({ block }: { block: Block }) {
  const text = typeof block.options?.text === "string" ? block.options.text : "";
  return (
    <div className="h-full overflow-auto whitespace-pre-wrap px-4 py-3 text-sm leading-relaxed text-muted">
      {text || "Empty note."}
    </div>
  );
}

/** The status a record moves through in order (a job's stage): options.stepper, else the first status people set with 4+ steps. */
/** Whether a file field holds at least one file (server side; the sandbox helpers are client-only). */
const hasFile = (v: unknown): boolean => (Array.isArray(v) ? v : v ? [v] : []).some((f) => !!f && typeof f === "object" && typeof (f as { path?: unknown }).path === "string");

function pipelineField(table: Table, wanted: unknown): (Field & { type: "status" }) | undefined {
  const ok = (f: Field): f is Field & { type: "status" } => f.type === "status" && !("derive" in f && f.derive) && f.options.length >= 3;
  const explicit = table.fields.find((f) => f.id === wanted);
  if (explicit) return ok(explicit) ? explicit : undefined;
  return table.fields.find((f): f is Field & { type: "status" } => ok(f) && f.options.length >= 4);
}

/**
 * A record page's details. options.part picks a piece: "hero" (photo, title, where it belongs,
 * badges, stage stepper), "facts" (the other fields), "photos" (its photo and video fields, add
 * straight in), "fields" (just options.fields under options.title, photos first: a job's check-in
 * photos and condition note). options.skip leaves fields out (the ones a "fields" card shows).
 * Without part, all three in one card.
 */
export function DetailsBlock({ table, record, labels, ctx, basePath, options = {} }: { table: Table; record: RecordRow; labels: LinkLabels; ctx: FormatCtx; blueprint?: Blueprint; basePath?: string; options?: Record<string, unknown> }) {
  const part = options.part === "hero" || options.part === "facts" || options.part === "photos" || options.part === "fields" ? options.part : undefined;
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const only = part === "fields" ? ids(options.fields) : [];
  const skip = new Set(ids(options.skip));
  const title = table.fields.find((f) => f.id === table.primaryField) ?? table.fields.find((f) => f.type === "text");
  const titleText = title ? (title.type === "link" ? labels[String(record.data[title.id])] ?? "—" : valueText(title, record.data[title.id], labels, ctx) || "Untitled") : "Untitled";
  const files = table.fields.filter((f) => f.type === "file" && !skip.has(f.id) && (part !== "fields" || only.includes(f.id)));
  const cover = files.find((f) => record.data[f.id] != null && (!Array.isArray(record.data[f.id]) || (record.data[f.id] as unknown[]).length > 0)) ?? files[0];
  const pipeline = pipelineField(table, options.stepper);
  const chips = table.fields.filter((f) => isChip(f) && f.id !== title?.id && f.id !== pipeline?.id && record.data[f.id] != null && record.data[f.id] !== "");
  const links = table.fields.filter((f) => f.type === "link" && f.id !== title?.id && record.data[f.id]).slice(0, 3);
  // Next to a hero, facts skip what the hero already shows and what's still empty.
  const facts =
    part === "fields"
      ? only.map((id) => table.fields.find((f) => f.id === id)).filter((f): f is Field => !!f && f.type !== "file")
      : table.fields.filter(
          (f) => f.id !== title?.id && f.type !== "file" && !skip.has(f.id) && !isChip(f) && f.id !== pipeline?.id && (part !== "facts" || (!links.includes(f) && record.data[f.id] != null && record.data[f.id] !== "")),
        );
  const value = (f: Field) => {
    const v = record.data[f.id];
    if (f.type === "link" && basePath && v) {
      const ids = (Array.isArray(v) ? v : [v]).map(String);
      return (
        <span className="inline-flex flex-wrap gap-x-2">
          {ids.map((id) => (
            <a key={id} href={recordPath(basePath, f.to, id)} className="font-medium text-accent hover:underline">
              {labels[id] ?? "—"}
            </a>
          ))}
        </span>
      );
    }
    return <FieldValue field={f} value={v} labels={labels} ctx={ctx} />;
  };

  // The big photo only when there is one: an empty grey box beside the name squeezed long names
  // into a narrow column (the photo field below takes new photos). The photo sits beside the name
  // only when the card is wide enough; in a narrow card it goes on top.
  const hasCover = !!cover && hasFile(record.data[cover.id]);
  const hero = (
    <div className="@container">
      <div className="flex flex-col gap-4 p-4 sm:p-5 @xl:flex-row @xl:items-start">
      {hasCover && cover && <HeroPhoto value={record.data[cover.id]} label={titleText} />}
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
              <span className="font-medium">{singular(table.label)}</span>
              {links.map((f) => (
                <span key={f.id} className="inline-flex items-center gap-2">
                  <span className="text-faint">·</span>
                  {value(f)}
                </span>
              ))}
            </p>
            <h1 className="mt-0.5 text-[22px] font-semibold leading-tight tracking-[-0.02em] text-pretty [overflow-wrap:anywhere]">{titleText}</h1>
          </div>
          <EditRecordButton table={table.id} recordId={record.id} label={`Edit ${singular(table.label).toLowerCase()}`} />
        </div>
        {chips.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {chips.map((f) => (
              <span key={f.id} title={f.label}>
                <FieldValue field={f} value={record.data[f.id]} labels={labels} ctx={ctx} />
              </span>
            ))}
          </div>
        )}
        {pipeline && (
          <StageStepper
            table={table.id}
            recordId={record.id}
            field={pipeline.id}
            label={pipeline.label}
            value={typeof record.data[pipeline.id] === "string" ? (record.data[pipeline.id] as string) : null}
            steps={pipeline.options.map((o, i) => ({ id: o.id, label: o.label, color: o.color ?? COLUMN_COLORS[i % COLUMN_COLORS.length] }))}
          />
        )}
      </div>
      </div>
    </div>
  );
  const factList = (
    <dl className={`grid grid-cols-1 gap-x-6 sm:grid-cols-2 ${part === "facts" ? "" : "gap-y-3"}`}>
      {facts.map((f) => (
        <div key={f.id} className={`min-w-0 ${f.type === "long_text" || part === "facts" ? "sm:col-span-2" : ""} ${part === "facts" && f.type !== "long_text" ? "flex min-h-9 items-baseline justify-between gap-4 border-b border-line-soft py-2 last:border-b-0" : ""}`}>
          <dt className={part === "facts" ? "shrink-0 text-[13px] text-muted" : "text-xs text-muted"}>{f.label}</dt>
          <dd className={`mt-0.5 text-sm ${f.type === "long_text" ? "whitespace-pre-wrap" : "truncate"} ${part === "facts" && f.type !== "long_text" ? "text-right font-medium" : ""}`}>{value(f)}</dd>
        </div>
      ))}
    </dl>
  );
  const photos = files.map((f) => <RecordFile key={f.id} table={table.id} recordId={record.id} field={f.id} file={record.data[f.id]} label={f.label} multiple={"multiple" in f && !!f.multiple} />);

  if (part === "hero") return <section className="card h-full overflow-hidden">{hero}</section>;
  if (part === "facts")
    return (
      <section className="card flex h-full flex-col overflow-hidden">
        <div className="flex min-h-[46px] shrink-0 items-center justify-between gap-2 border-b border-line py-1.5 pl-4 pr-2">
          <h2 className="text-sm font-semibold">{typeof options.title === "string" ? options.title : "Details"}</h2>
          <EditRecordButton table={table.id} recordId={record.id} label="Edit" />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-1">{factList}</div>
      </section>
    );
  if (part === "fields")
    return (
      <section className="card flex h-full flex-col overflow-hidden">
        <div className="flex min-h-[46px] shrink-0 items-center justify-between gap-2 border-b border-line py-1.5 pl-4 pr-2">
          <h2 className="text-sm font-semibold">{typeof options.title === "string" ? options.title : "Details"}</h2>
          {facts.length > 0 && <EditRecordButton table={table.id} recordId={record.id} label="Edit" />}
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {photos}
          {facts.length > 0 && factList}
        </div>
      </section>
    );
  if (part === "photos")
    return (
      <section className="card flex h-full flex-col overflow-hidden">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">{photos.length ? photos : <p className="rounded-lg border border-dashed border-line px-4 py-5 text-center text-sm text-muted">{table.label} have no photo field yet.</p>}</div>
      </section>
    );
  return (
    <div className="card flex h-full flex-col overflow-hidden">
      <div className="border-b border-line">{hero}</div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:px-5">
        {files.length > 1 || (files.length === 1 && files[0] !== cover) || files.some((f) => "multiple" in f && f.multiple) ? <div className="mb-5 flex flex-col gap-4">{photos}</div> : null}
        {factList}
        {/* A single empty photo: the facts come first, the place to add one after them. */}
        {files.length === 1 && !("multiple" in files[0] && files[0].multiple) && !hasCover && <div className="mt-5">{photos}</div>}
      </div>
    </div>
  );
}
