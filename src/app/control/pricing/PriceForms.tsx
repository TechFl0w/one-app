"use client";

import { useActionState } from "react";
import { changePrice, setUpPrices, type PriceFormState } from "./actions";

const Note = ({ state }: { state: PriceFormState }) =>
  state.message ? <p className={`text-[13px] ${state.ok ? "text-accent" : "text-red-700"}`}>{state.message}</p> : null;

/** One price: type the new monthly amount, choose whether current subscribers move too, save. */
export function PriceForm({ lookupKey, currentAmount, hasSubscribersOption, disabled }: { lookupKey: string; currentAmount: string; hasSubscribersOption: boolean; disabled: boolean }) {
  const [state, action, pending] = useActionState(changePrice, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="lookupKey" value={lookupKey} />
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-sm">
          <span className="text-muted">$</span>
          <input name="amount" inputMode="decimal" className="input num w-28" defaultValue={currentAmount} aria-label="Monthly price in CAD" required disabled={disabled} />
          <span className="text-muted">CAD / month</span>
        </label>
        <button className="btn-primary px-3 py-1.5 text-sm" disabled={disabled || pending}>{pending ? "Saving…" : "Save price"}</button>
      </div>
      {hasSubscribersOption && (
        <label className="flex items-center gap-2 text-[13px] text-muted">
          <input type="checkbox" name="moveCurrent" disabled={disabled} />
          Also move current subscribers to the new price, from their next bill
        </label>
      )}
      <Note state={state} />
    </form>
  );
}

export function SetUpPrices({ disabled }: { disabled: boolean }) {
  const [state, action, pending] = useActionState(setUpPrices, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <button className="btn-primary px-3 py-1.5 text-sm" disabled={disabled || pending}>{pending ? "Setting up…" : "Set up missing prices"}</button>
      <Note state={state} />
    </form>
  );
}
