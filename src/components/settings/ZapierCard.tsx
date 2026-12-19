"use client";

import { useState, useTransition } from "react";
import { Copy, ExternalLink } from "lucide-react";

export interface ZapierKeyRow {
  id: string;
  name: string;
  hint: string;
  created_at: string;
  last_used_at: string | null;
}

function CopyField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="label">{label}</span>
      <div className="flex gap-2">
        <input className="input num flex-1 text-xs" readOnly value={value} aria-label={label} onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="btn-ghost px-3" onClick={() => void navigator.clipboard?.writeText(value)} aria-label={`Copy ${label.toLowerCase()}`}><Copy className="h-4 w-4" /></button>
      </div>
    </div>
  );
}

/** Settings › Integrations › Zapier: make the key Zapier asks for, see and remove the keys in use. */
export function ZapierCard({
  keys,
  inviteUrl,
  server,
  create,
  revoke,
}: {
  keys: ZapierKeyRow[];
  /** The Tailor Waves app in Zapier (an invite link until Zapier lists it publicly). */
  inviteUrl: string | null;
  /** On a test copy (staging, a preview): the address Zapier must use instead of the live app. */
  server: string | null;
  create: () => Promise<{ token?: string; message?: string }>;
  revoke: (id: string) => Promise<void>;
}) {
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", year: "numeric" }).format(new Date(iso)) : "never");

  return (
    <div className="space-y-5">
      <section className="card">
        <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Connect Zapier</h2>
        <div className="space-y-4 p-4">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm">
            <li>Make a key below and copy it.</li>
            <li>
              In Zapier, make a Zap and pick <span className="font-medium">Tailor Waves</span> as the app.
              {inviteUrl && (
                <> If it isn’t in the list yet, <a href={inviteUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">add it to your Zapier account<ExternalLink className="h-3.5 w-3.5" /></a> first.</>
              )}
            </li>
            <li>When Zapier asks you to sign in to Tailor Waves, paste the key{server ? " and this copy’s address" : ""}.</li>
          </ol>
          {server && <CopyField label="Tailor Waves address (this test copy only)" value={server} />}
          {!fresh && (
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() =>
                start(async () => {
                  const r = await create();
                  if (r.token) {
                    setFresh(r.token);
                    setError(null);
                  } else setError(r.message ?? "Couldn’t make it.");
                })
              }
            >
              Make a Zapier key
            </button>
          )}
          {error && <p className="text-sm text-[var(--bad)]">{error}</p>}
          {fresh && (
            <div className="space-y-2 rounded-md border border-line bg-ground p-3">
              <p className="text-sm font-semibold">Copy this key now. It won’t be shown again.</p>
              <CopyField label="Zapier key" value={fresh} />
              <button type="button" className="btn-ghost px-2.5 py-1 text-xs" onClick={() => setFresh(null)}>Done</button>
            </div>
          )}
          <p className="text-[13px] text-muted">
            Zaps can start when an enquiry, booking or any record comes in or changes, and can add, change or find records. Private fields (like alarm codes or health notes) never go to Zapier, and prices aren’t changed from Zapier. Anyone with the key can use your business, so keep it to yourself.
          </p>
        </div>
      </section>

      {keys.length > 0 && (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Keys in use</h2>
          <ul className="divide-y divide-line-soft">
            {keys.map((k) => (
              <li key={k.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{k.name}</p>
                  <p className="text-xs text-muted"><span className="num">{k.hint}</span> · made {day(k.created_at)} · last used {day(k.last_used_at)}</p>
                </div>
                <button type="button" className="btn-ghost px-2.5 py-1 text-xs" disabled={busy} onClick={() => start(() => revoke(k.id))}>Remove</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
