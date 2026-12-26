"use client";

import { useState, useTransition } from "react";
import { reassess, runCheck } from "./actions";

/** Check every business now (the nightly run only happens on the live app). */
export function RunCheck() {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const go = () =>
    start(async () => {
      setNote(null);
      const r = await runCheck();
      if (!r.ok) return setNote(r.error);
      const parts = [`Checked ${r.checked} ${r.checked === 1 ? "business" : "businesses"}`];
      if (r.remaining > 0) parts.push(`${r.remaining} left for the next run`);
      if (r.failed) parts.push(`${r.failed} couldn’t be checked`);
      if (r.assessed) parts.push(`${r.assessed} assessed again`);
      setNote(parts.join(", ") + ".");
    });
  return (
    <span className="inline-flex items-center gap-3">
      {note && <span className="text-xs text-muted" role="status">{note}</span>}
      <button type="button" onClick={go} disabled={pending} className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-on-accent hover:bg-accent-hover disabled:opacity-60">
        {pending ? "Checking…" : "Run check now"}
      </button>
    </span>
  );
}

/** Ask the AI again about one business's findings. */
export function Reassess({ businessId }: { businessId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const go = () =>
    start(async () => {
      setError(null);
      const r = await reassess(businessId);
      if (!r.ok) setError(r.error);
      else if (r.by === "rules") setError("The AI didn’t answer, so the built-in explanation is shown.");
    });
  return (
    <span className="inline-flex items-center gap-2">
      {error && <span className="text-xs text-bad">{error}</span>}
      <button type="button" onClick={go} disabled={pending} className="rounded-md border border-line bg-card px-2.5 py-1 text-xs font-medium text-ink hover:bg-ground disabled:opacity-60">
        {pending ? "Assessing…" : "Assess again"}
      </button>
    </span>
  );
}
