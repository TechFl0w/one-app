"use client";

import { keepTyped } from "@/lib/keepTyped";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Copy, KeyRound, Scissors } from "lucide-react";
import { Select } from "@/components/ui/Select";
import type { KeyState } from "@/app/b/[businessId]/code-actions";

export interface KeyRow { name: string; host: string; header: string }
export interface FnRow { id: string; label: string; hosts: string[]; webhookUrl: string | null }
export interface RunRow { id: string; function_id: string; trigger: string; status: string; error: string | null; logs: string[]; started_at: string }

export function CodeSettings({ available, keys, functions, runs, save, remove }: { available: boolean; keys: KeyRow[]; functions: FnRow[]; runs: RunRow[]; save: (prev: KeyState, form: FormData) => Promise<KeyState>; remove: (name: string) => Promise<void> }) {
  const [state, action, pending] = useActionState(save, {});
  const [prefix, setPrefix] = useState("Bearer ");
  // A saved key leaves the form empty for the next one; a refused one keeps what was typed.
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);
  const [busy, start] = useTransition();
  const when = (iso: string) => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  const fnLabel = (id: string) => functions.find((f) => f.id === id)?.label ?? id;

  return (
    <div className="space-y-5">
      {!available && <p className="rounded-lg border border-dashed border-line p-4 text-sm text-muted">Server code can’t run on this server yet. You can still save keys and ask the assistant to write integrations.</p>}

      <section className="card">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3"><KeyRound className="h-4 w-4 text-muted" /><h2 className="text-sm font-semibold">API keys</h2></div>
        <div className="space-y-4 p-5">
        <p className="text-sm text-muted">
          Keys for outside services (shipping, accounting, calendars…). They’re only ever added to requests going to their own host, by the sandbox — the code the assistant writes never sees them, and they can’t be read back here.
        </p>
        {keys.length > 0 && (
          <ul className="divide-y divide-line-soft rounded-md border border-line">
            {keys.map((k) => (
              <li key={k.name} className="flex h-10 items-center gap-3 px-3 text-sm">
                <span className="num font-medium">{k.name}</span>
                <span className="flex-1 truncate text-muted">{k.host} · {k.header}</span>
                <button type="button" className="rounded-md p-1.5 text-muted hover:bg-ground hover:text-ink" disabled={busy} onClick={() => start(() => remove(k.name))} aria-label={`Remove ${k.name}`}><Scissors className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        )}
        <form ref={formRef} onSubmit={keepTyped(action)} className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="label">Name</span><input name="name" className="input num uppercase" placeholder="SHIPPO" maxLength={40} required /></label>
          <label className="block"><span className="label">API host</span><input name="host" className="input" placeholder="api.goshippo.com" required /></label>
          <label className="block"><span className="label">Header</span><input name="header" className="input" defaultValue="Authorization" /></label>
          <div>
            <span className="label">Before the key</span>
            <input type="hidden" name="prefix" value={prefix} />
            <Select value={prefix} onChange={(v) => setPrefix(v as string)} ariaLabel="Before the key" options={[{ value: "Bearer ", label: "Bearer …" }, { value: "Token ", label: "Token …" }, { value: "ShippoToken ", label: "ShippoToken …" }, { value: "Basic ", label: "Basic …" }, { value: "none", label: "Nothing (key only)" }]} />
          </div>
          <label className="block sm:col-span-2"><span className="label">Key</span><input name="value" type="password" autoComplete="off" className="input num" required /></label>
          <div className="flex items-center justify-end gap-3 sm:col-span-2">
            {state.message && <p className={`text-[13px] ${state.ok ? "text-accent" : "text-red-700"}`}>{state.message}</p>}
            <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save key"}</button>
          </div>
        </form>
        </div>
      </section>

      <section className="card">
        <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Server code</h2>
        <div className="p-5">
        {functions.length === 0 ? (
          <p className="text-sm text-muted">None yet. Ask the assistant, e.g. “when an order is marked shipped, create a label in Shippo”.</p>
        ) : (
          <ul className="space-y-2">
            {functions.map((f) => (
              <li key={f.id} className="rounded-md border border-line px-3 py-2.5 text-sm">
                <p className="font-medium">{f.label}</p>
                <p className="text-[13px] text-muted">Can reach: {f.hosts.join(", ") || "only Tailor Waves"}</p>
                {f.webhookUrl && (
                  <p className="mt-1 flex items-center gap-2 text-xs text-muted">
                    Webhook: <code className="num truncate">{f.webhookUrl}</code>
                    <button type="button" className="rounded-md p-1 hover:bg-ground" onClick={() => void navigator.clipboard?.writeText(f.webhookUrl!)} aria-label="Copy webhook URL"><Copy className="h-3.5 w-3.5" /></button>
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
        </div>
      </section>

      {runs.length > 0 && (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Recent runs</h2>
          <ul className="divide-y divide-line-soft text-sm">
            {runs.map((r) => (
              <li key={r.id} className="px-4 py-2.5">
                <div className="flex items-center gap-2">
                  <span className={`h-1.5 w-1.5 rounded-[2px] ${r.status === "ok" ? "bg-ok" : r.status === "error" ? "bg-bad" : "bg-warn"}`} />
                  <span className="font-medium">{fnLabel(r.function_id)}</span>
                  <span className="text-muted">· {r.trigger} · <span className="num text-xs">{when(r.started_at)}</span></span>
                </div>
                {r.error && <p className="mt-1 text-red-700">{r.error}</p>}
                {r.logs.length > 0 && <pre className="mt-1 max-h-24 overflow-auto num rounded-md border border-line-soft bg-ground px-3 py-2 text-xs">{r.logs.join("\n")}</pre>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
