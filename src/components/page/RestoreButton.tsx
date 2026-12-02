"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

/** Restores a page version (or undoes a change) after an inline confirm, then shows the result. */
export function RestoreButton({ label, action, question = "Put this page back the way it was before this change? You can undo it afterwards." }: { label: string; action: () => Promise<{ ok: boolean; message: string }>; question?: string }) {
  const [pending, start] = useTransition();
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const router = useRouter();
  const run = () =>
    start(async () => {
      const r = await action();
      setAsking(false);
      setResult(r);
      if (r.ok) router.refresh();
    });
  if (asking)
    return (
      <div className="flex flex-wrap items-center justify-end gap-2" role="alertdialog" aria-label={question}>
        <span className="text-xs text-muted">{question}</span>
        <button type="button" className="btn-primary px-3 py-1.5" disabled={pending} onClick={run} autoFocus>
          {pending ? "Working…" : "Yes"}
        </button>
        <button type="button" className="btn-ghost px-3 py-1.5" disabled={pending} onClick={() => setAsking(false)}>
          Cancel
        </button>
      </div>
    );
  return (
    <div className="flex items-center gap-3">
      {result && <span className={`text-xs ${result.ok ? "text-accent" : "text-bad"}`}>{result.message}</span>}
      <button type="button" className="btn-ghost px-3 py-1.5" disabled={pending} onClick={() => { setResult(null); setAsking(true); }}>
        {label}
      </button>
    </div>
  );
}
