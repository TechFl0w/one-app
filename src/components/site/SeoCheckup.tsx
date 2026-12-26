"use client";

import { keepTyped } from "@/lib/keepTyped";
import { useActionState } from "react";
import type { Finding, FindingLevel } from "@/engine/seo";
import type { PageCheck } from "@/app/b/[businessId]/website/search/actions";

const BADGE = "inline-flex items-center rounded px-1.5 text-xs font-medium leading-[18px] whitespace-nowrap";
const LEVEL: Record<FindingLevel, { label: string; cls: string }> = {
  problem: { label: "Fix", cls: "bg-bad/10 text-bad" },
  improve: { label: "Improve", cls: "bg-warn/10 text-warn" },
  good: { label: "Good", cls: "bg-[color-mix(in_srgb,var(--ok)_11%,var(--card))] text-[color-mix(in_srgb,var(--ok)_85%,var(--ink))]" },
};

/** A checkup score out of 100. */
export function SeoScore({ score, label }: { score: number; label: string }) {
  const tone = score >= 80 ? "text-ok" : score >= 55 ? "text-warn" : "text-bad";
  return (
    <div className="flex items-baseline gap-2">
      <span className={`num text-[32px] font-semibold tracking-[-0.02em] ${tone}`}>{score}</span>
      <span className="text-sm text-muted">/ 100 · {label}</span>
    </div>
  );
}

/** Findings, problems first; what's already good folded away. */
export function SeoFindings({ findings }: { findings: Finding[] }) {
  const todo = findings.filter((f) => f.level !== "good");
  const good = findings.filter((f) => f.level === "good");
  return (
    <div>
      {todo.length === 0 ? (
        <p className="text-sm text-muted">Nothing to fix here.</p>
      ) : (
        <ul className="divide-y divide-line">
          {todo.map((f, i) => (
            <li key={i} className="flex gap-3 py-3">
              <span className={`${BADGE} mt-0.5 ${LEVEL[f.level].cls}`}>{LEVEL[f.level].label}</span>
              <div className="min-w-0">
                <p className="text-sm font-medium">{f.title}</p>
                <p className="mt-0.5 text-[13px] text-muted">{f.detail}</p>
                {f.assistantCanFix && <p className="mt-1 text-xs text-accent">The assistant can do this for you: ask it in the chat.</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {good.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[13px] text-muted hover:text-ink">Already good ({good.length})</summary>
          <ul className="mt-2 space-y-1.5">
            {good.map((f, i) => (
              <li key={i} className="flex gap-3 text-[13px]">
                <span className={`${BADGE} ${LEVEL.good.cls}`}>{LEVEL.good.label}</span>
                <span className="min-w-0">
                  <span className="font-medium">{f.title}</span> <span className="text-muted">{f.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Check any public page (the live site, or a shop's current site elsewhere) as Google reads it. */
export function SeoPageCheck({ action, defaultUrl }: { action: (prev: PageCheck | null, form: FormData) => Promise<PageCheck | null>; defaultUrl?: string }) {
  const [res, run, pending] = useActionState(action, null);
  return (
    <div>
      <form onSubmit={keepTyped(run)} className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="seo-url">Website address</label>
        <input id="seo-url" name="url" type="text" inputMode="url" defaultValue={defaultUrl} placeholder="www.example.com" className="input min-w-0 flex-1" required />
        <button type="submit" className="btn-primary px-3 py-1.5 text-sm" disabled={pending}>{pending ? "Checking…" : "Check this page"}</button>
      </form>
      {res && "error" in res && <p role="alert" className="mt-3 rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">{res.error}</p>}
      {res && "score" in res && (
        <div className="mt-4 space-y-3">
          <SeoScore score={res.score} label={res.url} />
          {res.title && (
            <div className="rounded-md border border-line bg-ground p-3">
              <p className="text-xs text-muted">How it can look on Google</p>
              <p className="mt-1 truncate text-[15px] text-accent">{res.title}</p>
              {res.description && <p className="mt-0.5 line-clamp-2 text-[13px] text-muted">{res.description}</p>}
            </div>
          )}
          <SeoFindings findings={res.findings} />
        </div>
      )}
    </div>
  );
}
