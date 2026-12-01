"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import type { SocialAccount, StatsView as Stats } from "@/server/social";
import { NETWORKS, NetworkMark } from "./networks";

const n = (v: number) => v.toLocaleString("en", { maximumFractionDigits: 1 });

/** Followers (with the change over about four weeks) and each network's own numbers for the last 28 days. */
export function StatsView(props: { accounts: SocialAccount[]; stats: Stats[]; timezone: string; canManage: boolean; refresh: () => Promise<{ ok: boolean; errors: string[] }> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<string[]>([]);
  const total = props.stats.reduce((a, s) => a + (s.followers ?? 0), 0);
  const withFollowers = props.stats.filter((s) => s.followers != null).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        {withFollowers > 1 && (
          <div className="card min-w-44 p-4">
            <p className="text-xs text-muted">Followers, all accounts</p>
            <p className="num mt-1 text-[28px] font-semibold leading-none">{n(total)}</p>
          </div>
        )}
        <div className="ml-auto flex items-center gap-2">
          {props.canManage && (
            <button
              type="button"
              disabled={pending}
              className="btn-ghost px-3 py-1.5 text-sm"
              onClick={() => start(async () => {
                const r = await props.refresh();
                setErrors(r.errors);
                router.refresh();
              })}
            >
              <RefreshCw className={`h-4 w-4 ${pending ? "animate-spin" : ""}`} /> {pending ? "Updating…" : "Update now"}
            </button>
          )}
        </div>
      </div>
      {errors.length > 0 && <ul className="rounded-md bg-amber-50 px-3 py-2 text-[13px] text-amber-900">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      {props.accounts.map((a) => {
        const s = props.stats.find((x) => x.accountId === a.id);
        const delta = s?.followers != null && s.followersBefore != null ? s.followers - s.followersBefore : null;
        return (
          <section key={a.id} className="card p-4" aria-label={`${a.name} stats`}>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <NetworkMark provider={a.provider} picture={a.pictureUrl} size={28} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{a.name}</p>
                <p className="text-xs text-muted">{NETWORKS[a.provider].name}{s?.fetchedAt ? ` · updated ${new Date(s.fetchedAt).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short", timeZone: props.timezone })}` : ""}</p>
              </div>
              {a.url && <a href={a.url} target="_blank" rel="noreferrer" className="text-xs text-accent hover:underline">Open {NETWORKS[a.provider].short}</a>}
            </div>
            {!a.ok && <p className="mb-2 text-xs text-red-700">{a.error ?? "Needs connecting again"} — in Settings › Integrations.</p>}
            {!s ? (
              <p className="text-sm text-muted">No numbers yet — they come in within a few minutes of connecting.</p>
            ) : (
              <>
                <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                  {s.followers != null && (
                    <div className="rounded-md border border-line-soft bg-ground p-3">
                      <dt className="text-xs text-muted">Followers</dt>
                      <dd className="num mt-1 text-xl font-semibold">{n(s.followers)}</dd>
                      {delta != null && <dd className="num mt-0.5 text-xs text-muted">{delta > 0 ? "▲ +" : delta < 0 ? "▼ −" : "± "}{n(Math.abs(delta))} in ~4 weeks</dd>}
                    </div>
                  )}
                  {s.metrics.map((m) => (
                    <div key={m.key} className="rounded-md border border-line-soft bg-ground p-3">
                      <dt className="text-xs text-muted">{m.label}</dt>
                      <dd className="num mt-1 text-xl font-semibold">{m.key === "rating" ? `${n(m.value)} ★` : n(m.value)}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-2 text-xs text-muted">{s.note ?? "Last 28 days, except followers."}</p>
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
