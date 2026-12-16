import type { CSSProperties } from "react";
import { DEFAULT_DOCUMENT_FONT, type DocLine, type DocView } from "@/engine/documents";

const STATE: Record<DocView["state"], { label: string; color: string; tint: string }> = {
  draft: { label: "Draft", color: "#6A6862", tint: "#F0EFEB" },
  sent: { label: "Sent", color: "#2C5AA8", tint: "#ECF0F7" },
  accepted: { label: "Accepted", color: "#17694F", tint: "#E8F1EC" },
  declined: { label: "Declined", color: "#6A6862", tint: "#F0EFEB" },
  expired: { label: "Expired", color: "#8F5B09", tint: "#F6EFE3" },
  paid: { label: "Paid", color: "#17694F", tint: "#E8F1EC" },
  overdue: { label: "Overdue", color: "#B4352A", tint: "#F7EBEA" },
};

export const documentStateLabel = (s: DocView["state"]) => STATE[s];

/** Google Fonts stylesheet for a document's font (null for the app's own font). */
export function documentFontHref(font: string): string | null {
  return font === DEFAULT_DOCUMENT_FONT ? null : `https://fonts.googleapis.com/css2?family=${font.replace(/ /g, "+")}:wght@400;500;600;700&display=swap`;
}

function date(iso: string | undefined, tz: string) {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat("en-CA", { day: "numeric", month: "short", year: "numeric", timeZone: iso.length === 10 ? "UTC" : tz }).format(d);
}

/** Money on paper: always with cents, so a column of amounts lines up. */
const moneyIn = (currency: string) => {
  const f = new Intl.NumberFormat("en-CA", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (n: number) => (n < 0 ? `−${f.format(-n)}` : f.format(n));
};

/** Units that only say "one of these" ("1 job", "1 each"): the quantity alone says it better. */
const GENERIC_UNIT = /^(job|jobs|each|ea|item|items|unit|units|pc|pcs|piece|pieces|lot|ls|lump sum)$/i;
const unitOf = (l: DocLine) => (l.unit && !GENERIC_UNIT.test(l.unit.trim()) ? l.unit.trim() : undefined);
// Common time and visit units read naturally in the plural ("4 hours"); anything else stays as typed.
const PLURAL_UNIT = /^(hour|day|week|month|visit|session|night|lesson|trip|shift)$/i;
const unitText = (unit: string, qty: number) => (qty !== 1 && PLURAL_UNIT.test(unit) ? `${unit}s` : unit);
const qtyText = (l: DocLine) => {
  const qty = l.qty ?? 1;
  const unit = unitOf(l);
  return `${qty}${unit ? ` ${unitText(unit, qty)}` : ""}`;
};

/** Black or white text, whichever reads better on `hex`. */
export function inkOn(hex: string): string {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return lum > 0.4 ? "#18191A" : "#FFFFFF";
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

const LABEL = "text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#8A877F]";

// Paper colours are fixed (light): a quote or invoice looks the same printed, shared or in dark mode.
// Only the business's accent, font and layout choice change it. The layout follows the width it gets
// (container queries), so it reads on a phone, inside a record page and on Letter/A4 paper.
/**
 * A quote or invoice as the client sees it: letterhead with the business's details, who it's for and
 * the dates, the scope of work, lines (grouped when they have groups), totals, how to pay, notes and
 * the small print. `audience: "client"` leaves out the owner's own markers (Draft, Sent).
 */
/** Page sizes: width on screen at 96 dpi, height as a share of the width, and the print size. */
const PAPER = {
  letter: { width: 816, ratio: `${(11 / 8.5) * 100}%`, css: "letter" },
  a4: { width: 794, ratio: `${(297 / 210) * 100}%`, css: "A4" },
} as const;

export function DocumentView({ doc, className = "", audience = "owner" }: { doc: DocView; className?: string; audience?: "owner" | "client" }) {
  const look = doc.look;
  const paper = look.paper;
  const b = doc.business;
  const money = moneyIn(b.currency);
  const s = STATE[doc.state];
  const quote = doc.kind === "quote";
  const bold = look.template === "bold";
  const minimal = look.template === "minimal";
  const accent = look.accent;
  const onAccent = inkOn(accent);
  const tint = `color-mix(in srgb, ${accent} 8%, white)`;
  const showState = audience === "owner" || !["draft", "sent"].includes(doc.state);
  // Lines without a group go last, under "Other", so they don't read as part of the group above.
  const groups = [...new Set(doc.lines.map((l) => l.group ?? ""))].sort((a, b) => Number(!a) - Number(!b));
  const columns = look.show.columns === "always" || (look.show.columns === "auto" && doc.lines.some((l) => (l.qty !== undefined && l.qty !== 1) || !!unitOf(l)));
  const contact = [look.show.phone && b.phone, look.show.email && b.email, look.show.website && b.website].filter((x): x is string => !!x);
  const showLogo = !!b.logo && look.logo !== "name";
  const showName = look.logo !== "logo" || !b.logo;
  const owed = Math.max(doc.balance ?? doc.total, 0);
  // The last bold total is the one that matters (Total, or Balance due once something was paid).
  const headline = doc.totals.map((t) => !!t.strong).lastIndexOf(true);
  const font = look.font === DEFAULT_DOCUMENT_FONT ? "var(--font-inter), ui-sans-serif, system-ui, sans-serif" : `"${look.font}", var(--font-inter), ui-sans-serif, system-ui, sans-serif`;
  const pad = minimal ? "" : "px-3";

  return (
    <article className={`doc-paper @container grid overflow-hidden bg-white text-[#18191A] ${className}`} style={{ fontFamily: font, maxWidth: PAPER[paper].width } as CSSProperties}>
      {/* Print on the real page size; on screen the sheet keeps the page's shape (longer when the content is). */}
      <style>{`@page { size: ${PAPER[paper].css}; margin: 12mm; }`}</style>
      <div aria-hidden className="doc-sheet [grid-area:1/1]" style={{ paddingTop: PAPER[paper].ratio }} />
      <div className="flex min-w-0 flex-col [grid-area:1/1]">
      {look.template === "classic" && <div aria-hidden className="doc-ink h-1.5" style={{ background: accent }} />}

      <header
        className={`doc-ink flex flex-col gap-6 px-6 pb-6 pt-7 @xl:flex-row @xl:items-start @xl:justify-between @xl:px-10 @xl:pt-9 ${bold ? "" : "border-b border-[#ECEAE4]"}`}
        style={bold ? { background: accent, color: onAccent } : undefined}
      >
        <div className="min-w-0">
          {showLogo ? (
            <span className={`inline-flex ${bold ? "rounded-md bg-white p-1.5" : ""}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL */}
              <img src={b.logo} alt={b.name} className="max-h-16 max-w-[200px] object-contain" />
            </span>
          ) : (
            <span aria-hidden className="flex h-11 w-11 items-center justify-center rounded-lg text-[15px] font-semibold" style={bold ? { background: onAccent, color: accent } : { background: accent, color: onAccent }}>
              {initials(b.name)}
            </span>
          )}
          {showName && <p className="mt-3 text-[17px] font-semibold leading-snug tracking-[-0.01em]">{b.name}</p>}
          <div className={`mt-1.5 space-y-0.5 text-[12.5px] leading-relaxed ${bold ? "opacity-85" : "text-[#55534E]"}`}>
            {look.show.address && b.address && <p className="whitespace-pre-line">{b.address}</p>}
            {contact.length > 0 && <p className="break-words">{contact.join("  ·  ")}</p>}
            {look.show.taxNumber && b.taxNumber && <p>{b.taxNumber}</p>}
          </div>
        </div>
        <div className="@xl:text-right">
          <p className="text-[30px] font-semibold leading-none tracking-[-0.025em]" style={bold || minimal ? undefined : { color: accent }}>
            {doc.label}
          </p>
          {doc.number && <p className="mt-2 text-sm font-medium tabular-nums opacity-75">{doc.number}</p>}
          {showState && (
            <span className="mt-2 inline-flex items-center gap-1.5 rounded px-1.5 text-xs font-medium leading-[18px] before:h-1.5 before:w-1.5 before:rounded-[2px] before:bg-current" style={{ background: s.tint, color: s.color }}>
              {s.label}
            </span>
          )}
        </div>
      </header>

      <div className="flex flex-1 flex-col px-6 pb-8 @xl:px-10 @xl:pb-10">
        <section className="grid gap-6 py-6 @lg:grid-cols-2 @3xl:grid-cols-[1.3fr_1fr_1fr]">
          <div className="min-w-0">
            <p className={LABEL}>{quote ? "Prepared for" : "Bill to"}</p>
            <p className="mt-1.5 font-semibold">{doc.customer.name}</p>
            {look.show.clientContact && (
              <div className="mt-0.5 space-y-0.5 text-[13px] text-[#55534E]">
                {doc.customer.address && <p className="whitespace-pre-line">{doc.customer.address}</p>}
                {doc.customer.email && <p className="break-words">{doc.customer.email}</p>}
                {doc.customer.phone && <p className="tabular-nums">{doc.customer.phone}</p>}
              </div>
            )}
          </div>
          <dl className="grid grid-cols-[auto_1fr] content-start gap-x-6 gap-y-1.5 text-[13px]">
            <dt className="text-[#8A877F]">{quote ? "Date" : "Issued"}</dt>
            <dd className="tabular-nums">{date(doc.issued, b.timezone)}</dd>
            {doc.due && (
              <>
                <dt className="text-[#8A877F]">{quote ? "Valid until" : "Due"}</dt>
                <dd className="font-medium tabular-nums" style={doc.state === "overdue" || doc.state === "expired" ? { color: s.color } : undefined}>
                  {date(doc.due, b.timezone)}
                </dd>
              </>
            )}
            {doc.extra.map((x) => (
              <div key={x.label} className="contents">
                <dt className="text-[#8A877F]">{x.label}</dt>
                <dd className="break-words">{x.value}</dd>
              </div>
            ))}
          </dl>
          <div className={`doc-ink flex flex-col justify-center rounded-lg px-4 py-3 @lg:col-span-2 @3xl:col-span-1 ${minimal ? "border border-[#ECEAE4]" : ""}`} style={minimal ? undefined : { background: tint }}>
            <p className={LABEL}>{quote ? "Quote total" : doc.state === "paid" ? "Paid in full" : "Amount due"}</p>
            <p className="mt-1 text-[24px] font-semibold leading-tight tabular-nums tracking-[-0.02em]" style={minimal ? undefined : { color: accent }}>
              {money(quote || doc.state === "paid" ? doc.total : owed)}
            </p>
            {!quote && doc.due && doc.state !== "paid" && <p className="mt-0.5 text-xs text-[#55534E]">by {date(doc.due, b.timezone)}</p>}
          </div>
        </section>

        {(doc.title || doc.intro) && (
          <section className="border-t border-[#ECEAE4] pt-6">
            {doc.title && <h2 className="text-[18px] font-semibold tracking-[-0.015em]">{doc.title}</h2>}
            {doc.intro && (
              <>
                {quote && <p className={`${LABEL} mt-3`}>Scope of work</p>}
                <p className="mt-1.5 whitespace-pre-wrap text-[13.5px] leading-relaxed text-[#3F3E3A]">{doc.intro}</p>
              </>
            )}
          </section>
        )}

        <section className="mt-6">
          <table className="w-full border-collapse text-[13.5px]">
            <thead>
              <tr className="doc-ink text-left text-[10.5px] uppercase tracking-[0.08em]" style={bold ? { background: accent, color: onAccent } : minimal ? { color: "#8A877F" } : { background: tint, color: "#4A4945" }}>
                <th scope="col" className={`h-9 font-semibold ${minimal ? "border-b border-[#18191A] pr-3" : "rounded-l-md px-3"}`}>Description</th>
                {columns && <th scope="col" className={`hidden h-9 pr-3 text-right font-semibold @md:table-cell ${minimal ? "border-b border-[#18191A]" : ""}`}>Qty</th>}
                {columns && <th scope="col" className={`hidden h-9 pr-3 text-right font-semibold @md:table-cell ${minimal ? "border-b border-[#18191A]" : ""}`}>Rate</th>}
                <th scope="col" className={`h-9 text-right font-semibold ${minimal ? "border-b border-[#18191A]" : "rounded-r-md px-3"}`}>Amount</th>
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g}>
                {groups.length > 1 && (
                  <tr>
                    <td colSpan={columns ? 4 : 2} className={`pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[0.08em] ${pad}`} style={minimal ? undefined : { color: accent }}>
                      {g || "Other"}
                    </td>
                  </tr>
                )}
                {doc.lines
                  .filter((l) => (l.group ?? "") === g)
                  .map((l) => (
                    <tr key={l.id} className="break-inside-avoid border-b border-[#F0EFEB] align-top">
                      <td className={`py-3 pr-3 ${minimal ? "" : "pl-3"}`}>
                        <span className="whitespace-pre-wrap">{l.description}</span>
                        {/* Narrow paper: quantity and rate go under the description. */}
                        {columns && (
                          <span className="mt-0.5 block text-xs tabular-nums text-[#8A877F] @md:hidden">
                            {qtyText(l)}
                            {l.price !== undefined ? ` × ${money(l.price)}` : ""}
                          </span>
                        )}
                      </td>
                      {columns && <td className="hidden whitespace-nowrap py-3 pr-3 text-right tabular-nums text-[#4A4945] @md:table-cell">{qtyText(l)}</td>}
                      {columns && <td className="hidden whitespace-nowrap py-3 pr-3 text-right tabular-nums text-[#4A4945] @md:table-cell">{l.price !== undefined ? money(l.price) : ""}</td>}
                      <td className={`whitespace-nowrap py-3 text-right font-medium tabular-nums ${pad}`}>{money(l.total)}</td>
                    </tr>
                  ))}
              </tbody>
            ))}
          </table>
          {!doc.lines.length && <p className="my-4 rounded-lg border border-dashed border-[#E7E5DF] py-6 text-center text-sm text-[#6A6862]">No lines yet.</p>}
        </section>

        <section className="mt-5 flex justify-end break-inside-avoid">
          <dl className="w-full max-w-[19rem] text-[13.5px]">
            {doc.totals.map((t, i) =>
              i === headline ? (
                <div key={t.label} className={`doc-ink mt-1.5 flex justify-between gap-6 rounded-md py-2.5 text-[15px] font-semibold ${minimal ? "border-t-2 border-[#18191A]" : "px-3"}`} style={minimal ? undefined : { background: accent, color: onAccent }}>
                  <dt>{t.label}</dt>
                  <dd className="tabular-nums">{money(t.value)}</dd>
                </div>
              ) : (
                <div key={t.label} className={`flex justify-between gap-6 py-1 ${t.strong ? "font-semibold text-[#18191A]" : "text-[#55534E]"} ${pad}`}>
                  <dt>
                    {t.label}
                    {t.rate ? <span className="font-normal text-[#8A877F]"> ({t.rate}%)</span> : null}
                  </dt>
                  <dd className="tabular-nums">{money(t.value)}</dd>
                </div>
              ),
            )}
          </dl>
        </section>

        {doc.accepted && (
          <p className="mt-6 rounded-lg bg-[#E8F1EC] px-4 py-3 text-sm font-medium text-[#17694F]">
            Accepted{doc.accepted.by ? ` by ${doc.accepted.by}` : ""} on {date(doc.accepted.on, b.timezone)}
          </p>
        )}
        {doc.declined && <p className="mt-6 rounded-lg bg-[#F0EFEB] px-4 py-3 text-sm font-medium text-[#4A4945]">Declined on {date(doc.declined.on, b.timezone)}</p>}

        {!quote && look.payment && doc.state !== "paid" && (
          <section className="mt-8 break-inside-avoid rounded-lg border border-[#ECEAE4] px-4 py-3.5">
            <p className={LABEL}>How to pay</p>
            <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-relaxed text-[#3F3E3A]">{look.payment}</p>
          </section>
        )}

        {(doc.notes || doc.terms) && (
          <section className="mt-8 grid gap-6 border-t border-[#ECEAE4] pt-5 @xl:grid-cols-2">
            {doc.notes && (
              <div className="break-inside-avoid">
                <p className={LABEL}>Notes</p>
                <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-relaxed text-[#3F3E3A]">{doc.notes}</p>
              </div>
            )}
            {doc.terms && (
              <div className={`break-inside-avoid ${doc.notes ? "" : "@xl:col-span-2"}`}>
                <p className={LABEL}>Terms</p>
                <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-[#6A6862]">{doc.terms}</p>
              </div>
            )}
          </section>
        )}

        {look.footer && <p className="mt-auto pt-10 text-center text-[11.5px] text-[#8A877F]">{look.footer}</p>}
      </div>
      </div>
    </article>
  );
}
