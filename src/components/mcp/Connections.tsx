"use client";

import { useState, useTransition } from "react";
import { Copy, Smartphone } from "lucide-react";
import { AI_APPS } from "@/mcp/aiApps";

export interface TokenRow {
  id: string;
  name: string;
  hint: string;
  created_at: string;
  last_used_at: string | null;
}

/** The one-line setup for Claude Code with a personal token. */
export const claudeCodeCommand = (url: string, token: string) =>
  `claude mcp add --transport http one-app ${url} --header "Authorization: Bearer ${token}"`;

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

/** Connect AI apps (ChatGPT, Claude, Muse and other MCP clients) to this business: pick the app, follow its steps. */
export function Connections({
  url,
  tokens,
  create,
  revoke,
  initialApp,
}: {
  url: string;
  tokens: TokenRow[];
  create: (name: string) => Promise<{ token?: string; message?: string }>;
  revoke: (id: string) => Promise<void>;
  initialApp?: string;
}) {
  const [appId, setAppId] = useState(AI_APPS.some((a) => a.id === initialApp) ? initialApp! : AI_APPS[0].id);
  const app = AI_APPS.find((a) => a.id === appId)!;
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", year: "numeric" }).format(new Date(iso)) : "never");
  const showToken = app.auth === "token" || app.id === "other";

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted">
        Use your business from the AI app you already use — on your computer and your phone. It can look up and change records, bookings and setup, like the
        assistant here. Deleting, refunds, price and automation changes always wait for you under <span className="font-medium text-ink">Approvals</span>.
      </p>

      <div className="flex flex-wrap gap-0.5 rounded-md border border-line p-0.5" role="tablist" aria-label="AI app">
        {AI_APPS.map((a) => (
          <button key={a.id} type="button" role="tab" aria-selected={a.id === appId} onClick={() => { setAppId(a.id); setError(null); }}
            className={`rounded-[4px] px-3 py-1 text-sm font-medium ${a.id === appId ? "bg-accent-tint text-accent" : "text-muted hover:text-ink"}`}>
            {a.name}
          </button>
        ))}
      </div>

      <section className="card" role="tabpanel" aria-label={app.name}>
        <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Connect {app.name}</h2>
        <div className="space-y-4 p-5">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm">
            {app.steps.map((s) => <li key={s}>{s}</li>)}
          </ol>
          <CopyField label="Address to paste" value={url} />
          {app.auth === "oauth" && <p className="text-xs text-muted">Asked for a Client ID or Client secret? Leave both empty — you sign in to Tailor Waves instead.</p>}
          {app.phone && (
            <p className="flex gap-2 rounded-md border border-line bg-ground px-3 py-2 text-sm">
              <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              <span>{app.phone}</span>
            </p>
          )}
          {app.note && <p className="text-xs text-muted">{app.note}</p>}
        </div>
      </section>

      {showToken && (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Personal token</h2>
          <div className="space-y-4 p-5">
            <p className="text-sm text-muted">For apps that ask for a key instead of signing in. Each token works only for this business; remove it here to cut the app off. Don’t paste a token into an OAuth Client ID field.</p>
            <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await create(name); if (r.token) { setFresh(r.token); setName(""); setError(null); } else setError(r.message ?? "Couldn’t create it."); }); }}>
              <input className="input flex-1" placeholder={`Name, e.g. ${app.id === "dev" ? "Claude Code on my laptop" : app.id === "other" ? "My AI app" : app.name}`} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Connection name" />
              <button className="btn-primary" disabled={busy || !name.trim()}>Create token</button>
            </form>
            {error && <p className="text-sm text-red-700">{error}</p>}
            {fresh && (
              <div className="space-y-3 rounded-md border border-line bg-accent-tint p-4">
                <p className="text-sm font-semibold">Copy this token now — it won’t be shown again.</p>
                <CopyField label="Token" value={fresh} />
                <CopyField label="Header value" value={`Bearer ${fresh}`} />
                {app.id === "dev" && <CopyField label="Claude Code command" value={claudeCodeCommand(url, fresh)} />}
              </div>
            )}
          </div>
        </section>
      )}

      {tokens.length > 0 && (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Tokens</h2>
          <ul className="divide-y divide-line-soft">
            {tokens.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{t.name}</p>
                  <p className="text-xs text-muted"><span className="num">{t.hint}</span> · created {day(t.created_at)} · last used {day(t.last_used_at)}</p>
                </div>
                <button type="button" className="btn-ghost px-2.5 py-1 text-xs" disabled={busy} onClick={() => start(() => revoke(t.id))}>Remove</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
