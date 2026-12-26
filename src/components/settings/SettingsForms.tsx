"use client";

import { keepTyped } from "@/lib/keepTyped";
import { useActionState, useState } from "react";
import { Select } from "@/components/ui/Select";
import type { FormResult } from "@/app/b/[businessId]/settings-actions";

type Action = (prev: FormResult, form: FormData) => Promise<FormResult>;

function Status({ r }: { r: FormResult }) {
  return r.message ? <p className={`text-[13px] ${r.ok ? "text-accent" : "text-red-700"}`} role="status">{r.message}</p> : null;
}

const CURRENCIES = ["CAD", "USD", "EUR", "GBP", "AUD", "NZD", "CHF", "SEK", "NOK", "DKK", "JPY", "MXN", "BRL", "ZAR", "SGD", "HKD", "INR"];

/** Business name, timezone, currency, review link. */
export function BusinessForm({ business, save }: { business: { name: string; timezone: string; currency?: string; reviewUrl?: string }; save: Action }) {
  const [r, action, pending] = useActionState(save, {});
  const [tz, setTz] = useState(business.timezone);
  const [cur, setCur] = useState(business.currency ?? "CAD");
  // The browser's list leaves out "UTC" (and may lack an older zone name): the saved one is always offered.
  const listed = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  const zones = listed.includes(business.timezone) ? listed : [business.timezone, ...listed];
  const currencyName = (c: string) => {
    try {
      return new Intl.DisplayNames(undefined, { type: "currency" }).of(c) ?? c;
    } catch {
      return c;
    }
  };
  return (
    <form onSubmit={keepTyped(action)} className="grid gap-4 sm:grid-cols-2">
      <label className="block sm:col-span-2"><span className="label">Business name</span><input name="name" defaultValue={business.name} className="input" maxLength={80} required /></label>
      <div>
        <span className="label">Timezone</span>
        <input type="hidden" name="timezone" value={tz} />
        <Select value={tz} onChange={(v) => setTz(v as string)} ariaLabel="Timezone" searchable options={zones.map((z) => ({ value: z, label: z.replace(/_/g, " ") }))} />
      </div>
      <div>
        <span className="label">Currency</span>
        <input type="hidden" name="currency" value={cur} />
        <Select value={cur} onChange={(v) => setCur(v as string)} ariaLabel="Currency" options={CURRENCIES.map((c) => ({ value: c, label: `${c} · ${currencyName(c)}` }))} />
      </div>
      <label className="block sm:col-span-2">
        <span className="label">Review link</span>
        <input name="reviewUrl" type="url" defaultValue={business.reviewUrl ?? ""} placeholder="https://g.page/r/…/review" className="input" />
        <span className="mt-1.5 block text-xs text-muted">Where review requests send happy customers.</span>
      </label>
      <div className="flex items-center justify-end gap-3 border-t border-line-soft pt-4 sm:col-span-2">
        <Status r={r} />
        <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      </div>
    </form>
  );
}

/** The assistant's model: a better model costs more per message. */
export function AiModelForm({ current, models, save }: { current: string; models: { id: string; label: string; hint: string; cost: string }[]; save: Action }) {
  const [r, action, pending] = useActionState(save, {});
  const [value, setValue] = useState(current);
  return (
    <form onSubmit={keepTyped(action)} className="space-y-4">
      <div role="radiogroup" aria-label="Assistant model" className="grid gap-2 sm:grid-cols-3">
        {models.map((m) => (
          <label key={m.id} className={`cursor-pointer rounded-lg border p-3 transition-colors ${value === m.id ? "border-accent bg-accent-tint" : "border-line hover:border-ink/25"}`}>
            <input type="radio" name="model" value={m.id} checked={value === m.id} onChange={() => setValue(m.id)} className="sr-only" />
            <span className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-semibold">{m.label}</span>
              <span className="num text-xs font-medium text-muted" aria-label={`cost ${m.cost.length} of 3`}>{m.cost}</span>
            </span>
            <span className="mt-1 block text-[13px] text-muted">{m.hint}</span>
          </label>
        ))}
      </div>
      <div className="flex items-center justify-end gap-3">
        {r.message && <p className={`text-[13px] ${r.ok ? "text-accent" : "text-red-700"}`}>{r.message}</p>}
        <button className="btn-primary" disabled={pending || value === current}>{pending ? "Saving…" : "Save"}</button>
      </div>
    </form>
  );
}

/** Deleting the business: hidden behind a button, then the owner types its name to confirm. */
export function DeleteBusinessForm({ name, remove }: { name: string; remove: Action }) {
  const [r, action, pending] = useActionState(remove, {});
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  if (!open)
    return (
      <button type="button" className="btn-ghost border border-line text-bad" onClick={() => setOpen(true)}>
        Delete this business…
      </button>
    );
  return (
    <form onSubmit={keepTyped(action)} className="grid gap-3">
      <p className="text-sm">
        This deletes <b className="font-semibold">{name}</b> and everything in it — records, pages, files and history — for everyone, and stops its Tailor Waves plan. It can’t be undone. Download everything first (Data, above) if you may want it.
      </p>
      <label className="block">
        <span className="label">Type the business name to confirm</span>
        <input name="confirm" className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" placeholder={name} />
      </label>
      {r.message && <p className={`text-sm ${r.ok ? "text-accent" : "text-bad"}`} role="status">{r.message}</p>}
      <div className="flex gap-2">
        <button className="btn bg-bad text-on-accent hover:opacity-90" disabled={pending || typed.trim() !== name.trim()}>{pending ? "Deleting…" : "Delete forever"}</button>
        <button type="button" className="btn-ghost" onClick={() => { setOpen(false); setTyped(""); }}>Keep it</button>
      </div>
    </form>
  );
}

const ACCOUNT_PHRASE = "delete my account";

/** Deleting your own sign-in: only once you own no businesses (they'd be left without an owner). */
export function DeleteAccountForm({ remove }: { remove: Action }) {
  const [r, action, pending] = useActionState(remove, {});
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  if (!open)
    return (
      <div className="border-t border-line px-4 py-2">
        <button type="button" className="btn-ghost px-3 py-1.5 text-sm text-bad" onClick={() => setOpen(true)}>
          Delete my account…
        </button>
      </div>
    );
  return (
    <form onSubmit={keepTyped(action)} className="grid gap-3 border-t border-line p-4">
      <p className="text-sm">
        This deletes your sign-in and removes you from every business you’re part of. Businesses you own must be deleted first. Records you made stay with their business.
      </p>
      <label className="block">
        <span className="label">Type “{ACCOUNT_PHRASE}” to confirm</span>
        <input name="confirm" className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </label>
      {r.message && <p className={`text-sm ${r.ok ? "text-accent" : "text-bad"}`} role="status">{r.message}</p>}
      <div className="flex gap-2">
        <button className="btn bg-bad text-on-accent hover:opacity-90" disabled={pending || typed.trim().toLowerCase() !== ACCOUNT_PHRASE}>{pending ? "Deleting…" : "Delete my account"}</button>
        <button type="button" className="btn-ghost" onClick={() => { setOpen(false); setTyped(""); }}>Keep it</button>
      </div>
    </form>
  );
}
