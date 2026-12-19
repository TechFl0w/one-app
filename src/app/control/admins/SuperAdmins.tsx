"use client";

import { useState, useTransition } from "react";
import { Dialog } from "@/components/edit/Dialog";
import type { SuperAdminRow } from "@/server/control";
import { addSuperAdminAction, removeSuperAdminAction } from "./actions";

/** The list, "+ Add super admin" and Remove (not for yourself, not for emails set on the server). */
export function SuperAdmins({ admins }: { admins: SuperAdminRow[] }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ id: string; label: string } | null>(null);
  const [pending, start] = useTransition();

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    start(async () => {
      const r = await addSuperAdminAction(email);
      if (!r.ok) return setFormError(r.error ?? "Couldn’t add them.");
      setOpen(false);
      setEmail("");
      setNotice(`${r.email} is now a super admin. They see it the next time they open a page.`);
    });
  };

  return (
    <section className="card">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold">People</h2>
        <button type="button" className="btn-primary px-3 py-1.5 text-sm" onClick={() => setOpen(true)}>+ Add super admin</button>
      </div>
      {notice && <p role="status" className="border-b border-line bg-accent-tint px-4 py-2.5 text-sm text-accent">{notice}</p>}
      <ul className="divide-y divide-line-soft">
        {admins.map((a) => {
          const label = a.name ?? a.email ?? a.userId ?? "Someone";
          return (
            <li key={a.userId ?? a.email} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {label}
                  {a.you && <span className="ml-1.5 text-[13px] font-normal text-muted">(you)</span>}
                </p>
                {a.name && a.email && <p className="truncate text-[13px] text-muted">{a.email}</p>}
              </div>
              {a.source === "server" ? (
                <span className="text-[13px] text-muted" title="Set in PLATFORM_ADMIN_EMAILS on the server (Vercel)">Set on the server</span>
              ) : a.you ? (
                <span className="text-[13px] text-muted">You</span>
              ) : (
                <button type="button" className="btn-ghost px-2.5 py-1 text-[13px] text-bad" disabled={pending} onClick={() => a.userId && setRemoving({ id: a.userId, label })}>
                  Remove
                </button>
              )}
            </li>
          );
        })}
        {!admins.length && <li className="px-4 py-6 text-center text-sm text-muted">No super admins yet.</li>}
      </ul>
      {error && <p role="alert" className="border-t border-line px-4 py-2.5 text-sm text-bad">{error}</p>}

      <Dialog open={open} onClose={() => setOpen(false)} title="Add super admin" size="sm">
        <form onSubmit={add} className="space-y-4">
          <div>
            <label className="label" htmlFor="sa-email">Their email</label>
            <input id="sa-email" className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
            <p className="mt-1.5 text-xs text-muted">They need a Tailor Waves account with this email first. Super admins see every shop’s setup here and the platform settings in every shop they’re part of.</p>
          </div>
          {formError && <p role="alert" className="text-sm text-bad">{formError}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary px-3 py-1.5 text-sm" disabled={pending}>{pending ? "Adding…" : "Add"}</button>
          </div>
        </form>
      </Dialog>

      <Dialog open={!!removing} onClose={() => setRemoving(null)} title="Remove super admin?" size="sm">
        <p className="text-sm">{removing?.label} won’t see the control center or the platform settings anymore. Their own shops aren’t affected.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setRemoving(null)}>Keep</button>
          <button
            type="button"
            className="btn-primary bg-bad px-3 py-1.5 text-sm"
            disabled={pending}
            onClick={() => {
              const r = removing;
              setRemoving(null);
              if (r)
                start(async () => {
                  setError(null);
                  setNotice(null);
                  const res = await removeSuperAdminAction(r.id);
                  if (!res.ok) setError(res.error ?? "Couldn’t remove them.");
                });
            }}
          >
            Remove
          </button>
        </div>
      </Dialog>
    </section>
  );
}
