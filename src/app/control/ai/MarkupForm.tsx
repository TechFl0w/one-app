"use client";

import { useActionState, useState } from "react";
import { saveMarkup, type MarkupFormState } from "./actions";

const Note = ({ state }: { state: MarkupFormState }) =>
  state.message ? <span role="status" className={`text-[13px] ${state.ok ? "text-accent" : "text-red-700"}`}>{state.message}</span> : null;

/**
 * One markup: for all shops (no businessId) or for one shop. "Clear" drops the shop's own markup,
 * or the one for all shops, so the next one down applies.
 */
export function MarkupForm({ businessId, current, canClear, compact }: { businessId?: string; current: number; canClear: boolean; compact?: boolean }) {
  const [state, action, pending] = useActionState(saveMarkup, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      {businessId && <input type="hidden" name="businessId" value={businessId} />}
      <label className="flex items-center gap-1 text-sm">
        <input name="markup" inputMode="decimal" className={`input num ${compact ? "w-16 py-1" : "w-20"}`} defaultValue={String(current)} aria-label={businessId ? "This shop’s markup" : "Markup for all shops"} required />
        <span className="text-muted">×</span>
      </label>
      <button className={`btn-primary text-sm ${compact ? "px-2 py-1" : "px-3 py-1.5"}`} disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      {canClear && (
        <button name="clear" value="1" formNoValidate className={`btn-ghost border border-line text-sm ${compact ? "px-2 py-1" : "px-3 py-1.5"}`} disabled={pending}>
          {businessId ? "Use the default" : "Reset"}
        </button>
      )}
      <Note state={state} />
    </form>
  );
}

/** Sets a markup for a shop picked from the list (shops with no use this month aren't in the table). */
export function ShopMarkupPicker({ shops, fallback }: { shops: { id: string; name: string; markup: number | null }[]; fallback: number }) {
  const [id, setId] = useState("");
  const shop = shops.find((s) => s.id === id);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <select className="input w-64" value={id} onChange={(e) => setId(e.target.value)} aria-label="Shop">
        <option value="">Pick a shop…</option>
        {shops.map((s) => (
          <option key={s.id} value={s.id}>{s.name}{s.markup !== null ? ` (${s.markup}×)` : ""}</option>
        ))}
      </select>
      {shop && <MarkupForm key={shop.id} businessId={shop.id} current={shop.markup ?? fallback} canClear={shop.markup !== null} />}
    </div>
  );
}
