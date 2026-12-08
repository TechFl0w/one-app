"use client";

import { useState, useTransition } from "react";
import { Copy } from "lucide-react";

export interface TokenRow {
  id: string;
  name: string;
  hint: string;
  created_at: string;
  last_used_at: string | null;
}

/** The one-line setup for Claude Code with a personal token. */
export const claudeCodeCommand = (url: string, token: string) =>
  `claude mcp add --transport http tailorwaves ${url} --header "Authorization: Bearer ${token}"`;

/** Connect AI apps (Claude and other MCP clients) to this business with a personal token. */
export function Connections({
  url,
  tokens,
  create,
  revoke,
}: {
  url: string;
  tokens: TokenRow[];
  create: (name: string) => Promise<{ token?: string; message?: string }>;
  revoke: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", year: "numeric" }).format(new Date(iso)) : "never");
  const copy = (s: string) => void navigator.clipboard?.writeText(s);

  return (
    <div className="space-y-5">
      <section className="card">
        <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Claude, ChatGPT and other AI apps</h2>
        <div className="space-y-3 p-5">
        <p className="text-sm text-muted">
          Use your business from Claude or another AI app that supports MCP. It gets the same tools as the assistant in TailorWaves: look up and change records,
          bookings and setup. Deleting, refunds, price and automation changes always wait for you under <span className="font-medium text-ink">Approvals</span>.
        </p>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>In the Claude app (claude.ai or desktop) or ChatGPT, add a custom connector (Claude: Settings → Connectors → Add custom connector. ChatGPT: Settings → Connectors).</li>
          <li>Paste the URL below and leave Advanced settings (OAuth Client ID and secret) empty. You’ll be asked to sign in to TailorWaves and allow it.</li>
        </ol>
        <div>
          <span className="label">Server URL</span>
          <div className="flex gap-2">
            <input className="input num flex-1 text-xs" readOnly value={url} aria-label="Server URL" />
            <button type="button" className="btn-ghost px-3" onClick={() => copy(url)} aria-label="Copy URL"><Copy className="h-4 w-4" /></button>
          </div>
        </div>
        </div>
      </section>

      <section className="card">
        <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Claude Code and other developer tools</h2>
        <div className="space-y-4 p-5">
        <p className="text-sm text-muted">Claude Code, Cursor and similar tools connect with a personal access token instead of the connector above. Create one, then copy the command it shows. Don’t paste a token into a connector’s OAuth Client ID; it won’t work there.</p>
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await create(name); if (r.token) { setFresh(r.token); setName(""); setError(null); } else setError(r.message ?? "Couldn’t create it."); }); }}>
          <input className="input flex-1" placeholder="Name, e.g. Claude on my laptop" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Connection name" />
          <button className="btn-primary" disabled={busy || !name.trim()}>Create token</button>
        </form>
        {error && <p className="text-sm text-red-700">{error}</p>}
        {fresh && (
          <div className="space-y-2 rounded-md border border-line bg-accent-tint p-4">
            <p className="text-sm font-semibold">Copy this token now — it won’t be shown again.</p>
            <div className="flex gap-2">
              <input className="input num flex-1 text-xs" readOnly value={fresh} aria-label="New token" />
              <button type="button" className="btn-ghost px-3" onClick={() => copy(fresh)} aria-label="Copy token"><Copy className="h-4 w-4" /></button>
            </div>
            <span className="label">Claude Code: run this in your terminal</span>
            <div className="flex gap-2">
              <input className="input num flex-1 text-xs" readOnly value={claudeCodeCommand(url, fresh)} aria-label="Claude Code command" />
              <button type="button" className="btn-ghost px-3" onClick={() => copy(claudeCodeCommand(url, fresh))} aria-label="Copy command"><Copy className="h-4 w-4" /></button>
            </div>
            <p className="text-xs text-muted">Other tools: add the server URL above with the header <code>Authorization: Bearer &lt;token&gt;</code>.</p>
          </div>
        )}
        </div>
      </section>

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
