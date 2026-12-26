"use client";

import { keepTyped } from "@/lib/keepTyped";
import { useActionState } from "react";
import type { FormResult } from "@/app/b/[businessId]/settings-actions";

type Action = (prev: FormResult, form: FormData) => Promise<FormResult>;
type Item = { id: string; name: string; url?: string };

/**
 * Settings › Online booking: booking on another site (Jane App, Calendly…). One link for the whole
 * website, and, folded away, a link for each service or team member that has its own booking page.
 */
export function BookingLinksForm({ bookingUrl, services, team, save }: { bookingUrl?: string; services: Item[]; team: Item[]; save: Action }) {
  const [r, action, pending] = useActionState(save, {});
  const own = [...services, ...team].some((x) => x.url);
  const rows = (title: string, items: Item[]) =>
    items.length > 0 && (
      <div>
        <p className="mb-1.5 text-xs font-medium text-muted">{title}</p>
        <div className="space-y-2">
          {items.map((x) => (
            <label key={x.id} className="grid items-center gap-1 sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)] sm:gap-3">
              <span className="truncate text-sm">{x.name}</span>
              <input type="hidden" name={`name:${x.id}`} value={x.name} />
              <input name={`link:${x.id}`} type="text" inputMode="url" autoComplete="url" spellCheck={false} defaultValue={x.url ?? ""} placeholder="https://yourclinic.janeapp.com/#/staff_member/1" className="input" aria-label={`Booking link for ${x.name}`} />
            </label>
          ))}
        </div>
      </div>
    );
  return (
    <form onSubmit={keepTyped(action)} className="card">
      <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Booking on another site</h2>
      <div className="space-y-4 p-5">
        <div>
          <label className="label" htmlFor="booking_url">Booking link</label>
          <input id="booking_url" name="booking_url" type="text" inputMode="url" autoComplete="url" spellCheck={false} className="input" defaultValue={bookingUrl ?? ""} placeholder="https://yourclinic.janeapp.com" />
          <p className="mt-1.5 text-xs text-muted">Use another booking site, like Jane App? Paste your booking page here. Every Book button on your website opens it in a new tab. Leave it empty to use online booking here.</p>
        </div>
        {(services.length > 0 || team.length > 0) && (
          <details className="rounded-md border border-line px-3 py-2.5" open={own}>
            <summary className="cursor-pointer text-sm font-medium">Links for single services and team members <span className="font-normal text-muted">(optional)</span></summary>
            <p className="mt-1 text-xs text-muted">A service or person with their own booking page: their card on your website opens it. Empty ones use the booking link above.</p>
            <div className="mt-3 space-y-4">
              {rows("Services", services)}
              {rows("Team", team)}
            </div>
          </details>
        )}
      </div>
      <div className="flex items-center justify-end gap-3 border-t border-line px-4 py-3">
        {r.message && <p className={`text-[13px] ${r.ok ? "text-accent" : "text-red-700"}`} role="status">{r.message}</p>}
        <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      </div>
    </form>
  );
}
