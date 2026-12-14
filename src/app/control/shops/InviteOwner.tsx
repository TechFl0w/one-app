"use client";

import { useEffect, useState, useTransition } from "react";
import QRCode from "qrcode";
import { Copy, Mail, RefreshCw, X } from "lucide-react";
import { cancelInvite, inviteOwner, resendInvite } from "./actions";
import type { InviteResult } from "@/server/ownerInvites";

/** After an invite: whether the email went, plus the link and a QR code the owner can scan at the counter. */
function Result({ r, onClose }: { r: Extract<InviteResult, { ok: true }>; onClose: () => void }) {
  const [png, setPng] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(r.link, { width: 480, margin: 2, color: { dark: "#1f1b14", light: "#ffffff" } }).then((d) => live && setPng(d)).catch(() => {});
    return () => {
      live = false;
    };
  }, [r.link]);
  return (
    <div className="mt-4 flex flex-wrap items-start gap-5 rounded-lg border border-line bg-ground p-4">
      {/* eslint-disable-next-line @next/next/no-img-element -- local data: URL */}
      {png && <img src={png} alt="QR code for the invite link" className="h-40 w-40 rounded-md border border-line bg-white" />}
      <div className="min-w-0 flex-1 space-y-2 text-sm">
        <p className="font-medium">{r.sent ? `Invite sent to ${r.email}.` : `Invite made for ${r.email}, but the email didn’t go out.`}</p>
        {!r.sent && r.reason && <p className="text-warn">{r.reason}</p>}
        <p className="text-muted">At the shop, the owner can scan this code with their phone instead of opening the email. Only they should use it: it opens the shop as theirs. Making a new link cancels this one.</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-ghost border border-line px-3 py-1.5 text-sm"
            onClick={() => navigator.clipboard.writeText(r.link).then(() => setCopied(true))}
          >
            <Copy className="mr-1.5 inline h-3.5 w-3.5" />
            {copied ? "Copied" : "Copy link"}
          </button>
          <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}

export function InviteOwner({ shops }: { shops: { id: string; name: string }[] }) {
  const [businessId, setBusinessId] = useState(shops[0]?.id ?? "");
  const [email, setEmail] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [keep, setKeep] = useState(true);
  const [freeDays, setFreeDays] = useState("30");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Extract<InviteResult, { ok: true }> | null>(null);
  const [pending, start] = useTransition();

  if (!shops.length) return null;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await inviteOwner({ businessId, email, ownerName, keepInviterAs: keep ? "admin" : "none", freeDays });
      if (!r.ok) return setError(r.error);
      setResult(r);
      setEmail("");
      setOwnerName("");
    });
  };

  return (
    <section className="card p-4">
      <h2 className="text-[15px] font-semibold">Invite an owner</h2>
      <form onSubmit={submit} className="mt-3 grid gap-3 md:grid-cols-[1.2fr_1.4fr_1fr_6rem_auto] md:items-end">
        <label className="space-y-1 text-sm">
          <span className="text-muted">Shop</span>
          <select className="input w-full" value={businessId} onChange={(e) => setBusinessId(e.target.value)}>
            {shops.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="text-muted">Owner’s email</span>
          <input className="input w-full" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="owner@shop.com" />
        </label>
        <label className="space-y-1 text-sm">
          <span className="text-muted">Name (optional)</span>
          <input className="input w-full" value={ownerName} maxLength={80} onChange={(e) => setOwnerName(e.target.value)} placeholder="First Last" />
        </label>
        <label className="space-y-1 text-sm">
          <span className="text-muted">Free days</span>
          <input className="input num w-full" inputMode="numeric" value={freeDays} onChange={(e) => setFreeDays(e.target.value.replace(/\D/g, "").slice(0, 2))} />
        </label>
        <button className="btn-primary h-9 px-4 text-sm" disabled={pending || !email}>
          <Mail className="mr-1.5 inline h-3.5 w-3.5" />
          {pending ? "Sending…" : "Send invite"}
        </button>
        <label className="flex items-center gap-2 text-sm text-muted md:col-span-5">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          Keep my access as admin after they join (they become the owner either way)
        </label>
      </form>
      {error && <p className="mt-3 text-sm text-bad">{error}</p>}
      {result && <Result r={result} onClose={() => setResult(null)} />}
    </section>
  );
}

/** Row actions: a fresh link (sent again; the old one stops working), or cancel. */
export function InviteActions({ inviteId }: { inviteId: string }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<Extract<InviteResult, { ok: true }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="inline-flex flex-col items-end gap-2">
      <div className="inline-flex gap-1">
        <button
          type="button"
          disabled={pending}
          className="btn-ghost px-2 py-1 text-xs"
          onClick={() =>
            start(async () => {
              const r = await resendInvite(inviteId);
              if (r.ok) setResult(r);
              else setError(r.error);
            })
          }
        >
          <RefreshCw className="mr-1 inline h-3 w-3" />
          New link
        </button>
        <button
          type="button"
          disabled={pending}
          className="btn-ghost px-2 py-1 text-xs text-muted"
          onClick={() => {
            if (!confirm("Cancel this invite? The link stops working.")) return;
            start(async () => {
              const r = await cancelInvite(inviteId);
              if (!r.ok) setError(r.error ?? "Could not cancel");
            });
          }}
        >
          <X className="mr-1 inline h-3 w-3" />
          Cancel
        </button>
      </div>
      {error && <p className="text-xs text-bad">{error}</p>}
      {result && (
        <div className="w-[34rem] max-w-[80vw] text-left">
          <Result r={result} onClose={() => setResult(null)} />
        </div>
      )}
    </div>
  );
}
