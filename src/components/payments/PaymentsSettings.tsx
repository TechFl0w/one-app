"use client";

import { keepTyped } from "@/lib/keepTyped";
import { useActionState, useState, useTransition } from "react";
import { loadConnectAndInitialize } from "@stripe/connect-js";
import { ConnectAccountOnboarding, ConnectComponentsProvider } from "@stripe/react-connect-js";
import type { Scheduling } from "@/schema/blueprint";

type ConnectInstance = ReturnType<typeof loadConnectAndInitialize>;

/** Stripe's embedded form can't read our CSS, so hand it the live theme tokens (light or dark). */
function themeVariables() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim() || undefined;
  return { colorPrimary: v("--accent"), colorBackground: v("--card"), colorText: v("--ink"), colorBorder: v("--line"), fontFamily: "Inter, sans-serif", borderRadius: "6px" };
}

/** Payments setup: Stripe's embedded onboarding, account status, and the deposit rule. */
export function PaymentsSettings({
  publishableKey,
  status,
  deposit,
  canHold,
  getSecret,
  refresh,
  saveDeposit,
  showDeposits = true,
}: {
  publishableKey: string | null;
  status: { connected: boolean; chargesEnabled: boolean; payoutsEnabled: boolean };
  deposit: Scheduling["deposit"] | null;
  canHold: boolean;
  getSecret: () => Promise<{ ok: true; secret: string } | { ok: false; error: string }>;
  refresh: () => Promise<{ ok: true } | { ok: false; error: string }>;
  saveDeposit: (prev: { message?: string; ok?: boolean }, form: FormData) => Promise<{ message?: string; ok?: boolean }>;
  /** Setup shows only the Stripe part; deposits wait in Settings › Payments. */
  showDeposits?: boolean;
}) {
  const [connect, setConnect] = useState<ConnectInstance | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();
  const [saved, saveAction, saving] = useActionState(saveDeposit, {});
  const [kind, setKind] = useState<string>(deposit?.kind ?? "none");

  /** "Check again" and leaving Stripe's form: show the reason when Stripe can't be reached. */
  const recheck = (after?: () => void) =>
    startRefresh(async () => {
      let res: Awaited<ReturnType<typeof refresh>>;
      try {
        res = await refresh();
      } catch {
        res = { ok: false, error: "Couldn’t reach Tailor Waves. Check your connection and try again." };
      }
      setError(res.ok ? null : res.error);
      after?.();
    });

  const start = () => {
    if (!publishableKey) return;
    setError(null);
    setConnect(
      loadConnectAndInitialize({
        publishableKey,
        fetchClientSecret: async () => {
          let res: Awaited<ReturnType<typeof getSecret>>;
          try {
            res = await getSecret();
          } catch {
            res = { ok: false, error: "Couldn’t reach Tailor Waves. Check your connection and try again." };
          }
          if (!res.ok) {
            setError(res.error);
            setConnect(null);
            throw new Error(res.error);
          }
          return res.secret;
        },
        appearance: { variables: themeVariables() },
      }),
    );
  };

  const ready = status.chargesEnabled;
  return (
    <div className="space-y-5">
      <section className="card">
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <span className={`h-2 w-2 rounded-full ${ready ? "bg-ok" : status.connected ? "bg-warn" : "bg-faint"}`} />
          <p className="flex-1 text-sm font-semibold">
            {ready ? "Payments are on" : status.connected ? "Almost there — Stripe needs a few more details" : "Not connected yet"}
          </p>
          {status.connected && (
            <button type="button" className="btn-ghost px-2.5 py-1 text-xs" disabled={refreshing} onClick={() => recheck()}>
              {refreshing ? "Checking…" : "Check again"}
            </button>
          )}
        </div>
        <div className="space-y-4 p-5">
        <p className="text-sm text-muted">
          Take deposits, send payment links and charge rent automatically. Money goes straight to your own Stripe account
          {status.payoutsEnabled ? " and is paid out to your bank." : "."} Already use Stripe? You can sign in during setup.
        </p>
        {!publishableKey ? (
          <p className="rounded-lg border border-dashed border-line px-4 py-3 text-sm text-muted">Payments aren’t enabled on this server yet. Until then, take payment in person or send your own payment links.</p>
        ) : connect ? (
          <div className="rounded-md border border-line p-2">
            <ConnectComponentsProvider connectInstance={connect}>
              <ConnectAccountOnboarding onExit={() => recheck(() => setConnect(null))} />
            </ConnectComponentsProvider>
          </div>
        ) : (
          !ready && (
            <button type="button" className="btn-primary" onClick={start}>
              {status.connected ? "Continue Stripe setup" : "Connect Stripe"}
            </button>
          )
        )}
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
        </div>
      </section>

      {showDeposits && (
      <form onSubmit={keepTyped(saveAction)} className="card">
        <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Deposits for online bookings</h2>
        <div className="space-y-4 p-5">
        {!canHold && <p className="text-sm text-muted">Your booking setup has no “awaiting deposit” status yet — ask the assistant to add one before turning deposits on.</p>}
        <fieldset className="space-y-2 text-sm">
          {[["none", "No deposit"], ["percent", "A percentage of the price"], ["fixed", "A fixed amount"]].map(([v, l]) => (
            <label key={v} className="flex items-center gap-2">
              <input type="radio" name="kind" value={v} checked={kind === v} onChange={() => setKind(v)} className="accent-[var(--accent)]" disabled={v !== "none" && !canHold} />
              {l}
            </label>
          ))}
        </fieldset>
        {kind !== "none" && (
          <div className="max-w-40">
            <label className="label" htmlFor="value">{kind === "percent" ? "Percent" : "Amount"}</label>
            <input id="value" name="value" type="number" min="1" step={kind === "percent" ? "1" : "0.01"} max={kind === "percent" ? 100 : undefined} defaultValue={deposit?.value ?? (kind === "percent" ? 20 : 10)} className="input num" required />
          </div>
        )}
        <p className="text-xs text-muted">Customers pay on Stripe right after picking a time; the time is held for 30 minutes meanwhile. {ready ? "" : "Deposits start once payments are on."}</p>
        </div>
        <div className="flex items-center justify-end gap-3 border-t border-line px-4 py-3">
          {saved.message && <p className={`text-[13px] ${saved.ok ? "text-accent" : "text-red-700"}`} role="status">{saved.message}</p>}
          <button className="btn-primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
        </div>
      </form>
      )}
    </div>
  );
}
