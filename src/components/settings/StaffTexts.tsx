"use client";

import { useMemo, useState, useTransition } from "react";
import { MessageSquare } from "lucide-react";
import { Dialog } from "@/components/edit/Dialog";
import { MAX_STAFF_TEXT, STATUS_LABEL, shopLabel, type StaffPhoneStatus } from "@/engine/staffTexts";
import type { StaffTexts as Data } from "@/server/staffTexts";
import type { AddPhonesResult } from "@/app/b/[businessId]/staff-text-actions";

type Done = { ok: boolean; error?: string };
type SendResult = { ok: true; sent: number; failed: number; captured: number; waiting: number; stopped: number } | { ok: false; error: string };

const BADGE = "inline-flex items-center rounded px-1.5 text-xs font-medium leading-[18px] whitespace-nowrap";
const TONE: Record<StaffPhoneStatus, string> = { active: "bg-accent-tint text-accent", invited: "bg-line-soft text-ink", opted_out: "bg-line-soft text-muted" };
const when = (iso: string) => new Date(iso).toLocaleString("en", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const nice = (e164: string) => (/^\+1\d{10}$/.test(e164) ? `(${e164.slice(2, 5)}) ${e164.slice(5, 8)}-${e164.slice(8)}` : e164);
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

/**
 * Settings › Team › Staff texts (owner and admins): the people the shop texts, "+ Add phones"
 * (paste many at once) and "Text staff" (pick everyone or a few, write, send).
 */
export function StaffTexts({
  data,
  shopName,
  add,
  resend,
  remove,
  send,
}: {
  data: Data;
  shopName: string;
  add: (text: string) => Promise<AddPhonesResult>;
  resend: (phoneId: string) => Promise<Done>;
  remove: (phoneId: string) => Promise<Done>;
  send: (input: { to: "all" | string[]; body: string }) => Promise<SendResult>;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // + Add phones
  const [adding, setAdding] = useState(false);
  const [pasted, setPasted] = useState("");
  const [addResult, setAddResult] = useState<AddPhonesResult | null>(null);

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

  const submitAdd = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await add(pasted);
      setAddResult(r);
      if (r.ok) setPasted(r.problems.map((p) => p.line).join("\n"));
    });
  };
  const closeAdd = () => {
    setAdding(false);
    setAddResult(null);
    setPasted("");
  };

  const submitSend = (e: React.FormEvent) => {
    e.preventDefault();
    setSendError(null);
    start(async () => {
      const r = await send({ to: everyone ? "all" : [...picked], body });
      if (!r.ok) return setSendError(r.error);
      setWriting(false);
      const done = r.captured ? `Test shop: the text to ${people(r.captured)} was kept in Recent texts and not sent.` : `Text sent to ${people(r.sent)}.`;
      const extra = [r.failed ? `${people(r.failed)} didn’t get it (see Recent texts).` : "", r.waiting ? `${people(r.waiting)} haven’t replied YES yet, so they were skipped.` : ""].filter(Boolean).join(" ");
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
                  : "Texts aren’t switched on for Tailor Waves yet. You can add people now."}
            {data.ownNumber && !data.ownNumber.registered && !data.test && ` Your own number, ${nice(data.ownNumber.phone)}, takes over once the phone companies approve it (usually a few business days).`}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-ghost cursor-pointer border border-line px-3 py-1.5 text-sm" onClick={() => setAdding(true)}>
            + Add phones
          </button>
          <button type="button" className="btn-primary cursor-pointer px-3 py-1.5 text-sm disabled:cursor-not-allowed" disabled={!active.length || off} onClick={openWriter} title={!active.length ? "Nobody has replied YES yet" : undefined}>
            <MessageSquare className="mr-1.5 inline h-3.5 w-3.5" />
            Text staff
          </button>
        </div>
      </div>

      {data.phones.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted">
          Add the mobile numbers of the people who work here. Each person gets a text asking them to reply YES, and after that you can text everyone, or a few people, from here.
        </p>
      ) : (
        <ul className="divide-y divide-line-soft">
          {data.phones.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{p.name}</p>
                <p className="font-mono text-[13px] text-muted">{nice(p.phone)}</p>
              </div>
              <span className={`${BADGE} ${TONE[p.status]}`}>{STATUS_LABEL[p.status]}</span>
              {p.status === "invited" && !off && (
                <button type="button" className="btn-ghost cursor-pointer px-2.5 py-1 text-[13px]" disabled={pending} onClick={() => run(resend(p.id), `Invite texted to ${p.name} again.`)}>
                  Text invite again
                </button>
              )}
              <button type="button" className="btn-ghost cursor-pointer px-2.5 py-1 text-[13px] text-bad" disabled={pending} onClick={() => setRemoving({ id: p.id, label: p.name })}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {waiting > 0 && <p className="border-t border-line px-4 py-2.5 text-[13px] text-muted">{people(waiting)} haven’t replied YES yet. They get no texts until they do.</p>}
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

      <Dialog open={adding} onClose={closeAdd} title="Add staff phones">
        <form onSubmit={submitAdd} className="space-y-4">
          <div>
            <label className="label" htmlFor="staff-phones">One person per line: their name and mobile number</label>
            <textarea id="staff-phones" className="input min-h-[140px] font-mono text-[13px]" value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder={"Sam Lee, 204 555 0101\nAna Diaz, 204 555 0102"} />
            <p className="mt-1.5 text-xs text-muted">Each person gets one text asking them to reply YES. Nobody gets staff texts until they do, and they can reply STOP at any time.</p>
          </div>
          {addResult?.ok && (
            <p className="text-sm">
              {addResult.added ? `Added ${people(addResult.added)}` : "Nobody new to add"}
              {addResult.already ? `, ${people(addResult.already)} already on the list` : ""}.
              {addResult.failed ? <span className="text-bad"> The invite didn’t go out to {people(addResult.failed)}; use “Text invite again”.</span> : null}
            </p>
          )}
          {addResult && !addResult.ok && <p role="alert" className="text-sm text-bad">{addResult.error}</p>}
          {addResult?.problems?.length ? (
            <div className="text-sm">
              <p className="text-warn">These lines weren’t added (they’re left in the box to fix):</p>
              <ul className="mt-1 list-disc pl-5 text-[13px] text-muted">
                {addResult.problems.slice(0, 8).map((p, i) => (
                  <li key={i}>
                    <span className="font-mono">{p.line}</span>: {p.reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost cursor-pointer px-3 py-1.5 text-sm" onClick={closeAdd}>
              {addResult?.ok ? "Done" : "Cancel"}
            </button>
            <button type="submit" className="btn-primary cursor-pointer px-3 py-1.5 text-sm" disabled={pending || !pasted.trim()}>
              {pending ? "Adding…" : "Add and text invites"}
            </button>
          </div>
        </form>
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
            {waiting > 0 && <p className="mt-1.5 text-xs text-muted">{people(waiting)} who haven’t replied YES aren’t listed.</p>}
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
        <p className="text-sm">{removing?.label} won’t get any more texts from this shop. You can add them again later; they’ll get a new invite.</p>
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
