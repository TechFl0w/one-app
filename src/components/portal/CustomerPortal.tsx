"use client";

import { useState, useTransition } from "react";
import { ArrowLeft, Check, ChevronRight, CreditCard, FileText, Send, Wrench, X } from "lucide-react";
import { FieldValue, Pill, formatDate, formatDateTime, formatMoney, type FormatCtx } from "@/components/blocks/format";
import { billingOf, type PortalItem, type PortalLine, type PortalPayment, type PortalWork } from "@/engine/portal";
import type { PortalPage } from "@/server/portal";
import { portalDecide, portalPay, portalRequest } from "@/app/c/[token]/actions";

/** The customer's portal (from their private link). Everything here is theirs only. */
export function CustomerPortal({ token, page, paid, sent }: { token: string; page: PortalPage; paid: boolean; sent?: boolean }) {
  const { view, business } = page;
  const ctx: FormatCtx = { timezone: page.timezone, currency: business.currency };
  const money = (n: number) => formatMoney(n, business.currency);
  const all = [...(view.work?.open ?? []), ...(view.work?.past ?? [])];
  const open = view.work?.open ?? [];
  const past = view.work?.past ?? [];
  const toApprove = open.filter((w) => w.lines.some((l) => l.state === "pending"));
  const workLabel = (view.work?.label ?? "Jobs").toLowerCase();

  return (
    <div className="space-y-6">
      <Header page={page} />
      {paid && <PaidBanner />}

      {toApprove.length > 0 && (
        <Section title="Needs your OK" hint="The shop proposed this work. Approve what you want done.">
          {toApprove.map((w) => (
            <Approve key={w.id} token={token} work={w} money={money} />
          ))}
        </Section>
      )}

      {view.units && view.units.items.length > 0 && (
        <Section title={`Your ${view.units.label.toLowerCase()}`} hint="Open one to see its service history and billing, or ask for service on it.">
          <div className="grid gap-3 sm:grid-cols-2">
            {view.units.items.map((u) => (
              <UnitCard key={u.id} token={token} item={u} work={all.filter((w) => w.unitId === u.id)} ctx={ctx} money={money} />
            ))}
          </div>
        </Section>
      )}

      {open.length > 0 && (
        <Section title={`Open ${workLabel}`}>
          {open.map((w) => (
            <WorkCard key={w.id} token={token} work={w} ctx={ctx} money={money} canPay={page.canPay} showUnit />
          ))}
        </Section>
      )}

      {view.hasBilling && all.length > 0 && <Billing title="Billing" token={token} work={all} ctx={ctx} money={money} canPay={page.canPay} showUnit />}

      {page.documents.length > 0 && <Documents page={page} money={money} />}

      {view.canRequest && <RequestService token={token} units={page.units} unitLabel={view.units?.label} sent={sent} />}

      {past.length > 0 && (
        <Section title="Service history" hint={`Past ${workLabel}, newest first. Open one to see what was done.`}>
          <History token={token} work={past} ctx={ctx} money={money} canPay={page.canPay} showUnit />
        </Section>
      )}

      {!open.length && !past.length && !view.units?.items.length && !page.documents.length && <p className="card p-5 text-sm text-muted">Nothing here yet. When {business.name} adds your work, it shows up here.</p>}

      <Footer />
    </div>
  );
}

/** One unit (a truck, a trailer, a machine): its details, service history, billing and a request. */
export function UnitPortal({ token, page, unitId, paid, sent }: { token: string; page: PortalPage; unitId: string; paid: boolean; sent?: boolean }) {
  const { view, business } = page;
  const ctx: FormatCtx = { timezone: page.timezone, currency: business.currency };
  const money = (n: number) => formatMoney(n, business.currency);
  const unit = view.units!.items.find((u) => u.id === unitId)!;
  const mine = (ws: PortalWork[] | undefined) => (ws ?? []).filter((w) => w.unitId === unitId);
  const open = mine(view.work?.open);
  const past = mine(view.work?.past);
  const toApprove = open.filter((w) => w.lines.some((l) => l.state === "pending"));
  const unitsLabel = view.units!.label;
  const workLabel = (view.work?.label ?? "Jobs").toLowerCase();

  return (
    <div className="space-y-6">
      <Header page={page} />
      <a href={`/c/${token}`} className="inline-flex items-center gap-1 text-sm text-accent hover:underline">
        <ArrowLeft className="h-4 w-4" /> All your {unitsLabel.toLowerCase()}
      </a>
      {paid && <PaidBanner />}

      <section className="card p-4">
        <div className="flex items-start justify-between gap-2">
          <h2 className="min-w-0 text-lg font-semibold">{unit.title}</h2>
          {unit.stage && <Pill label={unit.stage.label} color={unit.stage.color} />}
        </div>
        <Facts item={unit} ctx={ctx} />
      </section>

      {toApprove.length > 0 && (
        <Section title="Needs your OK" hint="The shop proposed this work. Approve what you want done.">
          {toApprove.map((w) => (
            <Approve key={w.id} token={token} work={w} money={money} />
          ))}
        </Section>
      )}

      {view.canRequest && <RequestService token={token} units={[{ id: unit.id, label: unit.title }]} unitLabel={unitsLabel} fixed sent={sent} />}

      {open.length > 0 && (
        <Section title={`Open ${workLabel}`}>
          {open.map((w) => (
            <WorkCard key={w.id} token={token} work={w} ctx={ctx} money={money} canPay={page.canPay} />
          ))}
        </Section>
      )}

      {view.hasBilling && open.length + past.length > 0 && <Billing title={`Billing for ${unit.title}`} token={token} work={[...open, ...past]} ctx={ctx} money={money} canPay={page.canPay} />}

      <Section title="Service history" hint={past.length ? `Past ${workLabel} on ${unit.title}, newest first. Open one to see what was done.` : undefined}>
        {past.length ? <History token={token} work={past} ctx={ctx} money={money} canPay={page.canPay} /> : <p className="card p-4 text-sm text-muted">No finished {workLabel} on {unit.title} yet.</p>}
      </Section>

      <Footer />
    </div>
  );
}

function Header({ page }: { page: PortalPage }) {
  const { business, view } = page;
  const first = view.customer.name.split(/\s+/)[0];
  return (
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
  );
}

const PaidBanner = () => <p className="rounded-lg border border-[color-mix(in_srgb,var(--ok)_25%,var(--card))] bg-green-50 px-4 py-3 text-sm font-medium text-ok">Thank you — your payment went through. It can take a moment to show here.</p>;
const Footer = () => <p className="text-center text-xs text-faint">This page is private to you. Anyone with its link can see it, so keep it to yourself.</p>;

/** A job's date as the customer reads it (a date, or a date with no time when it has one). */
function whenText(v: string | undefined, ctx: FormatCtx) {
  if (!v) return undefined;
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDate(v, ctx) : formatDateTime(v, ctx, "date");
}

function UnitCard({ token, item, work, ctx, money }: { token: string; item: PortalItem; work: PortalWork[]; ctx: FormatCtx; money: (n: number) => string }) {
  const b = billingOf(work);
  const open = work.filter((w) => w.open).length;
  const last = work.map((w) => w.date).filter(Boolean).sort().pop();
  const bits = [open ? `${open} open` : "", last ? `Last visit ${whenText(last, ctx)}` : work.length ? "" : "No visits yet"].filter(Boolean);
  return (
    <a href={`/c/${token}/u/${item.id}`} className="card block p-4 transition-colors hover:border-accent">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 truncate font-medium">{item.title}</p>
        <span className="flex shrink-0 items-center gap-1">
          {item.stage && <Pill label={item.stage.label} color={item.stage.color} />}
          <ChevronRight className="h-4 w-4 text-muted" />
        </span>
      </div>
      <Facts item={item} ctx={ctx} />
      <p className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-sm text-muted">
        <span>{bits.join(" · ")}</span>
        {b.owing > 0 && (
          <span className="font-medium text-ink">
            Owing <span className="num">{money(b.owing)}</span>
          </span>
        )}
      </p>
    </a>
  );
}

function Billing({ title, token, work, ctx, money, canPay, showUnit }: { title: string; token: string; work: PortalWork[]; ctx: FormatCtx; money: (n: number) => string; canPay: boolean; showUnit?: boolean }) {
  const b = billingOf(work);
  const shown = b.payments.slice(0, 5);
  return (
    <Section title={title}>
      <div className="card p-4">
        <dl className="grid grid-cols-3 gap-3 text-center">
          <div>
            <dt className="text-xs text-muted">Approved work</dt>
            <dd className="num text-lg font-semibold">{money(b.billed)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Paid</dt>
            <dd className="num text-lg font-semibold">{money(b.paid)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Owing</dt>
            <dd className={`num text-lg font-semibold ${b.owing > 0 ? "text-red-700" : ""}`}>{money(b.owing)}</dd>
          </div>
        </dl>
        {b.owingWork.length > 0 && (
          <div className="mt-4">
            <p className="text-xs font-medium text-muted">Owing on</p>
            <ul className="mt-1 divide-y divide-line rounded-md border border-line">
              {b.owingWork.map((w) => (
                <OwingRow key={w.id} token={token} work={w} ctx={ctx} money={money} canPay={canPay} showUnit={showUnit} />
              ))}
            </ul>
          </div>
        )}
        {shown.length > 0 && (
          <div className="mt-4">
            <p className="text-xs font-medium text-muted">Payments</p>
            <Payments payments={shown} ctx={ctx} money={money} showWork showUnit={showUnit} />
            {b.payments.length > shown.length && (
              <details className="mt-1 text-sm">
                <summary className="cursor-pointer text-accent">All {b.payments.length} payments</summary>
                <Payments payments={b.payments.slice(shown.length)} ctx={ctx} money={money} showWork showUnit={showUnit} />
              </details>
            )}
          </div>
        )}
      </div>
    </Section>
  );
}

function OwingRow({ token, work, ctx, money, canPay, showUnit }: { token: string; work: PortalWork; ctx: FormatCtx; money: (n: number) => string; canPay: boolean; showUnit?: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const owed = work.balance !== undefined ? Math.max(0, work.balance) : Math.max(0, (work.total ?? 0) - (work.paid ?? 0));
  const sub = [showUnit ? work.unit : "", whenText(work.date, ctx)].filter(Boolean).join(" · ");
  return (
    <li className="px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0">
          <span className="font-medium">{work.title}</span>
          {sub && <span className="block text-xs text-muted">{sub}</span>}
        </span>
        <span className="flex items-center gap-2">
          <span className="num font-semibold">{money(owed)}</span>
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
              <CreditCard className="h-4 w-4" /> Pay
            </button>
          )}
        </span>
      </div>
      {error && <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-red-700">{error}</p>}
    </li>
  );
}

function Payments({ payments, ctx, money, showWork, showUnit }: { payments: (PortalPayment & { work?: string; unit?: string })[]; ctx: FormatCtx; money: (n: number) => string; showWork?: boolean; showUnit?: boolean }) {
  return (
    <ul className="mt-1 divide-y divide-line rounded-md border border-line">
      {payments.map((p) => {
        const sub = [whenText(p.date, ctx), p.method, showWork ? p.work : "", showUnit ? p.unit : ""].filter(Boolean).join(" · ");
        return (
          <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
            <span className="min-w-0 truncate text-muted">{sub || "Payment"}</span>
            <span className="num shrink-0">{money(p.amount)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Documents({ page, money }: { page: PortalPage; money: (n: number) => string }) {
  return (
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
  );
}

/** Past jobs as rows; each opens to show what was done, the lines, payments and totals. */
function History({ token, work, ctx, money, canPay, showUnit }: { token: string; work: PortalWork[]; ctx: FormatCtx; money: (n: number) => string; canPay: boolean; showUnit?: boolean }) {
  return (
    <ul className="space-y-2">
      {work.map((w) => {
        const sub = [whenText(w.date, ctx), showUnit ? w.unit : ""].filter(Boolean).join(" · ");
        return (
          <li key={w.id}>
            <details className="card group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
                <span className="flex min-w-0 items-center gap-2">
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-90" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{w.title}</span>
                    {sub && <span className="block text-xs text-muted">{sub}</span>}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2 text-sm">
                  {w.total !== undefined && w.total > 0 && <span className="num">{money(w.total)}</span>}
                  {w.stage && <Pill label={w.stage.label} color={w.stage.color} />}
                </span>
              </summary>
              <div className="border-t border-line px-4 pb-4">
                <JobBody token={token} work={w} ctx={ctx} money={money} canPay={canPay} />
              </div>
            </details>
          </li>
        );
      })}
    </ul>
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
            {/* A rollup of a date (last visit) comes back as a bare ISO string: show it as a date. */}
            {(field.type === "rollup" || field.type === "formula") && typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? whenText(value, ctx) : <FieldValue field={field} value={value} labels={{}} ctx={ctx} />}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function WorkCard({ token, work, ctx, money, canPay, showUnit }: { token: string; work: PortalWork; ctx: FormatCtx; money: (n: number) => string; canPay: boolean; showUnit?: boolean }) {
  const sub = [showUnit ? work.unit : "", whenText(work.date, ctx)].filter(Boolean).join(" · ");
  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{work.title}</p>
          {sub && <p className="text-sm text-muted">{sub}</p>}
        </div>
        {work.stage && <Pill label={work.stage.label} color={work.stage.color} />}
      </div>
      <JobBody token={token} work={work} ctx={ctx} money={money} canPay={canPay} />
    </div>
  );
}

/** What a job is: the customer's words, its facts, every line (approved, declined or waiting), payments and the totals. */
function JobBody({ token, work, ctx, money, canPay }: { token: string; work: PortalWork; ctx: FormatCtx; money: (n: number) => string; canPay: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const paidSoFar = work.paid ?? work.payments.reduce((s, p) => s + p.amount, 0);
  const owed = work.balance !== undefined ? Math.max(0, work.balance) : Math.max(0, (work.total ?? 0) - paidSoFar);
  return (
    <>
      {work.concern && work.concern.trim().replace(/[.!?]+$/, "") !== work.title.replace(/…$/, "").trim() && (
        <p className="mt-3 whitespace-pre-line text-sm">
          <span className="block text-xs text-muted">What you told us</span>
          {work.concern}
        </p>
      )}
      <Facts item={work} ctx={ctx} />
      {work.lines.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium text-muted">Work</p>
          <Lines lines={work.lines} money={money} showState />
        </div>
      )}
      {work.payments.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium text-muted">Payments</p>
          <Payments payments={work.payments} ctx={ctx} money={money} />
        </div>
      )}
      {(work.total !== undefined && work.total > 0) || owed > 0 ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 text-sm">
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            {work.total !== undefined && (
              <span>
                Total <span className="num font-semibold">{money(work.total)}</span>
              </span>
            )}
            {paidSoFar > 0 && owed > 0 && (
              <span>
                Paid <span className="num font-semibold">{money(paidSoFar)}</span>
              </span>
            )}
            <span>
              {owed > 0 ? "Balance" : "Paid in full"} {owed > 0 && <span className="num font-semibold">{money(owed)}</span>}
            </span>
          </p>
          {canPay && owed > 0 && (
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
      ) : null}
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </>
  );
}

function Lines({ lines, money, choices, setChoice, showState }: { lines: PortalLine[]; money: (n: number) => string; choices?: Record<string, "approved" | "declined">; setChoice?: (id: string, c: "approved" | "declined") => void; showState?: boolean }) {
  return (
    <ul className="mt-2 divide-y divide-line rounded-md border border-line">
      {lines.map((l) => {
        const c = choices?.[l.id];
        return (
          <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
            <span className={`min-w-0 flex-[1_1_10rem] ${showState && l.state === "declined" ? "text-muted line-through" : ""}`}>
              {l.description}
              {l.qty !== undefined && l.price !== undefined && (
                <span className="num ml-2 text-xs text-muted">
                  {l.qty} × {money(l.price)}
                </span>
              )}
            </span>
            <span className="flex items-center gap-2">
              {showState && l.state !== "approved" && <span className="text-xs text-muted">{l.state === "declined" ? "Declined" : "Waiting for your OK"}</span>}
              {l.total !== undefined && <span className={`num ${showState && l.state === "declined" ? "text-muted line-through" : ""}`}>{money(l.total)}</span>}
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
      // A fresh load, so the job, billing and history all show the answer at once.
      window.location.reload();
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

function RequestService({ token, units, unitLabel, fixed, sent }: { token: string; units: { id: string; label: string }[]; unitLabel?: string; fixed?: boolean; sent?: boolean }) {
  const [unit, setUnit] = useState(units.length === 1 ? units[0].id : "");
  const [text, setText] = useState("");
  const [done, setDone] = useState(!!sent);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const one = unitLabel ? unitLabel.replace(/s$/i, "").toLowerCase() : "unit";
  if (done)
    return (
      <Section title={fixed ? `Ask for service on ${units[0].label}` : "Ask for service"}>
        <p className="card flex items-center gap-2 p-4 text-sm">
          <Check className="h-4 w-4 text-accent" /> Sent. The shop has your request and will be in touch.
          <button type="button" className="ml-auto text-accent hover:underline" onClick={() => setDone(false)}>
            Ask for something else
          </button>
        </p>
      </Section>
    );
  return (
    <Section title={fixed ? `Ask for service on ${units[0].label}` : "Ask for service"} hint="Tell the shop what’s going on. It shows up on their board right away.">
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
            // A fresh load shows the new job in the lists; ?sent keeps the thank-you on screen.
            const url = new URL(window.location.href);
            url.searchParams.set("sent", "1");
            window.location.replace(url.toString());
          });
        }}
      >
        {units.length > 0 && !fixed && (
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
