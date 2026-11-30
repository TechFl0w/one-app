"use client";

import { useMemo, useState, useTransition } from "react";
import { Check, Copy, Plus, Search } from "lucide-react";
import { Dialog } from "@/components/edit/Dialog";
import { formatMoney } from "@/components/blocks/format";

export interface PaymentRow {
  id: string;
  kind: "deposit" | "payment" | "subscription";
  amount: number;
  currency: string;
  description: string;
  status: "pending" | "paid" | "expired" | "refunded" | "failed";
  created_at: string;
  paid_at: string | null;
  checkout_url: string | null;
  payment_intent_id: string | null;
  subscription_status: "active" | "past_due" | "canceled" | null;
  current_period_end: string | null;
  parent_id: string | null;
  interval: "week" | "month" | null;
}

type Result = { ok: true; url?: string } | { ok: false; error: string };
type Repeat = "once" | "week" | "month";

const FILTERS = ["All", "Paid", "Waiting", "Recurring", "Refunded"] as const;
type Filter = (typeof FILTERS)[number];

const tone = {
  ok: "bg-[color-mix(in_srgb,var(--ok)_12%,var(--card))] text-[color-mix(in_srgb,var(--ok)_85%,var(--ink))]",
  warn: "bg-[color-mix(in_srgb,var(--warn)_14%,var(--card))] text-[color-mix(in_srgb,var(--warn)_80%,var(--ink))]",
  bad: "bg-[color-mix(in_srgb,var(--bad)_12%,var(--card))] text-[color-mix(in_srgb,var(--bad)_85%,var(--ink))]",
  info: "bg-[color-mix(in_srgb,var(--info)_12%,var(--card))] text-[color-mix(in_srgb,var(--info)_85%,var(--ink))]",
  mute: "bg-line-soft text-muted",
};

/** A recurring charge is the row that started it; renewals point at it with parent_id. */
const isRecurring = (p: PaymentRow) => p.kind === "subscription" && !p.parent_id;

function status(p: PaymentRow): [string, string] {
  if (isRecurring(p) && p.status === "paid") {
    if (p.subscription_status === "canceled") return ["Stopped", tone.mute];
    if (p.subscription_status === "past_due") return ["Payment failed", tone.bad];
    return ["Active", tone.ok];
  }
  return {
    pending: ["Waiting", tone.warn],
    paid: ["Paid", tone.ok],
    expired: ["Expired", tone.mute],
    refunded: ["Refunded", tone.info],
    failed: ["Failed", tone.bad],
  }[p.status] as [string, string];
}

function what(p: PaymentRow): string {
  if (p.parent_id) return "Recurring payment";
  if (p.kind === "deposit") return "Deposit";
  if (isRecurring(p)) return p.interval === "week" ? "Every week" : "Every month";
  return "Payment link";
}

const day = (iso: string, locale?: string) => new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short" });

/**
 * Every payment the business asked for: search and filters above, "+ New payment link" in the
 * header, and per row the one thing you'd do next (copy the link, refund, stop a recurring charge).
 * Refunds and stopping need a second click: both are risky.
 */
export function PaymentsList({
  payments,
  currency,
  canCharge,
  create,
  refund,
  stop,
}: {
  payments: PaymentRow[];
  currency: string;
  canCharge: boolean;
  create: (input: { amount: number; description: string; repeat: Repeat; email?: string }) => Promise<Result>;
  refund: (id: string) => Promise<Result>;
  stop: (id: string) => Promise<Result>;
}) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("All");
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState<{ id: string; action: "refund" | "stop" } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return payments.filter((p) => {
      if (needle && !p.description.toLowerCase().includes(needle)) return false;
      if (filter === "Paid") return p.status === "paid";
      if (filter === "Waiting") return p.status === "pending";
      if (filter === "Recurring") return p.kind === "subscription";
      if (filter === "Refunded") return p.status === "refunded";
      return true;
    });
  }, [payments, q, filter]);

  const paidThisMonth = useMemo(() => {
    const now = new Date();
    return payments
      .filter((p) => p.status === "paid" && p.paid_at && new Date(p.paid_at).getMonth() === now.getMonth() && new Date(p.paid_at).getFullYear() === now.getFullYear())
      .reduce((s, p) => s + p.amount, 0);
  }, [payments]);
  const active = payments.filter((p) => isRecurring(p) && p.status === "paid" && p.subscription_status !== "canceled").length;
  const waiting = payments.filter((p) => p.status === "pending").length;

  const copy = async (p: PaymentRow) => {
    if (!p.checkout_url) return;
    try {
      await navigator.clipboard.writeText(p.checkout_url);
      setCopied(p.id);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      window.prompt("Copy this link", p.checkout_url);
    }
  };
  const run = (fn: () => Promise<Result>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) setError(r.error);
      setConfirming(null);
    });

  return (
    <section className="card">
      <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold">Payments</h2>
        <span className="num text-xs text-muted">{payments.length}</span>
        {canCharge && (
          <button type="button" className="btn-primary ml-auto px-3 py-1.5 text-sm" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" /> New payment link
          </button>
        )}
      </header>

      <div className="grid grid-cols-3 border-b border-line">
        {[
          ["Paid this month", formatMoney(paidThisMonth, currency)],
          ["Recurring charges", String(active)],
          ["Waiting to be paid", String(waiting)],
        ].map(([l, v], i) => (
          <div key={l} className={`px-4 py-3 ${i < 2 ? "border-r border-line" : ""}`}>
            <p className="text-xs text-muted">{l}</p>
            <p className="num mt-1 text-[22px] font-medium tracking-[-0.03em]">{v}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
        <label className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-line bg-ground px-2.5 text-sm sm:max-w-64">
          <Search className="h-3.5 w-3.5 shrink-0 text-faint" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search payments" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint" aria-label="Search payments" />
        </label>
        <div role="radiogroup" aria-label="Show" className="inline-flex flex-wrap gap-0.5 rounded-md border border-line bg-rail p-0.5">
          {FILTERS.map((f) => (
            <button key={f} type="button" role="radio" aria-checked={filter === f} onClick={() => setFilter(f)} className={`rounded-[4px] px-2.5 py-1 text-xs font-medium ${filter === f ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`}>
              {f}
            </button>
          ))}
        </div>
      </div>

      {error && <p role="alert" className="border-b border-line bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>}

      {!shown.length ? (
        <p className="m-4 rounded-lg border border-dashed border-line px-4 py-8 text-center text-sm text-muted">
          {payments.length ? "No payments match." : canCharge ? "No payments yet. Make a payment link, or they’ll appear here when clients pay deposits and invoices." : "Payments appear here once Stripe is connected."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] table-fixed text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[11px] font-medium tracking-wide text-faint">
                <th className="h-8 w-20 px-4 font-medium">Date</th>
                <th className="h-8 px-4 font-medium">For</th>
                                <th className="h-8 w-24 px-4 text-right font-medium">Amount</th>
                <th className="h-8 w-[8.5rem] px-4 font-medium">Status</th>
                <th className="h-8 w-52 px-4"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const [label, cls] = status(p);
                const asking = confirming?.id === p.id ? confirming.action : null;
                const canRefund = p.status === "paid" && !!p.payment_intent_id;
                const canStop = isRecurring(p) && p.status === "paid" && p.subscription_status !== "canceled";
                return (
                  <tr key={p.id} className="border-b border-line-soft last:border-0 hover:bg-ink/[0.025]">
                    <td className="num h-11 whitespace-nowrap px-4 text-muted">{day(p.paid_at ?? p.created_at)}</td>
                    <td className="min-w-0 px-4 py-2">
                      <span className="block truncate" title={p.description}>{p.description}</span>
                      <span className="block truncate text-xs text-muted">
                        {what(p)}
                        {isRecurring(p) && p.current_period_end && p.status === "paid" && p.subscription_status !== "canceled" && ` · next on ${day(p.current_period_end)}`}
                      </span>
                    </td>
                    <td className="num whitespace-nowrap px-4 text-right">{formatMoney(p.amount, p.currency)}</td>
                    <td className="px-4">
                      <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-1.5 text-xs font-medium leading-[18px] ${cls}`}>
                        <span className="h-1.5 w-1.5 rounded-[2px] bg-current" />
                        {label}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 text-right">
                      {asking ? (
                        <span className="inline-flex items-center gap-1.5">
                                                    <button type="button" disabled={pending} className="btn rounded-md border border-line bg-card px-2.5 py-1 text-xs text-red-700 hover:bg-red-50" onClick={() => run(() => (asking === "refund" ? refund(p.id) : stop(p.id)))}>
                            {pending ? "…" : asking === "refund" ? `Refund ${formatMoney(p.amount, p.currency)}` : "Stop charges"}
                          </button>
                          <button type="button" className="btn-ghost px-2.5 py-1 text-xs" onClick={() => setConfirming(null)}>Keep</button>
                        </span>
                      ) : p.status === "pending" && p.checkout_url ? (
                        <button type="button" className="btn-ghost px-2.5 py-1 text-xs" onClick={() => void copy(p)}>
                          {copied === p.id ? <><Check className="h-3.5 w-3.5" /> Copied</> : <><Copy className="h-3.5 w-3.5" /> Copy link</>}
                        </button>
                      ) : canStop ? (
                        <button type="button" className="btn-ghost px-2.5 py-1 text-xs" onClick={() => setConfirming({ id: p.id, action: "stop" })}>Stop</button>
                      ) : canRefund && !isRecurring(p) ? (
                        <button type="button" className="btn-ghost px-2.5 py-1 text-xs" onClick={() => setConfirming({ id: p.id, action: "refund" })}>Refund</button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <NewPaymentLink open={adding} onClose={() => setAdding(false)} currency={currency} create={create} />
    </section>
  );
}

function NewPaymentLink({ open, onClose, currency, create }: { open: boolean; onClose: () => void; currency: string; create: (input: { amount: number; description: string; repeat: Repeat; email?: string }) => Promise<Result> }) {
  const [repeat, setRepeat] = useState<Repeat>("once");
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const close = () => {
    setUrl(null);
    setError(null);
    setRepeat("once");
    onClose();
  };
  return (
    <Dialog open={open} onClose={close} title="New payment link">
      {url ? (
        <div className="space-y-3">
          <p className="text-sm text-muted">Send this link to your client. They pay by card and the money goes to your Stripe account.</p>
          <div className="flex gap-2">
            <input readOnly value={url} className="input num min-w-0 flex-1 text-xs" onFocus={(e) => e.target.select()} aria-label="Payment link" />
            <button
              type="button"
              className="btn-primary px-3 text-sm"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="flex justify-end">
            <button type="button" className="btn-ghost" onClick={close}>Done</button>
          </div>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            start(async () => {
              setError(null);
              const r = await create({ amount: Number(f.get("amount")), description: String(f.get("description") ?? ""), repeat, email: String(f.get("email") ?? "") || undefined });
              if (r.ok && r.url) setUrl(r.url);
              else if (!r.ok) setError(r.error);
            });
          }}
        >
          <div>
            <label className="label" htmlFor="pl-description">What it’s for</label>
            <input id="pl-description" name="description" required maxLength={200} className="input" placeholder="Chair rent, gel manicure, deposit…" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="pl-amount">Amount ({currency})</label>
              <input id="pl-amount" name="amount" type="number" required min={1} max={100000} step="0.01" inputMode="decimal" className="input num" />
            </div>
            <div>
              <span className="label">Charge</span>
              <div role="radiogroup" aria-label="Charge" className="flex gap-0.5 rounded-md border border-line bg-rail p-0.5">
                {([["once", "Once"], ["week", "Weekly"], ["month", "Monthly"]] as const).map(([v, l]) => (
                  <button key={v} type="button" role="radio" aria-checked={repeat === v} onClick={() => setRepeat(v)} className={`flex-1 rounded-[4px] px-2 py-1.5 text-xs font-medium ${repeat === v ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`}>
                    {l}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="pl-email">Client’s email <span className="font-normal text-muted">(optional)</span></label>
            <input id="pl-email" name="email" type="email" className="input" placeholder="For their receipt" />
          </div>
          {repeat !== "once" && <p className="rounded-md bg-accent-tint px-3 py-2 text-[13px] text-accent">They’re charged {repeat === "week" ? "every week" : "every month"} from when they pay, until you stop it here.</p>}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn-ghost" onClick={close}>Cancel</button>
            <button className="btn-primary" disabled={pending}>{pending ? "Making link…" : "Make link"}</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
