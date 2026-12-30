"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, CreditCard, FileText, Send, Wrench, X } from "lucide-react";
import { FieldValue, Pill, formatMoney, type FormatCtx } from "@/components/blocks/format";
import type { PortalItem, PortalLine, PortalWork } from "@/engine/portal";
import type { PortalPage } from "@/server/portal";
import { portalDecide, portalPay, portalRequest } from "@/app/c/[token]/actions";

/** The customer's portal (from their private link). Everything here is theirs only. */
export function CustomerPortal({ token, page, paid }: { token: string; page: PortalPage; paid: boolean }) {
  const { view, business } = page;
  const ctx: FormatCtx = { timezone: page.timezone, currency: business.currency };
  const money = (n: number) => formatMoney(n, business.currency);
  const open = view.work?.open ?? [];
  const past = view.work?.past ?? [];
  const toApprove = open.filter((w) => w.lines.some((l) => l.state === "pending"));
  const first = view.customer.name.split(/\s+/)[0];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          {business.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={business.logo} alt="" className="h-11 w-11 rounded-lg object-contain" />
          ) : (
            <span className="grid h-11 w-11 place-items-center rounded-lg bg-accent-tint text-lg font-semibold text-accent">{business.name.slice(0, 1)}</span>
          )}
          <div className="min-w-0">
            <p className="truncate text-sm text-muted">{business.name}</p>
            <h1 className="truncate text-xl font-semibold">Hi {first}</h1>
          </div>
        </div>
        {(business.phone || business.email) && (
          <p className="text-sm text-muted">
            {business.phone && (
              <a className="num hover:underline" href={`tel:${business.phone.replace(/[^+\d]/g, "")}`}>
                {business.phone}
              </a>
            )}
            {business.phone && business.email && " · "}
            {business.email && (
              <a className="hover:underline" href={`mailto:${business.email}`}>
                {business.email}
              </a>
            )}
          </p>
        )}
      </header>

      {paid && <p className="rounded-lg border border-[color-mix(in_srgb,var(--ok)_25%,var(--card))] bg-green-50 px-4 py-3 text-sm font-medium text-ok">Thank you — your payment went through. It can take a moment to show here.</p>}

      {toApprove.length > 0 && (
        <Section title="Needs your OK" hint="The shop proposed this work. Approve what you want done.">
          {toApprove.map((w) => (
            <Approve key={w.id} token={token} work={w} money={money} />
          ))}
        </Section>
      )}

      {open.length > 0 && (
        <Section title={`Open ${view.work!.label.toLowerCase()}`}>
          {open.map((w) => (
            <WorkCard key={w.id} token={token} work={w} ctx={ctx} money={money} canPay={page.canPay} />
          ))}
        </Section>
      )}

      {view.units && view.units.items.length > 0 && (
        <Section title={`Your ${view.units.label.toLowerCase()}`}>
          <div className="grid gap-3 sm:grid-cols-2">
            {view.units.items.map((u) => (
              <ItemCard key={u.id} item={u} ctx={ctx} />
            ))}
          </div>
        </Section>
      )}

      {page.documents.length > 0 && (
        <Section title="Quotes and invoices">
          <ul className="card divide-y divide-line">
            {page.documents.map((d) => (
              <li key={d.url}>
                <a href={d.url} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-line-soft">
                  <span className="flex min-w-0 items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-muted" />
                    <span className="truncate font-medium">
                      {d.label} {d.number}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-sm">
                    <span className="num">{money(d.total)}</span>
                    <Pill label={d.state[0].toUpperCase() + d.state.slice(1)} />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {view.canRequest && <RequestService token={token} units={page.units} unitLabel={view.units?.label} />}

      {past.length > 0 && (
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-[15px] font-semibold">
            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" /> Past {view.work!.label.toLowerCase()} ({past.length})
          </summary>
          <div className="mt-3 space-y-3">
            {past.map((w) => (
              <WorkCard key={w.id} token={token} work={w} ctx={ctx} money={money} canPay={page.canPay} />
            ))}
          </div>
        </details>
      )}

      {!open.length && !past.length && !view.units?.items.length && !page.documents.length && <p className="card p-5 text-sm text-muted">Nothing here yet. When {business.name} adds your work, it shows up here.</p>}

      <p className="text-center text-xs text-faint">This page is private to you. Anyone with its link can see it, so keep it to yourself.</p>
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {hint && <p className="text-sm text-muted">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Facts({ item, ctx }: { item: PortalItem; ctx: FormatCtx }) {
  if (!item.facts.length) return null;
  return (
    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
      {item.facts.map(({ field, value }) => (
        <div key={field.id} className="min-w-0">
          <dt className="truncate text-xs text-muted">{field.label}</dt>
          <dd className="break-words">
            <FieldValue field={field} value={value} labels={{}} ctx={ctx} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ItemCard({ item, ctx }: { item: PortalItem; ctx: FormatCtx }) {
  return (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 truncate font-medium">{item.title}</p>
        {item.stage && <Pill label={item.stage.label} color={item.stage.color} />}
      </div>
      <Facts item={item} ctx={ctx} />
    </div>
  );
}

function WorkCard({ token, work, ctx, money, canPay }: { token: string; work: PortalWork; ctx: FormatCtx; money: (n: number) => string; canPay: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const owed = work.balance && work.balance > 0 ? work.balance : 0;
  const approved = work.lines.filter((l) => l.state === "approved");
  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{work.title}</p>
          {work.unit && <p className="text-sm text-muted">{work.unit}</p>}
        </div>
        {work.stage && <Pill label={work.stage.label} color={work.stage.color} />}
      </div>
      {work.concern && !work.concern.startsWith(work.title.replace(/…$/, "")) && <p className="mt-2 whitespace-pre-line text-sm text-muted">{work.concern}</p>}
      <Facts item={work} ctx={ctx} />
      {approved.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted">
            {approved.length} approved line{approved.length === 1 ? "" : "s"}
          </summary>
          <Lines lines={approved} money={money} />
        </details>
      )}
      {owed > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
          <p className="text-sm">
            Balance <span className="num font-semibold">{money(owed)}</span>
          </p>
          {canPay && (
            <button
              type="button"
              className="btn-primary"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const r = await portalPay(token, work.id);
                  if (!r.ok) return setError(r.error);
                  window.location.href = r.url;
                })
              }
            >
              <CreditCard className="h-4 w-4" /> Pay {money(owed)}
            </button>
          )}
        </div>
      )}
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}

function Lines({ lines, money, choices, setChoice }: { lines: PortalLine[]; money: (n: number) => string; choices?: Record<string, "approved" | "declined">; setChoice?: (id: string, c: "approved" | "declined") => void }) {
  return (
    <ul className="mt-2 divide-y divide-line rounded-md border border-line">
      {lines.map((l) => {
        const c = choices?.[l.id];
        return (
          <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
            <span className="min-w-0 flex-[1_1_10rem]">
              {l.description}
              {l.qty !== undefined && l.price !== undefined && (
                <span className="num ml-2 text-xs text-muted">
                  {l.qty} × {money(l.price)}
                </span>
              )}
            </span>
            <span className="flex items-center gap-2">
              {l.total !== undefined && <span className="num">{money(l.total)}</span>}
              {setChoice && (
                <span className="inline-flex overflow-hidden rounded-md border border-line" role="group" aria-label={`Approve or decline ${l.description}`}>
                  <button type="button" aria-pressed={c === "approved"} className={`flex items-center gap-1 px-2 py-1 text-xs ${c === "approved" ? "bg-accent text-on-accent" : "hover:bg-line-soft"}`} onClick={() => setChoice(l.id, "approved")}>
                    <Check className="h-3.5 w-3.5" /> Approve
                  </button>
                  <button type="button" aria-pressed={c === "declined"} className={`flex items-center gap-1 border-l border-line px-2 py-1 text-xs ${c === "declined" ? "bg-ink text-card" : "hover:bg-line-soft"}`} onClick={() => setChoice(l.id, "declined")}>
                    <X className="h-3.5 w-3.5" /> Decline
                  </button>
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Approve({ token, work, money }: { token: string; work: PortalWork; money: (n: number) => string }) {
  const router = useRouter();
  const pendingLines = work.lines.filter((l) => l.state === "pending");
  const [choices, setChoices] = useState<Record<string, "approved" | "declined">>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const set = (id: string, c: "approved" | "declined") => setChoices((x) => ({ ...x, [id]: c }));
  const answered = pendingLines.filter((l) => choices[l.id]).length;
  const approvedTotal = pendingLines.filter((l) => choices[l.id] === "approved").reduce((s, l) => s + (l.total ?? 0), 0);
  const send = () =>
    start(async () => {
      setError(null);
      const r = await portalDecide(token, work.id, choices);
      if (!r.ok) return setError(r.error);
      router.refresh();
    });
  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{work.title}</p>
          {work.unit && <p className="text-sm text-muted">{work.unit}</p>}
        </div>
        <button type="button" className="text-sm text-accent hover:underline" onClick={() => setChoices(Object.fromEntries(pendingLines.map((l) => [l.id, "approved"])))}>
          Approve all
        </button>
      </div>
      <Lines lines={pendingLines} money={money} choices={choices} setChoice={set} />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {answered < pendingLines.length ? `${answered} of ${pendingLines.length} answered` : "All answered"}
          {approvedTotal > 0 && (
            <>
              {" · "}approving <span className="num font-medium text-ink">{money(approvedTotal)}</span>
            </>
          )}
        </p>
        <button type="button" className="btn-primary" disabled={busy || answered === 0} onClick={send}>
          <Send className="h-4 w-4" /> Send my answers
        </button>
      </div>
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}

function RequestService({ token, units, unitLabel }: { token: string; units: { id: string; label: string }[]; unitLabel?: string }) {
  const router = useRouter();
  const [unit, setUnit] = useState(units.length === 1 ? units[0].id : "");
  const [text, setText] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const one = unitLabel ? unitLabel.replace(/s$/i, "").toLowerCase() : "unit";
  if (done)
    return (
      <Section title="Ask for service">
        <p className="card flex items-center gap-2 p-4 text-sm">
          <Check className="h-4 w-4 text-accent" /> Sent. The shop has your request and will be in touch.
          <button type="button" className="ml-auto text-accent hover:underline" onClick={() => setDone(false)}>
            Ask for something else
          </button>
        </p>
      </Section>
    );
  return (
    <Section title="Ask for service" hint="Tell the shop what’s going on. It shows up on their board right away.">
      <form
        className="card space-y-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            setError(null);
            const r = await portalRequest(token, unit || null, text);
            if (!r.ok) return setError(r.error);
            setText("");
            setDone(true);
            router.refresh();
          });
        }}
      >
        {units.length > 0 && (
          <label className="block">
            <span className="label">Which {one}?</span>
            <select className="input mt-1 w-full" value={unit} onChange={(e) => setUnit(e.target.value)}>
              <option value="">Not sure / not listed</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block">
          <span className="label">What do you need?</span>
          <textarea className="input mt-1 min-h-24 w-full" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="For example: air leak on the trailer brakes, coolant light came on, annual inspection due" />
        </label>
        <div className="flex justify-end">
          <button type="submit" className="btn-primary" disabled={busy || text.trim().length < 3}>
            <Wrench className="h-4 w-4" /> Send request
          </button>
        </div>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </form>
    </Section>
  );
}
