"use client";

import { useState, useTransition } from "react";
import { Copy, Smartphone } from "lucide-react";
import { AI_APPS } from "@/mcp/aiApps";
import type { OAuthClientRow } from "@/server/oauthClients";

export interface TokenRow {
  id: string;
  name: string;
  hint: string;
  created_at: string;
  last_used_at: string | null;
}

/** The one-line setup for Claude Code with a personal token. */
export const claudeCodeCommand = (url: string, token: string) =>
  `claude mcp add --transport http tailor-waves ${url} --header "Authorization: Bearer ${token}"`;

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
  clients = [],
  createClient,
  removeClient,
}: {
  url: string;
  tokens: TokenRow[];
  create: (name: string) => Promise<{ token?: string; message?: string }>;
  revoke: (id: string) => Promise<void>;
  initialApp?: string;
  clients?: OAuthClientRow[];
  createClient?: (label: string, callbackUrl: string) => Promise<{ clientId?: string; clientSecret?: string; message?: string }>;
  removeClient?: (id: string) => Promise<void>;
}) {
  const [appId, setAppId] = useState(AI_APPS.some((a) => a.id === initialApp) ? initialApp! : AI_APPS[0].id);
  const app = AI_APPS.find((a) => a.id === appId)!;
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", year: "numeric" }).format(new Date(iso)) : "never");
  const showToken = app.auth === "token" || app.id === "other";
  const showClient = !!createClient && (app.auth === "client" || app.id === "other");
  const [callback, setCallback] = useState("");
  const [freshClient, setFreshClient] = useState<{ app: string; clientId: string; clientSecret: string } | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const pick = (id: string) => { setAppId(id); setError(null); setClientError(null); setCallback(AI_APPS.find((a) => a.id === id)?.callbackUrl ?? ""); };
  const callbackValue = callback || app.callbackUrl || "";

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted">
        Use your business from the AI app you already use — on your computer and your phone. It can look up and change records, bookings and setup, like the
        assistant here. Deleting, refunds, price and automation changes always wait for you under <span className="font-medium text-ink">Approvals</span>.
      </p>

      <div className="flex flex-wrap gap-0.5 rounded-md border border-line p-0.5" role="tablist" aria-label="AI app">
        {AI_APPS.map((a) => (
          <button key={a.id} type="button" role="tab" aria-selected={a.id === appId} onClick={() => pick(a.id)}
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

      {showClient && (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Sign-in details{app.id === "other" ? " (Client ID and secret)" : ` for ${app.name}`}</h2>
          <div className="space-y-4 p-5">
            <p className="text-sm text-muted">
              {app.id === "other"
                ? "Only for apps that ask for a Client ID and Client secret. Paste the callback (redirect) address the app shows, then create them."
                : `${app.name} asks for a Client ID and Client secret before you sign in. Create them here — nothing else to set up.`}
            </p>
            <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); start(async () => {
              const r = await createClient!(app.id === "other" ? "AI app" : app.name, callbackValue);
              if (r.clientId && r.clientSecret) { setFreshClient({ app: app.id, clientId: r.clientId, clientSecret: r.clientSecret }); setClientError(null); }
              else setClientError(r.message ?? "Couldn’t create them.");
            }); }}>
              {app.id === "other" && (
                <input className="input num w-full text-xs" placeholder="Callback address, e.g. https://app.example.com/oauth/callback" value={callback} onChange={(e) => setCallback(e.target.value)} aria-label="Callback address" />
              )}
              <button className="btn-primary" disabled={busy || !callbackValue.trim()}>Create sign-in details</button>
            </form>
            {clientError && <p className="text-sm text-red-700">{clientError}</p>}
            {freshClient && freshClient.app === app.id && (
              <div className="space-y-3 rounded-md border border-line bg-accent-tint p-4">
                <p className="text-sm font-semibold">Copy the secret now — it won’t be shown again.</p>
                <CopyField label="Client ID" value={freshClient.clientId} />
                <CopyField label="Client secret" value={freshClient.clientSecret} />
              </div>
            )}
          </div>
        </section>
      )}

      {showClient && clients.length > 0 && (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Sign-in details you made</h2>
          <p className="border-b border-line-soft px-4 py-2 text-xs text-muted">Lost a secret? Remove those details and create new ones — the app then needs the new pair.</p>
          <ul className="divide-y divide-line-soft">
            {clients.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{c.label}</p>
                  <p className="flex min-w-0 items-center gap-1 text-xs text-muted">
                    Client ID <span className="num truncate text-ink">{c.clientId}</span>
                    <button type="button" className="rounded p-0.5 hover:bg-ground hover:text-ink" onClick={() => void navigator.clipboard?.writeText(c.clientId)} aria-label={`Copy Client ID ${c.clientId}`}><Copy className="h-3.5 w-3.5" /></button>
                    <span className="shrink-0">· created {day(new Date(c.createdAt).toISOString())}</span>
                  </p>
                </div>
                <button type="button" className="btn-ghost px-2.5 py-1 text-xs" disabled={busy} onClick={() => start(() => removeClient!(c.id))}>Remove</button>
              </li>
            ))}
          </ul>
        </section>
      )}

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
