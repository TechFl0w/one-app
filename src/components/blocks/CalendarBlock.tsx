import type { Block, Field, Table } from "@/schema/blueprint";
import type { RecordRow } from "@/schema/records";
import { calendarField, groupField, recordLabel, type Group, type LayerData, type LinkLabels } from "@/engine/blockData";
import { addDays, localToday, zonedParts, isoDate, type LocalDate } from "@/engine/dates";
import { formatDateTime, type FormatCtx } from "./format";
import { daysBetween, layoutLanes } from "@/engine/lanes";
import { OpenRecord } from "./RecordOpener";
import { calendarPeriod, stepAnchor, type CalendarView } from "@/engine/calendarView";
import { CalendarNav } from "./CalendarNav";

const HOUR_PX = 56;

/** The block's own entries in the accent colour; a layer's (a project's jobs) in blue. */
const TONE = {
  main: "border-[color-mix(in_srgb,var(--accent)_30%,var(--card))] bg-[color-mix(in_srgb,var(--accent)_10%,var(--card))] text-[color-mix(in_srgb,var(--accent)_70%,var(--ink))]",
  layer: "border-[color-mix(in_srgb,var(--info)_35%,var(--card))] bg-[color-mix(in_srgb,var(--info)_12%,var(--card))] text-[color-mix(in_srgb,var(--info)_75%,var(--ink))]",
};
const tone = (src: { layer: boolean }) => (src.layer ? TONE.layer : TONE.main);

const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);

/**
 * Day view: one column per group (e.g. per practitioner). Week view: one column per day. Month
 * view: the month's weeks as a grid of days. The owner switches view and steps back and forth.
 * options: { view: "day" | "week" | "month" (the one it opens on), startHour, endHour,
 * durationMinutes, durationField, endField, openEnded (an empty end means still going: it runs to now) }.
 * Overlapping events sit side by side; date-only and multi-day jobs fill the all-day row.
 * `layers` (options.also) are other tables on the same days, in their own colour: a project's jobs
 * beside the projects' start dates, each with the project it belongs to.
 */
export function CalendarBlock({
  block,
  table,
  records,
  labels,
  groups,
  ctx,
  now = new Date(),
  view,
  anchor,
  cloth = false,
  requested,
  layers = [],
}: {
  layers?: LayerData[];
  /** Tailor Waves' own look: the "now" line is a coral stitch, requested bookings are tacked on. */
  cloth?: boolean;
  /** Bookings in this status wait for the owner's OK (tacked with a dashed thread until approved). */
  requested?: { field: string; option: string };
  block: Block;
  table: Table;
  records: RecordRow[];
  labels: LinkLabels;
  groups?: Group[];
  ctx: FormatCtx;
  now?: Date;
  view: CalendarView;
  anchor: LocalDate;
}) {
  const dateField = calendarField(table, block)!;
  const week = view !== "day";
  const period = calendarPeriod(view, anchor);
  const startHour = num(block.options?.startHour, 8);
  const endHour = Math.max(startHour + 1, num(block.options?.endHour, 20));
  const defaultMinutes = num(block.options?.durationMinutes, 60);
  const durationField = table.fields.find((f) => f.id === block.options?.durationField && f.type === "number");
  const gf: Field | undefined = week ? undefined : groupField(table, block);

  // An end field (a job's end date or time) makes multi-day jobs span their days.
  const endField = table.fields.find((f) => f.id === block.options?.endField && (f.type === "date" || f.type === "datetime"));
  const openEnded = block.options?.openEnded === true;
  const nowMs = (now ?? new Date()).getTime();
  const dayOf = (raw: string) => (raw.length === 10 ? raw : isoDate(zonedParts(new Date(raw), ctx.timezone)));

  // The block's own records, then each layer's: every entry knows its table and how it's named.
  type Src = { table: Table; labels: LinkLabels; date: Field; end?: Field; duration?: Field; layer: boolean; name: (r: RecordRow) => string };
  const main: Src = { table, labels, date: dateField, end: endField, duration: durationField, layer: false, name: (r) => recordLabel(table, r, labels) };
  const srcs: { src: Src; rows: RecordRow[] }[] = [{ src: main, rows: records }];
  for (const l of layers) {
    const date = l.table.fields.find((f) => f.id === l.field);
    if (!date) continue;
    // "Tiling · Bathroom reno": a job with the project it belongs to.
    const up = l.table.fields.find((f) => f.type === "link" && f.to === table.id && !f.multiple && f.id !== l.table.primaryField);
    const name = (r: RecordRow) => {
      const own = recordLabel(l.table, r, l.labels);
      const parent = up && typeof r.data[up.id] === "string" ? l.labels[r.data[up.id] as string] : undefined;
      return parent ? `${own} · ${parent}` : own;
    };
    srcs.push({ src: { table: l.table, labels: l.labels, date, end: l.table.fields.find((f) => f.id === l.endField), layer: true, name }, rows: l.records });
  }

  type Placed = { r: RecordRow; src: Src; top: number; height: number; time: string; lane: number; lanes: number };
  type AllDay = { r: RecordRow; src: Src; label: string };
  const timed: (Omit<Placed, "lane" | "lanes"> & { day: string; start: number; end: number })[] = [];
  const allDay: (AllDay & { day: string })[] = [];
  for (const { src, rows } of srcs)
  for (const r of rows) {
    const { date: dateField, end: endField, duration: durationField } = src;
    const raw = r.data[dateField.id];
    if (typeof raw !== "string") continue;
    const endRaw = endField && typeof r.data[endField.id] === "string" ? String(r.data[endField.id]) : undefined;
    const startDay = dayOf(raw);
    const endDay = endRaw ? dayOf(endRaw) : startDay;
    // Date-only and multi-day jobs sit in the all-day row of every day they cover.
    if (dateField.type === "date" || endDay > startDay) {
      const days = daysBetween(startDay, endDay);
      days.forEach((d, i) => allDay.push({ r, src, day: d, label: days.length > 1 ? `Day ${i + 1} of ${days.length}` : dateField.type === "date" ? "All day" : formatDateTime(raw, ctx, "time") }));
      continue;
    }
    const p = zonedParts(new Date(raw), ctx.timezone);
    const minutes = (p.hour - startHour) * 60 + p.minute;
    // options.openEnded: an empty end means it's still going (someone on the clock), so it runs to now.
    const endMs = endRaw ? Date.parse(endRaw) : openEnded && endField && Date.parse(raw) < nowMs ? nowMs : NaN;
    const duration = Number.isFinite(endMs) && endMs > Date.parse(raw) ? (endMs - Date.parse(raw)) / 60_000 : durationField ? num(r.data[durationField.id], defaultMinutes) : defaultMinutes;
    const top = Math.max(0, (minutes / 60) * HOUR_PX);
    timed.push({ r, src, top, height: Math.max(22, (duration / 60) * HOUR_PX - 4), time: formatDateTime(raw, ctx, "time"), day: startDay, start: minutes, end: minutes + Math.max(duration, 20) });
  }

  // Overlapping events share their column side by side; a double booking is shown, never hidden.
  const laid = (list: typeof timed): Placed[] => layoutLanes(list);
  let columns: { key: string; label: string; items: Placed[]; allDay: AllDay[] }[];
  if (week) {
    columns = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(period.start, i);
      const key = isoDate(d);
      return { key, label: formatDateTime(`${key}T12:00:00Z`, { ...ctx, timezone: "UTC" }, "date"), items: laid(timed.filter((p) => p.day === key)), allDay: allDay.filter((x) => x.day === key) };
    });
  } else {
    const todayKey0 = isoDate(anchor);
    const today = { timed: timed.filter((p) => p.day === todayKey0), allDay: allDay.filter((x) => x.day === todayKey0) };
    if (gf && groups) {
      const known = new Set(groups.map((g) => g.id));
      const inGroup = (r: RecordRow, id: string | null) => (Array.isArray(r.data[gf.id]) ? (r.data[gf.id] as unknown[]).includes(id) : r.data[gf.id] === id);
      columns = groups.map((g) => ({ key: g.id ?? "_", label: g.label, items: laid(today.timed.filter((p) => inGroup(p.r, g.id))), allDay: today.allDay.filter((x) => inGroup(x.r, g.id)) }));
      const none = (r: RecordRow) => { const v = r.data[gf.id]; return Array.isArray(v) ? !v.some((x) => known.has(x as string)) : !known.has(v as string); };
      const rest = today.timed.filter((p) => none(p.r));
      const restAll = today.allDay.filter((x) => none(x.r));
      if (rest.length || restAll.length) columns.push({ key: "_none", label: "Unassigned", items: laid(rest), allDay: restAll });
    } else {
      columns = [{ key: "all", label: formatDateTime(`${todayKey0}T12:00:00Z`, { ...ctx, timezone: "UTC" }, "date"), items: laid(today.timed), allDay: today.allDay }];
    }
  }
  const hasAllDay = columns.some((c) => c.allDay.length);
  const allDayRows = Math.max(0, ...columns.map((c) => c.allDay.length));

  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);
  const height = hours.length * HOUR_PX;
  const nowParts = zonedParts(now, ctx.timezone);
  const nowTop = ((nowParts.hour - startHour) * 60 + nowParts.minute) / 60 * HOUR_PX;
  const todayKey = isoDate(nowParts);

  const todayLocal = localToday(now, ctx.timezone);
  const label = periodLabel(view, anchor, ctx.locale);
  const nav = (
    <CalendarNav
      blockId={block.id}
      view={view}
      label={label}
      prev={isoDate(stepAnchor(view, anchor, -1))}
      next={isoDate(stepAnchor(view, anchor, 1))}
      today={isoDate(todayLocal)}
      atToday={isoDate(calendarPeriod(view, todayLocal).start) === isoDate(period.start)}
    />
  );

  if (view === "month") {
    const byDay = new Map<string, AllDay[]>();
    for (const x of allDay) byDay.set(x.day, [...(byDay.get(x.day) ?? []), { r: x.r, src: x.src, label: x.label }]);
    for (const p of [...timed].sort((a, b) => a.start - b.start)) byDay.set(p.day, [...(byDay.get(p.day) ?? []), { r: p.r, src: p.src, label: p.time }]);
    const cells = Array.from({ length: period.days }, (_, i) => addDays(period.start, i));
    const weekdays = cells.slice(0, 7).map((d) => new Intl.DateTimeFormat(ctx.locale ?? "en-CA", { weekday: "short", timeZone: "UTC" }).format(Date.UTC(d.year, d.month - 1, d.day)));
    return (
      <div className="h-full overflow-auto px-4 pb-4">
        {nav}
        <div className="grid min-w-[560px] grid-cols-7 border-l border-t border-line-soft">
          {weekdays.map((w) => (
            <div key={w} className="border-b border-r border-line-soft px-2 py-1 text-[11px] font-medium text-muted">{w}</div>
          ))}
          {cells.map((d) => {
            const key = isoDate(d);
            const items = byDay.get(key) ?? [];
            const other = d.month !== anchor.month;
            return (
              <div key={key} className={`min-h-24 border-b border-r border-line-soft p-1 ${other ? "bg-ground/60" : ""}`}>
                <div className={`num mb-0.5 px-1 text-[11px] ${key === isoDate(todayLocal) ? "inline-block rounded-md bg-accent px-1.5 text-on-accent" : other ? "text-faint" : "text-muted"}`}>{d.day}</div>
                <div className="space-y-0.5">
                  {items.slice(0, 3).map(({ r, src, label: l }) => (
                    <OpenRecord key={r.id} table={src.table.id} recordId={r.id} className={`block truncate rounded-[4px] border px-1.5 py-px text-[11px] font-medium hover:brightness-95 ${tone(src)}`} title={`${l} · ${src.name(r)}`}>
                      {src.name(r)}
                    </OpenRecord>
                  ))}
                  {items.length > 3 && <p className="px-1 text-[11px] text-muted">+<span className="num">{items.length - 3}</span> more</p>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto px-4 pb-4">
      {nav}
      <div className="flex min-w-max">
        <div className="sticky left-0 z-10 w-14 shrink-0 bg-card pt-8" style={hasAllDay ? { paddingTop: 32 + allDayRows * 26 + 8 } : undefined}>
          {hours.map((h) => (
            <div key={h} className="num relative text-[10.5px] text-faint" style={{ height: HOUR_PX }}>
              <span className="absolute -top-2 right-2 whitespace-nowrap">{new Intl.DateTimeFormat(ctx.locale ?? "en-CA", { hour: "numeric", timeZone: "UTC" }).format(Date.UTC(2000, 0, 1, h))}</span>
            </div>
          ))}
        </div>
        {columns.map((c) => (
          <div key={c.key} className="min-w-36 flex-1 border-l border-line-soft">
            <div className="sticky top-0 z-10 bg-card">
              <div className="h-8 truncate px-2 text-[13px] font-medium leading-8">{c.label}</div>
              {hasAllDay && (
                <div className="space-y-0.5 px-1 pb-2" style={{ minHeight: allDayRows * 26 + 8 }}>
                  {c.allDay.map(({ r, src, label }) => (
                    <OpenRecord key={r.id} table={src.table.id} recordId={r.id} className={`block truncate rounded-md border px-2 py-0.5 text-xs font-medium hover:brightness-95 ${tone(src)}`} title={`${label} · ${src.name(r)}`}>
                      {src.name(r)} <span className="font-normal opacity-80">· {label}</span>
                    </OpenRecord>
                  ))}
                </div>
              )}
            </div>
            <div className="relative" style={{ height }}>
              {hours.map((h) => (
                <div key={h} className="border-t border-line-soft" style={{ height: HOUR_PX }} />
              ))}
              {(!week || c.key === todayKey) && nowTop >= 0 && nowTop <= height && (
                cloth ? (
                  // Now: a coral running stitch with a knot at the start.
                  <div className="tw-stitch-x absolute inset-x-0 z-[5] h-[2px] -translate-y-px before:absolute before:-left-1 before:-top-[2.5px] before:h-[7px] before:w-[7px] before:rounded-full before:bg-thread" style={{ top: nowTop }} aria-hidden />
                ) : (
                  <div className="absolute inset-x-0 z-[5] border-t-[1.5px] border-bad before:absolute before:-left-1 before:-top-[4.5px] before:h-[7px] before:w-[7px] before:rounded-full before:bg-bad" style={{ top: nowTop }} aria-hidden />
                )
              )}
              {c.items.map(({ r, src, top, height: h, time, lane, lanes }) => {
                const waiting = !src.layer && !!requested && r.data[requested.field] === requested.option;
                return (
                  <OpenRecord
                    key={r.id}
                    table={src.table.id}
                    recordId={r.id}
                    className={`absolute overflow-hidden rounded-md px-2 py-1 text-xs leading-snug ring-1 ring-card hover:z-[6] hover:brightness-95 ${
                      waiting
                        ? // Requested: tacked on with a dashed thread until the owner approves it.
                          `border-[1.5px] border-dashed text-ink ${cloth ? "border-thread bg-[color-mix(in_srgb,var(--sand)_25%,var(--card))]" : "border-warn bg-amber-50"}`
                        : `border ${tone(src)}`
                    }`}
                    style={{ top, height: h, left: `calc(${(lane / lanes) * 100}% + 4px)`, width: `calc(${100 / lanes}% - 8px)` }}
                    title={`${time} · ${src.name(r)}${waiting ? " · requested" : ""}`}
                  >
                    <p className="truncate font-semibold">{src.name(r)}</p>
                    <p className={`num truncate text-[10.5px] ${waiting ? "text-muted" : "opacity-75"}`}>{time}{waiting && " · requested"}</p>
                  </OpenRecord>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** "Tue, Dec 2", "Dec 1 – 7, 2026", "December 2026". */
function periodLabel(view: CalendarView, anchor: LocalDate, locale = "en-CA"): string {
  const at = (d: LocalDate) => Date.UTC(d.year, d.month - 1, d.day, 12);
  if (view === "month") return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(at(anchor));
  if (view === "day") return new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(at(anchor));
  const { start } = calendarPeriod("week", anchor);
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).formatRange(at(start), at(addDays(start, 6)));
}
