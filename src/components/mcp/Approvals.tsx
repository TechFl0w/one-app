"use client";

import { useState, useTransition } from "react";
import { ShieldCheck } from "lucide-react";

export interface ApprovalRow {
  id: string;
  items: string[];
  created_at: string;
}

/** Risky actions an AI app asked for; nothing happens until the owner approves. */
export function Approvals({ rows, resolve }: { rows: ApprovalRow[]; resolve: (id: string, approve: boolean) => Promise<{ ok: boolean; message?: string }> }) {
  const [done, setDone] = useState<Record<string, string>>({});
  const [busy, start] = useTransition();
  const act = (id: string, approve: boolean) =>
    start(async () => {
      const r = await resolve(id, approve);
      setDone((d) => ({ ...d, [id]: r.ok ? (approve ? (r.message ?? "Done.") : "Declined.") : `Couldn’t do it: ${r.message}` }));
    });

  if (!rows.length)
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line p-10 text-center text-sm text-muted">
        <ShieldCheck className="h-5 w-5 text-faint" />
        Nothing waiting for you.
      </div>
    );
  const open = rows.filter((r) => !done[r.id]);
  const approveAll = () =>
    start(async () => {
      for (const r of open) {
        const res = await resolve(r.id, true);
        setDone((d) => ({ ...d, [r.id]: res.ok ? (res.message ?? "Done.") : `Couldn’t do it: ${res.message}` }));
        if (!res.ok) break;
      }
    });
  return (
    <div className="space-y-4">
    {open.length > 1 && (
      <div className="card flex flex-wrap items-center justify-between gap-3 bg-accent-tint p-4">
        <div>
          <p className="text-sm font-semibold"><span className="num">{open.length}</span> things are waiting</p>
          <p className="text-[13px] text-muted">Read them below, then approve them all at once — or one by one.</p>
        </div>
        <button type="button" className="btn-primary" disabled={busy} onClick={approveAll}>
          Approve all
        </button>
      </div>
    )}
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.id} className="card space-y-3 p-4">
          <p className="text-xs text-muted">Your assistant asked {new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(r.created_at))}</p>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {r.items.map((i, n) => <li key={n} className="whitespace-pre-line">{i}</li>)}
          </ul>
          {done[r.id] ? (
            <p className="text-sm text-muted">{done[r.id]}</p>
          ) : (
            <div className="flex gap-2">
              <button type="button" className="btn-primary" disabled={busy} onClick={() => act(r.id, true)}>Approve</button>
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => act(r.id, false)}>Decline</button>
            </div>
          )}
        </li>
      ))}
    </ul>
    </div>
  );
}
