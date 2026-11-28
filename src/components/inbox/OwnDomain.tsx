"use client";

import { useState, useTransition } from "react";
import { Check, Copy } from "lucide-react";
import type { DomainState } from "@/server/emailDomain";

type Result = { ok: boolean; message?: string };

/** "Send from your own domain": add it, copy the DNS records, check, done. */
export function OwnDomain({ state, sharedFrom, add, check, remove }: { state: DomainState | null; sharedFrom: string; add: (domain: string, local: string) => Promise<Result>; check: () => Promise<Result>; remove: () => Promise<void> }) {
  const [domain, setDomain] = useState(state?.domain ?? "");
  const [local, setLocal] = useState(state?.fromLocal ?? "bookings");
  const [msg, setMsg] = useState<Result | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<Result | void>) => start(async () => { setMsg(null); const r = await fn(); if (r) setMsg(r); });
  return (
    <section className="card space-y-4 p-6">
      <div>
        <h2 className="font-semibold">Send from your own domain</h2>
        <p className="text-sm text-muted">
          {state?.status === "verified"
            ? <>Emails go out from <b>{state.fromLocal}@{state.domain}</b>.</>
            : <>Right now emails go out from <b>{sharedFrom}</b>, with your business name. With your own domain they come from an address like <b>bookings@yourbusiness.com</b> — clients trust it more and it lands in fewer spam folders.</>}
        </p>
      </div>

      {!state ? (
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); run(() => add(domain, local)); }}>
          <input className="input w-32" value={local} onChange={(e) => setLocal(e.target.value)} aria-label="Before the @" />
          <span className="text-muted">@</span>
          <input className="input min-w-0 flex-1" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="yourbusiness.com" aria-label="Your domain" />
          <button className="btn-primary" disabled={pending || !domain.trim()}>{pending ? "Adding…" : "Add domain"}</button>
        </form>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${state.status === "verified" ? "bg-accent-tint text-accent" : state.status === "failed" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}>
              {state.status === "verified" ? "Verified" : state.status === "failed" ? "Records not found" : "Waiting for DNS"}
            </span>
            <span className="font-medium">{state.fromLocal}@{state.domain}</span>
            <span className="ml-auto flex gap-2">
              {state.status !== "verified" && <button type="button" className="btn-primary px-4 py-1.5 text-sm" disabled={pending} onClick={() => run(check)}>{pending ? "Checking…" : "Check now"}</button>}
              <button type="button" className="btn-ghost px-4 py-1.5 text-sm" disabled={pending} onClick={() => run(remove)}>Stop using it</button>
            </span>
          </div>
          {state.status !== "verified" && state.records.length > 0 && (
            <div>
              <p className="mb-2 text-sm">Add these records where your domain is managed (GoDaddy, Namecheap, Squarespace, Cloudflare, Google…), under <b>DNS</b>. Copy each value exactly.</p>
              <div className="overflow-x-auto rounded-2xl border border-line">
                <table className="w-full min-w-max text-sm">
                  <thead><tr className="border-b border-line text-left text-xs text-muted"><th className="px-3 py-2">Type</th><th className="px-3 py-2">Name / Host</th><th className="px-3 py-2">Value</th><th className="px-3 py-2">Priority</th><th className="px-3 py-2" /></tr></thead>
                  <tbody>
                    {state.records.map((r, i) => (
                      <tr key={i} className="border-b border-line/60 last:border-0 align-top">
                        <td className="px-3 py-2 font-semibold">{r.type}</td>
                        <td className="px-3 py-2"><CopyText text={r.name} /></td>
                        <td className="max-w-[22rem] px-3 py-2"><CopyText text={r.value} /></td>
                        <td className="px-3 py-2">{r.priority ?? ""}</td>
                        <td className="px-3 py-2">{r.ok ? <Check className="h-4 w-4 text-accent" aria-label="Found" /> : <span className="text-xs text-muted">not yet</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-muted">Changes can take a few minutes to a few hours to show up. Until then, emails keep going out from {sharedFrom} — nothing stops working.</p>
            </div>
          )}
        </>
      )}
      {msg?.message && <p className={`rounded-xl px-3 py-2 text-sm ${msg.ok ? "bg-accent-tint text-accent" : "bg-amber-50 text-amber-900"}`}>{msg.message}</p>}
    </section>
  );
}

function CopyText({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" title="Copy" className="group flex max-w-full items-start gap-1.5 text-left font-mono text-xs hover:text-accent" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* ignore */ } }}>
      <span className="break-all">{text}</span>
      {done ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" /> : <Copy className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-40 group-hover:opacity-100" />}
    </button>
  );
}
