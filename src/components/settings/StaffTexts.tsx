"use client";

import { useMemo, useState, useTransition } from "react";
import { Copy, Mail, MessageSquare, QrCode } from "lucide-react";
import { Dialog } from "@/components/edit/Dialog";
import { MAX_STAFF_TEXT, STATUS_LABEL, shopLabel, type StaffPhoneStatus } from "@/engine/staffTexts";
import type { StaffTexts as Data } from "@/server/staffTexts";

type Done = { ok: boolean; error?: string };
type SendResult = { ok: true; sent: number; failed: number; captured: number; waiting: number; stopped: number } | { ok: false; error: string };

const BADGE = "inline-flex items-center rounded px-1.5 text-xs font-medium leading-[18px] whitespace-nowrap";
const TONE: Record<StaffPhoneStatus, string> = { active: "bg-accent-tint text-accent", invited: "bg-line-soft text-ink", opted_out: "bg-line-soft text-muted" };
const when = (iso: string) => new Date(iso).toLocaleString("en", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const nice = (e164: string) => (/^\+1\d{10}$/.test(e164) ? `(${e164.slice(2, 5)}) ${e164.slice(5, 8)}-${e164.slice(8)}` : e164);
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

/**
 * Settings › Team › Staff texts (owner and admins): the shop's sign-up link (people sign up
 * themselves and agree to texts there), the people who signed up, and "Text staff" (pick everyone
 * or a few, write, send).
 */
export function StaffTexts({
  data,
  shopName,
  teamEmails = [],
  newLink,
  remove,
  send,
}: {
  data: Data;
  shopName: string;
  /** Emails of the other people on the team (Tailor Waves users), for "Email it to your team". */
  teamEmails?: string[];
  newLink: () => Promise<Done>;
  remove: (phoneId: string) => Promise<Done>;
  send: (input: { to: "all" | string[]; body: string }) => Promise<SendResult>;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Sign-up link
  const [showQr, setShowQr] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [copied, setCopied] = useState(false);
  // Opens the owner's own email app with the link ready (team members in Bcc); nothing is sent from here.
  const mailto = data.signupUrl
    ? `mailto:?${teamEmails.length ? `bcc=${encodeURIComponent(teamEmails.join(","))}&` : ""}subject=${encodeURIComponent(`Work texts from ${shopLabel(shopName)}`)}&body=${encodeURIComponent(`Hi team,\n\nWe're starting work texts for shift changes, closures and team updates. If you'd like them, sign up with your mobile number here (it takes a minute):\n\n${data.signupUrl}\n\nYou can reply STOP to any text to stop.`)}`
    : null;
  const copy = async () => {
    if (!data.signupUrl) return;
    try {
      await navigator.clipboard.writeText(data.signupUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn’t copy. Select the link and copy it instead.");
    }
  };

  // Text staff
  const [writing, setWriting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [body, setBody] = useState("");
  const [sendError, setSendError] = useState<string | null>(null);

  const [removing, setRemoving] = useState<{ id: string; label: string } | null>(null);

  const active = useMemo(() => data.phones.filter((p) => p.status === "active"), [data.phones]);
  const waiting = data.phones.filter((p) => p.status === "invited").length;
  const off = data.sender.kind === "none" && !data.test;

  const run = (p: Promise<Done>, ok?: string) =>
    start(async () => {
      setError(null);
      setNotice(null);
      const r = await p;
      if (!r.ok) setError(r.error ?? "That didn’t work. Try again.");
      else if (ok) setNotice(ok);
    });

  const openWriter = () => {
    setPicked(new Set(active.map((p) => p.id)));
    setBody("");
    setSendError(null);
    setWriting(true);
  };
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const everyone = picked.size === active.length && active.length > 0;

  const submitSend = (e: React.FormEvent) => {
    e.preventDefault();
    setSendError(null);
    start(async () => {
      const r = await send({ to: everyone ? "all" : [...picked], body });
      if (!r.ok) return setSendError(r.error);
      setWriting(false);
      const done = r.captured ? `Test shop: the text to ${people(r.captured)} was kept in Recent texts and not sent.` : `Text sent to ${people(r.sent)}.`;
      const extra = [r.failed ? `${people(r.failed)} didn’t get it (see Recent texts).` : "", r.waiting ? `${people(r.waiting)} haven’t signed up, so they were skipped.` : ""].filter(Boolean).join(" ");
      setNotice(`${done} ${extra}`.trim());
    });
  };

  return (
    <section className="card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">Staff texts</h2>
          <p className="text-[13px] text-muted">
            {data.test
              ? "Test shop: texts are kept in Recent texts here and never sent."
              : data.sender.kind === "shop"
                ? `Texts go out from your shop number, ${nice(data.sender.phone)}.`
                : data.sender.kind === "platform"
                  ? `Texts go out from Tailor Waves’ number, ${nice(data.sender.phone)}, starting with “${shopLabel(shopName)}:”.`
                  : "Texts aren’t switched on for Tailor Waves yet. People can sign up now."}
            {data.ownNumber && !data.ownNumber.registered && !data.test && ` Your own number, ${nice(data.ownNumber.phone)}, takes over once the phone companies approve it (usually a few business days).`}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-primary cursor-pointer px-3 py-1.5 text-sm disabled:cursor-not-allowed" disabled={!active.length || off} onClick={openWriter} title={!active.length ? "Nobody has signed up yet" : undefined}>
            <MessageSquare className="mr-1.5 inline h-3.5 w-3.5" />
            Text staff
          </button>
        </div>
      </div>

      {data.signupUrl && (
        <div className="border-b border-line px-4 py-3">
          <p className="text-[13px] font-semibold">Sign-up link for your team</p>
          <p className="mt-0.5 text-[13px] text-muted">Share it with the people who work here (by email, in your team chat, or print the QR code). Each person signs up with their own mobile number and agrees to texts. Only people who sign up get texts.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input readOnly aria-label="Sign-up link" className="input min-w-0 flex-1 font-mono text-[12px]" value={data.signupUrl} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn-ghost cursor-pointer border border-line px-3 py-1.5 text-sm" onClick={copy}>
              <Copy className="mr-1.5 inline h-3.5 w-3.5" />
              {copied ? "Copied" : "Copy link"}
            </button>
            {mailto && (
              <a href={mailto} className="btn-ghost cursor-pointer border border-line px-3 py-1.5 text-sm" title={teamEmails.length ? `Opens your email with ${teamEmails.length} team member${teamEmails.length === 1 ? "" : "s"} added` : "Opens your email with the link ready"}>
                <Mail className="mr-1.5 inline h-3.5 w-3.5" />
                Email it
              </a>
            )}
            {data.signupQr && (
              <button type="button" className="btn-ghost cursor-pointer border border-line px-3 py-1.5 text-sm" onClick={() => setShowQr(true)}>
                <QrCode className="mr-1.5 inline h-3.5 w-3.5" />
                QR code
              </button>
            )}
          </div>
          <button type="button" className="mt-1.5 cursor-pointer text-[12px] text-muted hover:underline" onClick={() => setResetting(true)}>
            Make a new link
          </button>
        </div>
      )}

      {data.phones.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted">Nobody has signed up yet. Once people sign up with the link above, they show here and you can text everyone, or a few people, from here.</p>
      ) : (
        <ul className="divide-y divide-line-soft">
          {data.phones.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{p.name}</p>
                <p className="font-mono text-[13px] text-muted">{nice(p.phone)}</p>
              </div>
              <span className={`${BADGE} ${TONE[p.status]}`}>{STATUS_LABEL[p.status]}</span>
              <button type="button" className="btn-ghost cursor-pointer px-2.5 py-1 text-[13px] text-bad" disabled={pending} onClick={() => setRemoving({ id: p.id, label: p.name })}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {waiting > 0 && <p className="border-t border-line px-4 py-2.5 text-[13px] text-muted">{people(waiting)} were added before sign-up links and haven’t signed up. They get no texts until they sign up with the link.</p>}
      {notice && <p role="status" className="border-t border-line px-4 py-2.5 text-sm">{notice}</p>}
      {error && <p role="alert" className="border-t border-line px-4 py-2.5 text-sm text-bad">{error}</p>}

      {data.recent.length > 0 && (
        <div className="border-t border-line px-4 py-3">
          <h3 className="mb-2 text-[13px] font-semibold text-muted">Recent texts</h3>
          <ul className="space-y-2">
            {data.recent.map((r) => (
              <li key={r.batch} className="text-sm">
                <p className="whitespace-pre-wrap">{r.body}</p>
                <p className="text-[12px] text-muted">
                  {when(r.at)} · {r.captured ? `kept for ${people(r.captured)} (test shop)` : `sent to ${people(r.sent)}`}
                  {r.failed ? <span className="text-bad"> · {people(r.failed)} didn’t get it</span> : null}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Dialog open={showQr} onClose={() => setShowQr(false)} title="Sign-up QR code" size="sm">
        {data.signupQr && (
          <div className="space-y-3 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={data.signupQr} alt="QR code for the staff sign-up page" className="mx-auto h-56 w-56" />
            <p className="text-[13px] text-muted">People scan it with their phone camera to open the sign-up page.</p>
            <a href={data.signupQr} download="staff-texts-sign-up.png" className="btn-ghost inline-block cursor-pointer border border-line px-3 py-1.5 text-sm">
              Download to print
            </a>
          </div>
        )}
      </Dialog>

      <Dialog open={resetting} onClose={() => setResetting(false)} title="Make a new sign-up link?" size="sm">
        <p className="text-sm">The old link and QR code stop working. People who already signed up keep getting texts.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost cursor-pointer px-3 py-1.5 text-sm" onClick={() => setResetting(false)}>
            Keep this link
          </button>
          <button
            type="button"
            className="btn-primary cursor-pointer px-3 py-1.5 text-sm"
            disabled={pending}
            onClick={() => {
              setResetting(false);
              run(newLink(), "New sign-up link made. Share this one from now on.");
            }}
          >
            Make a new link
          </button>
        </div>
      </Dialog>

      <Dialog open={writing} onClose={() => setWriting(false)} title="Text staff">
        <form onSubmit={submitSend} className="space-y-4">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="label mb-0">To</span>
              <button type="button" className="cursor-pointer text-[13px] text-accent hover:underline" onClick={() => setPicked(everyone ? new Set() : new Set(active.map((p) => p.id)))}>
                {everyone ? "Clear" : "Everyone"}
              </button>
            </div>
            <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-line p-2">
              {active.map((p) => (
                <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-line-soft">
                  <input type="checkbox" className="h-4 w-4 cursor-pointer accent-[var(--accent)]" checked={picked.has(p.id)} onChange={() => toggle(p.id)} />
                  <span className="flex-1 truncate">{p.name}</span>
                  <span className="font-mono text-[12px] text-muted">{nice(p.phone)}</span>
                </label>
              ))}
            </div>
            {waiting > 0 && <p className="mt-1.5 text-xs text-muted">{people(waiting)} who haven’t signed up aren’t listed.</p>}
          </div>
          <div>
            <label className="label" htmlFor="staff-body">Message</label>
            {!body && data.ideas.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {data.ideas.map((idea) => (
                  <button key={idea} type="button" className="cursor-pointer rounded-full border border-line px-2.5 py-1 text-[12px] text-muted hover:border-accent hover:text-accent" onClick={() => setBody(idea)}>
                    {idea}
                  </button>
                ))}
              </div>
            )}
            <textarea id="staff-body" className="input min-h-[100px]" maxLength={MAX_STAFF_TEXT} value={body} onChange={(e) => setBody(e.target.value)} placeholder={data.ideas[0] ?? "Team meeting tomorrow at 9."} />
            <p className="mt-1 flex justify-between text-xs text-muted">
              <span>They’ll see: “{shopLabel(shopName)}: …”. Replies show up in your notifications.</span>
              <span className="font-mono">
                {body.length}/{MAX_STAFF_TEXT}
              </span>
            </p>
          </div>
          {sendError && <p role="alert" className="text-sm text-bad">{sendError}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost cursor-pointer px-3 py-1.5 text-sm" onClick={() => setWriting(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary cursor-pointer px-3 py-1.5 text-sm" disabled={pending || !picked.size || !body.trim()}>
              {pending ? "Sending…" : `Send to ${people(picked.size)}`}
            </button>
          </div>
        </form>
      </Dialog>

      <Dialog open={!!removing} onClose={() => setRemoving(null)} title="Remove from staff texts?" size="sm">
        <p className="text-sm">{removing?.label} won’t get any more texts from this shop. They can sign up again later with the sign-up link.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost cursor-pointer px-3 py-1.5 text-sm" onClick={() => setRemoving(null)}>
            Keep
          </button>
          <button
            type="button"
            className="btn-primary cursor-pointer bg-bad px-3 py-1.5 text-sm"
            disabled={pending}
            onClick={() => {
              const r = removing;
              setRemoving(null);
              if (r) run(remove(r.id), `${r.label} was removed from staff texts.`);
            }}
          >
            Remove
          </button>
        </div>
      </Dialog>
    </section>
  );
}
