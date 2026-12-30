"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, LogIn, LogOut } from "lucide-react";
import { useSandbox } from "@/components/sandbox/SandboxProvider";
import { Select } from "@/components/ui/Select";
import type { ClockRow } from "@/engine/timeClock";
import { clockInValues, clockOutValues, workedText, type ClockSpec } from "@/engine/timeClock";

type Ids = { person: string; start: string; end: string; job?: string };

/**
 * The punch clock: everyone who works here, in or out, with one tap to switch. Clocking in can
 * pick the job they start on. Made for a phone in a pocket or a tablet on the shop wall.
 */
export function ClockBlock({ table, rows, jobs, fields, jobLabel, peopleLabel, timezone }: { table: string; rows: ClockRow[]; jobs: { id: string; label: string }[]; fields: Ids; jobLabel?: string; peopleLabel: string; timezone: string }) {
  const sandbox = useSandbox();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  // The "on the clock for" times tick along without a reload.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  const spec = { person: { id: fields.person }, start: { id: fields.start }, end: { id: fields.end }, ...(fields.job ? { job: { id: fields.job } } : {}) } as unknown as ClockSpec;
  const time = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone, hour: "numeric", minute: "2-digit" }).format(new Date(iso));

  if (!rows.length) return <p className="m-3 rounded-lg border border-dashed border-line px-4 py-5 text-center text-sm text-muted">Add the people who work here under {peopleLabel} and they show up here to clock in.</p>;

  const run = async (row: ClockRow) => {
    if (!sandbox) return;
    setBusy(row.id);
    setError(null);
    const at = new Date();
    const r = row.open
      ? await sandbox.bridge.update(table, row.open.entryId, clockOutValues(spec, at))
      : await sandbox.bridge.create(table, clockInValues(spec, row.id, at, picked[row.id] || undefined));
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setPicked((p) => ({ ...p, [row.id]: "" }));
    router.refresh();
  };

  const inNow = rows.filter((r) => r.open).length;
  return (
    <div className="flex flex-col gap-2 p-3">
      <p className="flex items-center gap-1.5 px-1 text-xs text-muted">
        <Clock className="h-3.5 w-3.5" aria-hidden /> {inNow ? `${inNow} of ${rows.length} on the clock` : "Nobody on the clock"}
      </p>
      <ul className="flex flex-col divide-y divide-line-soft rounded-lg border border-line">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${row.open ? "bg-emerald-500" : "bg-line"}`} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{row.label}</p>
              <p className="truncate text-xs text-muted">
                {row.open ? `In since ${time(row.open.since)} · ${workedText(row.open.since, now)}${row.open.job ? ` · ${row.open.job.label}` : ""}` : "Out"}
              </p>
            </div>
            {!row.open && fields.job && jobs.length > 0 && (
              <Select
                size="sm"
                className="w-full sm:w-56"
                ariaLabel={`${jobLabel ?? "Job"} for ${row.label}`}
                placeholder={`${jobLabel ?? "Job"} (optional)`}
                searchable={jobs.length > 8}
                value={picked[row.id] ?? ""}
                onChange={(v) => setPicked((p) => ({ ...p, [row.id]: String(v) }))}
                options={jobs.map((j) => ({ value: j.id, label: j.label }))}
              />
            )}
            <button
              type="button"
              disabled={!sandbox || busy !== null}
              onClick={() => void run(row)}
              className={`inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg px-4 sm:w-auto text-sm font-medium transition-colors disabled:opacity-60 ${row.open ? "border border-line bg-card text-ink hover:bg-ground" : "bg-accent text-on-accent hover:bg-accent-hover"}`}
            >
              {row.open ? <LogOut className="h-4 w-4" aria-hidden /> : <LogIn className="h-4 w-4" aria-hidden />}
              {busy === row.id ? "…" : row.open ? "Clock out" : "Clock in"}
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="text-xs text-red-700">{error}</p>}
    </div>
  );
}
