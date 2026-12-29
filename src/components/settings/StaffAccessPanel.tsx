"use client";

import { useState, useTransition } from "react";
import { EyeOff, Loader2, ShieldCheck } from "lucide-react";
import { Dialog } from "@/components/edit/Dialog";
import { Select } from "@/components/ui/Select";
import { toast } from "@/components/ui/ClickFeedback";
import { STAFF_ACCESS, STAFF_ACCESS_HINT, STAFF_ACCESS_LABEL, type StaffAccess, type StaffAccessSummary, type StaffAccessTable } from "@/engine/staffAccess";

type Change = { tableId: string; access?: StaffAccess; fields?: Record<string, boolean> };
type Done = { ok: boolean; error?: string };

const OPTIONS = STAFF_ACCESS.map((a) => ({ value: a, label: STAFF_ACCESS_LABEL[a], hint: STAFF_ACCESS_HINT[a] }));
const isAccess = (v: unknown): v is StaffAccess => typeof v === "string" && (STAFF_ACCESS as readonly string[]).includes(v);
const list = (items: string[]) => (items.length <= 2 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/**
 * Settings › Team › What staff can see (owners and admins). One row per part of the business:
 * what staff can do with it, and which details are kept from them. Pay, costs and books are
 * suggested; one press applies them all.
 */
export function StaffAccessPanel({ data, save }: { data: StaffAccessSummary; save: (changes: Change[]) => Promise<Done> }) {
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<StaffAccessTable | null>(null);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  const run = (key: string, changes: Change[], done: string) => {
    setBusy(key);
    setError(null);
    start(async () => {
      const r = await save(changes);
      setBusy(null);
      if (!r.ok) {
        setError(r.error ?? "That didn’t save. Try again.");
        toast("That didn’t save", "bad");
        return;
      }
      toast(done);
      setEditing(null);
    });
  };

  const { suggested } = data;
  const suggestions = [...suggested.tables.map((t) => t.label), ...suggested.fields.map((f) => `${f.label} (${f.tableLabel})`)];
  const applySuggested = () => {
    const byTable = new Map<string, Change>();
    for (const t of suggested.tables) byTable.set(t.id, { tableId: t.id, access: "hidden" });
    for (const f of suggested.fields) {
      const c = byTable.get(f.table) ?? { tableId: f.table };
      c.fields = { ...c.fields, [f.field]: true };
      byTable.set(f.table, c);
    }
    run("suggested", [...byTable.values()], "Kept from staff");
  };

  const openFields = (t: StaffAccessTable) => {
    setPicked(Object.fromEntries(t.fields.map((f) => [f.id, f.hidden])));
    setEditing(t);
  };

  return (
    <section className="card" aria-labelledby="staff-access-title">
      <div className="border-b border-line px-4 py-3">
        <h2 id="staff-access-title" className="flex items-center gap-2 text-sm font-semibold">
          <ShieldCheck className="h-4 w-4 text-accent" /> What staff can see
        </h2>
        <p className="mt-1 text-[13px] text-muted">Owners and admins always see everything. Staff see only what you allow here, everywhere in the app: pages, search, exports and the assistant.</p>
      </div>

      {suggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-accent-tint/40 px-4 py-3">
          <p className="min-w-0 flex-1 text-sm">
            <span className="font-medium">Suggested to keep from staff:</span> {list(suggestions)}.
          </p>
          <button type="button" className="btn-primary cursor-pointer px-3 py-1.5 text-sm" disabled={pending} onClick={applySuggested}>
            {busy === "suggested" ? <Loader2 className="mr-1.5 inline h-3.5 w-3.5 animate-spin" /> : <EyeOff className="mr-1.5 inline h-3.5 w-3.5" />}
            Keep these from staff
          </button>
        </div>
      )}

      {data.tables.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted">Nothing set up yet.</p>
      ) : (
        <ul className="divide-y divide-line-soft">
          {data.tables.map((t) => {
            const kept = [...t.fields.filter((f) => f.hidden || f.follows).map((f) => f.label), ...t.alsoHidden];
            return (
              <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{t.label}</p>
                  <p className="truncate text-[13px] text-muted">
                    {t.access === "hidden" ? "Staff don’t see this." : kept.length ? `Kept from staff: ${list(kept)}` : "Staff see every detail."}
                  </p>
                </div>
                {t.access !== "hidden" && t.fields.length > 0 && (
                  <button type="button" className="btn-ghost cursor-pointer px-2.5 py-1 text-[13px]" disabled={pending} onClick={() => openFields(t)}>
                    Choose details
                  </button>
                )}
                <div className="flex w-44 items-center gap-1.5">
                  {busy === t.id && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted" aria-label="Saving" />}
                  <Select
                    size="sm"
                    ariaLabel={`What staff can do with ${t.label}`}
                    value={t.access}
                    options={OPTIONS}
                    onChange={(v) => isAccess(v) && v !== t.access && run(t.id, [{ tableId: t.id, access: v }], `${t.label}: ${STAFF_ACCESS_LABEL[v].toLowerCase()}`)}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {error && <p role="alert" className="border-t border-line px-4 py-2.5 text-sm text-bad">{error}</p>}

      <Dialog open={!!editing} onClose={() => setEditing(null)} title={editing ? `${editing.label}: details kept from staff` : ""}>
        {editing && (
          <div className="space-y-4">
            <p className="text-sm text-muted">Ticked details never reach staff. Anything worked out from them (totals, links) is kept from staff too.</p>
            <ul className="max-h-[50vh] space-y-1 overflow-y-auto">
              {editing.fields.map((f) => (
                <li key={f.id}>
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-[6px] px-2 py-1.5 text-sm hover:bg-line-soft">
                    <input type="checkbox" className="h-4 w-4 cursor-pointer accent-[var(--accent)]" checked={!!picked[f.id]} onChange={(e) => setPicked((p) => ({ ...p, [f.id]: e.target.checked }))} />
                    <span className="flex-1">{f.label}</span>
                    {f.follows && !picked[f.id] && <span className="text-xs text-muted">kept by what it comes from</span>}
                  </label>
                </li>
              ))}
            </ul>
            {editing.alsoHidden.length > 0 && <p className="text-[13px] text-muted">Also kept from staff because of what they come from: {list(editing.alsoHidden)}.</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost cursor-pointer px-3 py-1.5 text-sm" onClick={() => setEditing(null)}>Cancel</button>
              <button
                type="button"
                className="btn-primary cursor-pointer px-3 py-1.5 text-sm"
                disabled={pending}
                onClick={() => {
                  const fields = Object.fromEntries(editing.fields.filter((f) => !!picked[f.id] !== f.hidden).map((f) => [f.id, !!picked[f.id]]));
                  if (!Object.keys(fields).length) return setEditing(null);
                  run(editing.id, [{ tableId: editing.id, fields }], "Saved");
                }}
              >
                {busy === editing.id ? <Loader2 className="mr-1.5 inline h-3.5 w-3.5 animate-spin" /> : null}
                {busy === editing.id ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        )}
      </Dialog>
    </section>
  );
}
