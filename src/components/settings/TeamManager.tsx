"use client";

import { useState, useTransition } from "react";
import { Copy } from "lucide-react";
import { Dialog } from "@/components/edit/Dialog";
import { Select } from "@/components/ui/Select";
import { ROLE_HINT, ROLE_LABEL, type TeamRole } from "@/engine/teamAccess";
import type { Team, TeamInviteResult } from "@/server/team";

type Done = { ok: boolean; error?: string };
const ROLE_OPTIONS = (["admin", "staff"] as const).map((r) => ({ value: r, label: ROLE_LABEL[r], hint: ROLE_HINT[r] }));
const BADGE = "inline-flex items-center rounded px-1.5 text-xs font-medium leading-[18px] whitespace-nowrap";
const ROLE_TONE = { owner: "bg-accent-tint text-accent", admin: "bg-line-soft text-ink", staff: "bg-line-soft text-muted" } as const;
const day = (iso: string) => new Date(iso).toLocaleDateString("en", { day: "numeric", month: "short" });

/** Settings › Team: the people on the shop, open invites, and (for the owner) "+ Invite someone". */
export function TeamManager({
  team,
  invite,
  cancel,
  changeRole,
  remove,
}: {
  team: Team;
  invite: (form: { email: string; name?: string; role: string }) => Promise<TeamInviteResult>;
  cancel: (inviteId: string) => Promise<Done>;
  changeRole: (memberId: string, role: string) => Promise<Done>;
  remove: (memberId: string) => Promise<Done>;
}) {
  const owner = team.myRole === "owner";
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<TeamRole>("staff");
  const [formError, setFormError] = useState<string | null>(null);
  const [result, setResult] = useState<Extract<TeamInviteResult, { ok: true }> | null>(null);
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; label: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const close = () => {
    setOpen(false);
    setResult(null);
    setFormError(null);
    setCopied(false);
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    start(async () => {
      const r = await invite({ email, name, role });
      if (!r.ok) return setFormError(r.error);
      setResult(r);
      setEmail("");
      setName("");
    });
  };
  const run = (p: Promise<Done>) =>
    start(async () => {
      setError(null);
      const r = await p;
      if (!r.ok) setError(r.error ?? "That didn’t work. Try again.");
    });

  return (
    <div className="space-y-5">
      <section className="card">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold">People</h2>
          {owner && (
            <button type="button" className="btn-primary px-3 py-1.5 text-sm" onClick={() => setOpen(true)}>
              + Invite someone
            </button>
          )}
        </div>
        <ul className="divide-y divide-line-soft">
          {team.members.map((m) => {
            const label = m.name ?? m.email ?? "Someone";
            // Whoever created the shop always stays an admin, so their access isn't editable here.
            const editable = owner && !m.you && m.role !== "owner" && !m.creator;
            return (
              <li key={m.userId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {label}
                    {m.you && <span className="ml-1.5 text-[13px] font-normal text-muted">(you)</span>}
                    {m.creator && <span className="ml-1.5 text-[13px] font-normal text-muted">· created this shop</span>}
                  </p>
                  {m.name && m.email && <p className="truncate text-[13px] text-muted">{m.email}</p>}
                </div>
                {editable ? (
                  <>
                    <div className="w-36">
                      <Select size="sm" ariaLabel={`Role for ${label}`} value={m.role} options={ROLE_OPTIONS} onChange={(v) => typeof v === "string" && v !== m.role && run(changeRole(m.userId, v))} />
                    </div>
                    <button type="button" className="btn-ghost px-2.5 py-1 text-[13px] text-bad" disabled={pending} onClick={() => setRemoving({ id: m.userId, label })}>
                      Remove
                    </button>
                  </>
                ) : (
                  <span className={`${BADGE} ${ROLE_TONE[m.role]}`}>{ROLE_LABEL[m.role]}</span>
                )}
              </li>
            );
          })}
        </ul>
        {error && <p role="alert" className="border-t border-line px-4 py-2.5 text-sm text-bad">{error}</p>}
        {!owner && <p className="border-t border-line px-4 py-2.5 text-[13px] text-muted">Only the shop’s owner can invite people or change their access.</p>}
      </section>

      {owner && team.invites.length > 0 && (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Invited</h2>
          <ul className="divide-y divide-line-soft">
            {team.invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{i.name ?? i.email}</p>
                  <p className="truncate text-[13px] text-muted">
                    {i.name ? `${i.email} · ` : ""}
                    {i.state === "expired" ? "Link expired" : i.state === "not_sent" ? "Email didn’t go out" : `Link works until ${day(i.expiresAt)}`}
                  </p>
                </div>
                <span className={`${BADGE} ${ROLE_TONE[i.role]}`}>{ROLE_LABEL[i.role]}</span>
                <button type="button" className="btn-ghost px-2.5 py-1 text-[13px]" disabled={pending} onClick={() => run(cancel(i.id))}>
                  Cancel invite
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card p-4 text-[13px] text-muted">
        <dl className="space-y-1.5">
          {(["owner", "admin", "staff"] as const).map((r) => (
            <div key={r} className="flex gap-2">
              <dt className="w-14 shrink-0 font-medium text-ink">{ROLE_LABEL[r]}</dt>
              <dd>{ROLE_HINT[r]}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Dialog open={open} onClose={close} title="Invite someone">
        {result ? (
          <div className="space-y-3 text-sm">
            <p className="font-medium">{result.sent ? `Invite sent to ${result.email}.` : `Invite made for ${result.email}, but the email didn’t go out.`}</p>
            {!result.sent && result.reason && <p className="text-warn">{result.reason}</p>}
            <p className="text-muted">They open the link, sign in with that email (no password) and join. You can also send them the link yourself; it only works for their email.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-ghost border border-line px-3 py-1.5" onClick={() => navigator.clipboard.writeText(result.link).then(() => setCopied(true))}>
                <Copy className="mr-1.5 inline h-3.5 w-3.5" />
                {copied ? "Copied" : "Copy link"}
              </button>
              <button type="button" className="btn-primary px-3 py-1.5" onClick={close}>Done</button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="label" htmlFor="team-email">Email</label>
              <input id="team-email" className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
            </div>
            <div>
              <label className="label" htmlFor="team-name">Name (optional)</label>
              <input id="team-name" className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <span className="label" id="team-role">Role</span>
              <Select ariaLabel="Role" value={role} options={ROLE_OPTIONS} onChange={(v) => isRole(v) && setRole(v)} />
              <p className="mt-1.5 text-xs text-muted">{ROLE_HINT[role]}</p>
            </div>
            {formError && <p role="alert" className="text-sm text-bad">{formError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={close}>Cancel</button>
              <button type="submit" className="btn-primary px-3 py-1.5 text-sm" disabled={pending}>{pending ? "Sending…" : "Send invite"}</button>
            </div>
          </form>
        )}
      </Dialog>

      <Dialog open={!!removing} onClose={() => setRemoving(null)} title="Remove from the team?" size="sm">
        <p className="text-sm">{removing?.label} won’t be able to open this shop anymore. You can invite them again later.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setRemoving(null)}>Keep</button>
          <button
            type="button"
            className="btn-primary bg-bad px-3 py-1.5 text-sm"
            disabled={pending}
            onClick={() => {
              const r = removing;
              setRemoving(null);
              if (r) run(remove(r.id));
            }}
          >
            Remove
          </button>
        </div>
      </Dialog>
    </div>
  );
}

const isRole = (v: unknown): v is TeamRole => v === "admin" || v === "staff";
