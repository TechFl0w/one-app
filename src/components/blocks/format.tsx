import type { Blueprint, Field } from "@/schema/blueprint";
import { formulaFields, parseFormula } from "@/engine/formula";
import type { LinkLabels } from "@/engine/blockData";
import { Check } from "lucide-react";
import { FileCell } from "@/components/media/Media";
import { Secret } from "@/components/ui/Secret";
import { ExternalLink } from "@/components/ui/ExternalLink";
import { webAddress } from "@/components/ui/webAddress";

export interface FormatCtx {
  timezone: string;
  currency?: string;
  locale?: string;
  /** Money worked out from fields priced in another currency (a total of US$ prices) shows in it. */
  computedCurrency?: Record<string, string>;
}

/**
 * The currency of each money formula whose money fields all share one other than the business's
 * (Total = quantity × a US$ price is US$), so a total never shows in the wrong currency.
 */
export function computedCurrencies(bp: Blueprint): Record<string, string> {
  const out: Record<string, string> = {};
  for (const t of bp.tables) {
    for (const f of t.fields) {
      if (f.type !== "formula" || f.format !== "money") continue;
      let used: Set<string>;
      try {
        used = formulaFields(parseFormula(f.expression));
      } catch {
        continue;
      }
      const currencies = new Set(t.fields.filter((x) => used.has(x.id) && x.type === "money").map((x) => (x.type === "money" ? x.currency : undefined) ?? ""));
      const [only] = [...currencies];
      if (currencies.size === 1 && only) out[f.id] = only;
    }
  }
  return out;
}

const DEFAULT_LOCALE = "en-CA";

export function formatMoney(value: number, currency = "USD", locale = DEFAULT_LOCALE) {
  return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: Number.isInteger(value) ? 0 : 2 }).format(value);
}

export function formatDateTime(iso: string, ctx: FormatCtx, style: "full" | "time" | "date" = "full") {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const opts: Intl.DateTimeFormatOptions =
    style === "time"
      ? { hour: "numeric", minute: "2-digit" }
      : style === "date"
        ? { weekday: "short", month: "short", day: "numeric" }
        : { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
  return new Intl.DateTimeFormat(ctx.locale ?? DEFAULT_LOCALE, { ...opts, timeZone: ctx.timezone }).format(d);
}

export function formatDate(isoDate: string, ctx: FormatCtx) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  return Number.isNaN(d.getTime())
    ? isoDate
    : new Intl.DateTimeFormat(ctx.locale ?? DEFAULT_LOCALE, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(d);
}

/** Plain-text rendering of a value (for titles, sorting labels, aria). */
export function valueText(field: Field, value: unknown, labels: LinkLabels, ctx: FormatCtx): string {
  if (value === undefined || value === null || value === "") return "";
  switch (field.type) {
    case "money":
      return formatMoney(Number(value), field.currency ?? ctx.currency, ctx.locale);
    case "number":
      // A year reads as 2019, not 2,019.
      if (/\byear\b/i.test(field.label) && Number.isInteger(Number(value))) return String(value);
      return new Intl.NumberFormat(ctx.locale ?? DEFAULT_LOCALE).format(Number(value));
    case "datetime":
      return formatDateTime(String(value), ctx);
    case "date":
      return formatDate(String(value), ctx);
    case "checkbox":
      return value ? "Yes" : "No";
    case "status":
    case "choice": {
      const ids = Array.isArray(value) ? value : [value];
      return ids.map((id) => field.options.find((o) => o.id === id)?.label ?? String(id)).join(", ");
    }
    case "link": {
      const ids = Array.isArray(value) ? value : [value];
      return ids.map((id) => labels[String(id)] ?? "—").join(", ");
    }
    case "hours":
      return hoursSummary(value as Record<string, [string, string][]>);
    case "formula":
    case "rollup": {
      // Computed numbers show as money / percent / number (format), else as they are.
      if (typeof value !== "number") return String(value);
      const fmt = field.format ?? "number";
      if (fmt === "money") return formatMoney(value, ctx.computedCurrency?.[field.id] ?? ctx.currency, ctx.locale);
      if (fmt === "percent") return new Intl.NumberFormat(ctx.locale ?? DEFAULT_LOCALE, { style: "percent", maximumFractionDigits: 1 }).format(value / 100);
      return new Intl.NumberFormat(ctx.locale ?? DEFAULT_LOCALE, { maximumFractionDigits: 2 }).format(value);
    }
    case "file": {
      if (Array.isArray(value)) return value.length === 1 ? "1 file" : `${value.length} files`;
      return typeof value === "object" && value && "name" in value ? String((value as { name: unknown }).name) : "File";
    }
    default:
      return String(value);
  }
}

export function Pill({ label, color }: { label: string; color?: string }) {
  return (
    <span
      className="inline-flex max-w-full items-center gap-1.5 truncate rounded px-1.5 py-px text-xs font-medium leading-[18px]"
      // The choice's own colour, mixed towards the theme so it reads on light and dark cards.
      style={{ background: color ? `color-mix(in srgb, ${color} 12%, var(--card))` : "var(--accent-tint)", color: color ? `color-mix(in srgb, ${color} var(--badge-mix), var(--ink))` : "var(--accent)" }}
    >
      <span className="h-1.5 w-1.5 shrink-0 rounded-[2px]" style={{ background: color ?? "var(--accent)" }} />
      {label}
    </span>
  );
}

/** Rich rendering of a value inside tables, cards and lists. */
export function FieldValue({ field, value, labels, ctx }: { field: Field; value: unknown; labels: LinkLabels; ctx: FormatCtx }) {
  if (value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length)) {
    return <span className="text-faint">—</span>;
  }
  if (field.sensitive) return <Secret text={valueText(field, value, labels, ctx)} />;
  switch (field.type) {
    case "status":
    case "choice": {
      const ids = (Array.isArray(value) ? value : [value]).map(String);
      return (
        <span className="inline-flex flex-wrap gap-1">
          {ids.map((id) => {
            const o = field.options.find((x) => x.id === id);
            return <Pill key={id} label={o?.label ?? id} color={o?.color} />;
          })}
        </span>
      );
    }
    case "checkbox":
      return value ? <Check className="h-4 w-4 text-accent" aria-label="Yes" /> : <span className="text-faint">—</span>;
    case "email":
      return <a className="hover:underline" href={`mailto:${value}`}>{String(value)}</a>;
    case "phone":
      return <a className="num whitespace-nowrap hover:underline" href={`tel:${String(value).replace(/[^+\d]/g, "")}`}>{String(value)}</a>;
    case "file":
      return <FileCell value={value} />;
    case "money":
    case "number":
      return <span className="num">{valueText(field, value, labels, ctx)}</span>;
    case "formula":
    case "rollup":
      return typeof value === "number" ? <span className="num">{valueText(field, value, labels, ctx)}</span> : <>{valueText(field, value, labels, ctx)}</>;
    case "text":
    case "long_text": {
      const web = webAddress(value);
      return web ? <ExternalLink href={web.href} label={web.label} /> : <>{valueText(field, value, labels, ctx)}</>;
    }
    default:
      return <>{valueText(field, value, labels, ctx)}</>;
  }
}

const DAY_LABEL: Record<string, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

/** { mon:[["09:00","17:00"]], tue:… } → "Mon–Fri 09:00–17:00, Sat 10:00–14:00" */
export function hoursSummary(h: Record<string, [string, string][]> | null | undefined): string {
  if (!h || typeof h !== "object") return "";
  const days = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  const key = (d: string) => (h[d] ?? []).map(([a, b]) => `${a}–${b}`).join(", ");
  const groups: { from: string; to: string; ranges: string }[] = [];
  for (const d of days) {
    const ranges = key(d);
    const last = groups.at(-1);
    if (ranges && last && last.ranges === ranges && days.indexOf(last.to) === days.indexOf(d) - 1) last.to = d;
    else if (ranges) groups.push({ from: d, to: d, ranges });
  }
  return groups.map((g) => `${DAY_LABEL[g.from]}${g.to !== g.from ? `–${DAY_LABEL[g.to]}` : ""} ${g.ranges}`).join("; ") || "Closed";
}
