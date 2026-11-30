"use client";

import { useEffect, useState, useTransition } from "react";
import { Select } from "@/components/ui/Select";
import type { LineStatus } from "@/whatsapp/core";

type State = { ok?: boolean; message?: string };
type FoundNumber = { phone: string; label: string; locality: string | null; region: string | null };

declare global {
  interface Window {
    FB?: { init(o: object): void; login(cb: (r: unknown) => void, o: object): void };
    fbAsyncInit?: () => void;
  }
}

const STATUS: Record<LineStatus, string> = {
  none: "Not set up",
  number_ready: "Texts are on — connect the number to WhatsApp too",
  registering: "Waiting for WhatsApp to approve your number",
  online: "WhatsApp is on",
  offline: "WhatsApp is offline",
  failed: "Setup failed",
};

/** Meta's Embedded Signup popup; resolves with the WhatsApp Business Account id. */
function embeddedSignup(appId: string, configId: string, solutionId?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const onMessage = (e: MessageEvent) => {
      if (!/facebook\.com$/.test(new URL(e.origin).hostname)) return;
      try {
        const data = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
        if (data?.type !== "WA_EMBEDDED_SIGNUP") return;
        window.removeEventListener("message", onMessage);
        if (data.event === "FINISH" || data.event === "FINISH_ONLY_WABA") resolve(String(data.data?.waba_id));
        else reject(new Error(data.event === "CANCEL" ? "Signup was cancelled" : "Signup didn’t finish"));
      } catch {
        /* not ours */
      }
    };
    window.addEventListener("message", onMessage);
    const run = () => {
      window.FB!.init({ appId, autoLogAppEvents: true, xfbml: false, version: "v23.0" });
      window.FB!.login(() => {}, {
        config_id: configId,
        response_type: "code",
        override_default_response_type: true,
        extras: { sessionInfoVersion: "3", featureType: "only_waba_sharing", ...(solutionId ? { setup: { solutionID: solutionId } } : {}) },
      });
    };
    if (window.FB) return run();
    window.fbAsyncInit = run;
    const s = document.createElement("script");
    s.src = "https://connect.facebook.net/en_US/sdk.js";
    s.async = true;
    s.crossOrigin = "anonymous";
    s.onerror = () => reject(new Error("Couldn’t load Facebook’s signup"));
    document.body.appendChild(s);
  });
}

export function WhatsAppSettings({
  configured,
  meta,
  businessName,
  line,
  templates,
  find,
  buy,
  connect,
  refresh,
  latestCode,
}: {
  configured: boolean;
  meta: { appId: string; configId: string; solutionId?: string } | null;
  businessName: string;
  line: { phone: string | null; status: LineStatus; displayName: string | null; lastError: string | null } | null;
  templates: { key: string; name: string; status: string }[];
  find: (country: "CA" | "US", areaCode?: number) => Promise<FoundNumber[]>;
  buy: (phone: string) => Promise<State>;
  connect: (wabaId: string, displayName: string) => Promise<State>;
  /** The latest verification code texted to the business number, while connecting. */
  latestCode?: () => Promise<string | null>;
  refresh: () => Promise<State>;
}) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [country, setCountry] = useState<"CA" | "US">("CA");
  const [area, setArea] = useState("");
  const [found, setFound] = useState<FoundNumber[] | null>(null);
  const [name, setName] = useState(line?.displayName ?? businessName);
  const [waba, setWaba] = useState("");
  const status: LineStatus = line?.status ?? "none";
  const run = (f: () => Promise<State | void>) => start(async () => {
    setError(null);
    try {
      const r = await f();
      if (r && r.ok === false) setError(r.message ?? "Something went wrong.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    }
  });

  if (!configured)
    return <div className="rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">WhatsApp isn’t enabled on this server yet. Until then, automations send email.</div>;

  return (
    <div className="space-y-5">
      <section className="card">
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <span className={`h-2 w-2 rounded-full ${status === "online" ? "bg-ok" : status === "none" ? "bg-faint" : status === "failed" || status === "offline" ? "bg-bad" : "bg-warn"}`} />
          <p className="flex-1 text-sm font-semibold">{STATUS[status]}</p>
          {line?.phone && <span className="num text-[13px] text-muted">{line.phone}</span>}
          {(status === "registering" || status === "online" || status === "offline") && (
            <button type="button" className="btn-ghost px-2.5 py-1 text-xs" disabled={busy} onClick={() => run(refresh)}>{busy ? "Checking…" : "Check again"}</button>
          )}
        </div>
        <div className="space-y-3 p-5">
        <p className="text-sm text-muted">
          Your business gets its own phone number. Texts work as soon as you have it: reminders and confirmations go out, and replies land in your Inbox.
          Connect it to WhatsApp too and customers can message you there — the assistant answers questions, books and cancels, and hands anything else to you.
        </p>
        {line?.lastError && <p className="text-sm text-red-700">{line.lastError}</p>}
        </div>
      </section>

      {status === "none" && (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">1. Get your business number</h2>
          <div className="space-y-4 p-5">
          <p className="text-sm text-muted">A local number in your area, about $1.50 a month. It’s yours: texts and WhatsApp both use it.</p>
          <div className="flex flex-wrap gap-2">
            <Select className="w-44" value={country} onChange={(v) => setCountry(v as "CA" | "US")} ariaLabel="Country" options={[{ value: "CA", label: "Canada" }, { value: "US", label: "United States" }]} />
            <input className="input num w-32" inputMode="numeric" placeholder="Area code" value={area} onChange={(e) => setArea(e.target.value.replace(/\D/g, "").slice(0, 3))} aria-label="Area code" />
            <button type="button" className="btn-primary" disabled={busy} onClick={() => run(async () => setFound(await find(country, area ? Number(area) : undefined)))}>Find numbers</button>
          </div>
          {found && found.length === 0 && <p className="text-sm text-muted">No numbers there — try another area code.</p>}
          {found && found.length > 0 && (
            <ul className="divide-y divide-line-soft rounded-md border border-line">
              {found.map((n) => (
                <li key={n.phone} className="flex h-10 items-center gap-3 px-3 text-sm">
                  <span className="flex-1"><span className="num">{n.label}</span> <span className="text-muted">{[n.locality, n.region].filter(Boolean).join(", ")}</span></span>
                  <button type="button" className="btn-ghost px-2.5 py-1 text-xs" disabled={busy} onClick={() => run(() => buy(n.phone))}>Use this number</button>
                </li>
              ))}
            </ul>
          )}
          </div>
        </section>
      )}

      {(status === "number_ready" || status === "failed") && (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">2. Connect it to WhatsApp</h2>
          <div className="space-y-4 p-5">
          <p className="text-sm text-muted">Sign in with Facebook to create your WhatsApp Business profile. WhatsApp texts a 6-digit code to {line?.phone} — it shows up right here for you to type into the Facebook window.</p>
          {latestCode && <VerificationCode load={latestCode} />}
          <label className="block">
            <span className="label">Name customers see</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
          </label>
          {meta ? (
            <button type="button" className="btn-primary" disabled={busy || !name.trim()} onClick={() => run(async () => connect(await embeddedSignup(meta.appId, meta.configId, meta.solutionId), name))}>
              Continue with Facebook
            </button>
          ) : (
            <div className="flex flex-wrap gap-2">
              <input className="input num flex-1" placeholder="WhatsApp Business Account id" value={waba} onChange={(e) => setWaba(e.target.value)} aria-label="WhatsApp Business Account id" />
              <button type="button" className="btn-primary" disabled={busy || !waba || !name.trim()} onClick={() => run(() => connect(waba, name))}>Connect</button>
            </div>
          )}
          </div>
        </section>
      )}

      {status === "online" && (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Message templates</h2>
          <div className="space-y-3 p-5">
          <p className="text-sm text-muted">WhatsApp has to approve the messages you send first (reminders, review requests…). This usually takes minutes, sometimes a day.</p>
          {templates.length === 0 ? (
            <button type="button" className="btn-primary" disabled={busy} onClick={() => run(refresh)}>Submit templates</button>
          ) : (
            <ul className="divide-y divide-line-soft rounded-md border border-line">
              {templates.map((t) => (
                <li key={t.key} className="flex h-10 items-center justify-between px-3 text-sm">
                  <span>{t.name}</span>
                  <span className={`inline-flex items-center gap-1.5 rounded px-1.5 text-xs font-medium leading-[18px] ${t.status === "approved" ? "bg-[color-mix(in_srgb,var(--ok)_11%,var(--card))] text-[color-mix(in_srgb,var(--ok)_85%,var(--ink))]" : t.status === "rejected" ? "bg-red-50 text-red-800" : "bg-line-soft text-muted"}`}><span aria-hidden className="h-1.5 w-1.5 rounded-[2px] bg-current" />{t.status}</span>
                </li>
              ))}
            </ul>
          )}
          </div>
        </section>
      )}
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
    </div>
  );
}

/** Watches for WhatsApp's verification code texted to the business number (every few seconds). */
function VerificationCode({ load }: { load: () => Promise<string | null> }) {
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const tick = async () => {
      const c = await load().catch(() => null);
      if (live && c) setCode(c);
    };
    void tick();
    const t = setInterval(tick, 4000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [load]);
  return code ? (
    <p className="rounded-md bg-accent-tint px-3 py-2.5 text-sm text-accent">
      Your WhatsApp code: <span className="num ml-1 text-lg font-medium tracking-widest">{code}</span>
    </p>
  ) : (
    <p className="text-xs text-muted">Waiting for WhatsApp’s code… it appears here a few seconds after Facebook sends it.</p>
  );
}
