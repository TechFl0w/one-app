import type { DocView } from "@/engine/documents";
import { formatMoney } from "@/components/blocks/format";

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

function date(iso: string | undefined, tz: string) {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat("en-CA", { day: "numeric", month: "long", year: "numeric", timeZone: iso.length === 10 ? "UTC" : tz }).format(d);
}

// Paper colours are fixed (light, Ledger palette): a quote or invoice looks the same printed, shared or in dark mode.
/**
 * A quote or invoice as the customer sees it: letterhead, who it's for, the scope of work,
 * lines (grouped when they have groups), totals and the small print. Prints cleanly.
 */
export function DocumentView({ doc, className = "" }: { doc: DocView; className?: string }) {
  const money = (n: number) => formatMoney(n, doc.business.currency);
  const s = STATE[doc.state];
  const groups = [...new Set(doc.lines.map((l) => l.group ?? ""))];
  const showQty = doc.lines.some((l) => l.qty !== undefined && l.qty !== 1) || doc.lines.some((l) => l.unit);
  const dueLabel = doc.kind === "quote" ? "Valid until" : "Due";
  return (
    <article className={`doc-paper bg-white text-[#18191A] ${className}`}>
      <header className="flex flex-wrap items-start justify-between gap-6 border-b border-[#E7E5DF] pb-6">
        <div>
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#18191A] text-sm font-semibold text-[#FAFAF8]">
            {doc.business.name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("")}
          </div>
          <p className="mt-3 text-[15px] font-semibold">{doc.business.name}</p>
        </div>
        <div className="text-right">
          <p className="text-[26px] font-semibold leading-tight tracking-[-0.02em]">{doc.label}</p>
          {doc.number && <p className="num mt-1 text-sm text-[#6A6862]">{doc.number}</p>}
          <span className="mt-2 inline-flex items-center gap-1.5 rounded px-1.5 text-xs font-medium leading-[18px] before:h-1.5 before:w-1.5 before:rounded-[2px] before:bg-current" style={{ background: s.tint, color: s.color }}>
            {s.label}
          </span>
        </div>
      </header>

      <section className="grid gap-6 py-6 sm:grid-cols-2">
        <div>
          <p className="text-xs font-medium text-[#6A6862]">For</p>
          <p className="mt-1 font-semibold">{doc.customer.name}</p>
          {doc.customer.address && <p className="whitespace-pre-line text-sm text-[#4A4945]">{doc.customer.address}</p>}
          {doc.customer.email && <p className="text-sm text-[#4A4945]">{doc.customer.email}</p>}
          {doc.customer.phone && <p className="num text-sm text-[#4A4945]">{doc.customer.phone}</p>}
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:justify-self-end">
          <dt className="text-[#6A6862]">Date</dt>
          <dd className="num text-right">{date(doc.issued, doc.business.timezone)}</dd>
          {doc.due && (
            <>
              <dt className="text-[#6A6862]">{dueLabel}</dt>
              <dd className="num text-right" style={doc.state === "overdue" || doc.state === "expired" ? { color: s.color } : undefined}>{date(doc.due, doc.business.timezone)}</dd>
            </>
          )}
          {doc.extra.map((x) => (
            <span key={x.label} className="contents">
              <dt className="text-[#6A6862]">{x.label}</dt>
              <dd className="text-right">{x.value}</dd>
            </span>
          ))}
        </dl>
      </section>

      {(doc.title || doc.intro) && (
        <section className="rounded-lg border border-[#F0EFEB] bg-[#FAFAF8] p-4">
          {doc.title && <h2 className="text-[17px] font-semibold tracking-[-0.015em]">{doc.title}</h2>}
          {doc.intro && (
            <>
              {doc.kind === "quote" && <p className="mt-2 text-xs font-medium text-[#6A6862]">Scope of work</p>}
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[#4A4945]">{doc.intro}</p>
            </>
          )}
        </section>
      )}

      <section className="mt-6 overflow-x-auto">
        <table className="w-full min-w-[28rem] text-sm">
          <thead>
            <tr className="border-b border-[#E7E5DF] text-left text-[11px] uppercase tracking-wide text-[#9B9890]">
              <th scope="col" className="h-8 pr-3 font-medium">Description</th>
              {showQty && <th scope="col" className="h-8 pr-3 text-right font-medium">Qty</th>}
              {showQty && <th scope="col" className="h-8 pr-3 text-right font-medium">Price</th>}
              <th scope="col" className="h-8 text-right font-medium">Amount</th>
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g}>
              {g && groups.length > 1 && (
                <tr>
                  <td colSpan={showQty ? 4 : 2} className="pb-1 pt-4 text-[13px] font-semibold">{g}</td>
                </tr>
              )}
              {doc.lines.filter((l) => (l.group ?? "") === g).map((l) => (
                <tr key={l.id} className="border-b border-[#F0EFEB] align-top">
                  <td className="py-2.5 pr-3">{l.description}</td>
                  {showQty && <td className="num whitespace-nowrap py-2.5 pr-3 text-right">{l.qty ?? 1}{l.unit ? ` ${l.unit}` : ""}</td>}
                  {showQty && <td className="num whitespace-nowrap py-2.5 pr-3 text-right">{l.price !== undefined ? money(l.price) : ""}</td>}
                  <td className="num whitespace-nowrap py-2.5 text-right font-medium">{money(l.total)}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
        {!doc.lines.length && <p className="my-4 rounded-lg border border-dashed border-[#E7E5DF] py-6 text-center text-sm text-[#6A6862]">No lines yet.</p>}
      </section>

      <section className="mt-4 flex justify-end">
        <dl className="w-full max-w-xs space-y-1.5 text-sm">
          {doc.totals.map((t) => (
            <div key={t.label} className={`flex justify-between gap-6 ${t.strong ? "border-t border-[#E7E5DF] pt-2 text-base font-semibold" : "text-[#6A6862]"}`}>
              <dt>{t.label}</dt>
              <dd className="num">{t.value < 0 ? `− ${money(-t.value)}` : money(t.value)}</dd>
            </div>
          ))}
        </dl>
      </section>

      {doc.accepted && (
        <p className="mt-6 rounded-lg bg-[#E8F1EC] px-4 py-3 text-sm font-medium text-[#17694F]">
          Accepted{doc.accepted.by ? ` by ${doc.accepted.by}` : ""} on {date(doc.accepted.on, doc.business.timezone)}
        </p>
      )}
      {doc.declined && <p className="mt-6 rounded-lg bg-[#F0EFEB] px-4 py-3 text-sm font-medium text-[#4A4945]">Declined on {date(doc.declined.on, doc.business.timezone)}</p>}

      {doc.terms && (
        <footer className="mt-8 border-t border-[#E7E5DF] pt-4">
          <p className="text-xs font-medium text-[#18191A]">Terms</p>
          <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-[#6A6862]">{doc.terms}</p>
        </footer>
      )}
    </article>
  );
}
