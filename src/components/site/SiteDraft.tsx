"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { EditContext, useEditOptional, type EditContextValue } from "@/components/edit/editContext";
import type { Blueprint } from "@/schema/blueprint";
import type { Operation } from "@/schema/changeSet";

type Result = { ok?: boolean; message?: string };

/**
 * While drafting, the website editors work on the draft: they see the draft laid over the live
 * setup, and what they save goes into the draft (checked on the server like any change), never
 * to the live site. Everything else in the edit context is the app's own.
 */
export function DraftEditProvider({ blueprint, rev, save, children }: {
  /** The draft laid over the live setup. */
  blueprint: Blueprint;
  /** The draft the editors start from (a newer one elsewhere stops the save). */
  rev: number;
  save: (ops: Operation[], summary: string, rev: number) => Promise<string | null>;
  children: React.ReactNode;
}) {
  const outer = useEditOptional();
  const router = useRouter();
  const value = useMemo<EditContextValue | null>(
    () =>
      outer && {
        ...outer,
        blueprint,
        applyNow: async (ops: Operation[], summary: string) => {
          const err = await save(ops, summary, rev);
          if (!err) router.refresh();
          return err;
        },
      },
    [outer, blueprint, rev, save, router],
  );
  if (!value) return <>{children}</>;
  return <EditContext.Provider value={value}>{children}</EditContext.Provider>;
}

/** A button that runs a website action (after an inline yes when `question` is given) and shows how it went. */
export function DraftAction({ label, action, question, primary, disabled, done, className = "" }: {
  label: string;
  action: () => Promise<Result>;
  question?: string;
  primary?: boolean;
  disabled?: boolean;
  /** What to say when it worked (else nothing: the page changes). */
  done?: string;
  className?: string;
}) {
  const [pending, start] = useTransition();
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const router = useRouter();
  const run = () =>
    start(async () => {
      const r: Result = await action().catch((e: Error) => ({ message: e.message || "Something went wrong." }));
      setAsking(false);
      setResult(r.ok ? (done ? { ok: true, message: done } : null) : r);
      if (r.ok) router.refresh();
    });
  const cls = `${primary ? "btn-primary" : "btn-ghost"} px-3 py-1.5 text-sm ${className}`;
  if (asking)
    return (
      <span className="inline-flex flex-wrap items-center gap-2" role="alertdialog" aria-label={question}>
        <span className="text-[13px] text-muted">{question}</span>
        <button type="button" className="btn-primary px-3 py-1.5 text-sm" disabled={pending} onClick={run} autoFocus>
          {pending ? "Working…" : "Yes"}
        </button>
        <button type="button" className="btn-ghost px-3 py-1.5 text-sm" disabled={pending} onClick={() => setAsking(false)}>
          Cancel
        </button>
      </span>
    );
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {result?.message && <span role="status" className={`text-[13px] ${result.ok ? "text-accent" : "text-bad"}`}>{result.message}</span>}
      <button type="button" className={cls} disabled={pending || disabled} onClick={() => {
          setResult(null);
          if (question) setAsking(true);
          else run();
        }}>
        {pending ? "Working…" : label}
      </button>
    </span>
  );
}

/** Website › Check: the page as the draft makes it, or as visitors see it now. */
export function PreviewToggle({ draft, live, isNew }: { draft: React.ReactNode; live: React.ReactNode | null; isNew: boolean }) {
  const [show, setShow] = useState<"draft" | "live">("draft");
  const router = useRouter();
  const tab = (id: "draft" | "live", text: string, off?: boolean) => (
    <button type="button" role="tab" aria-selected={show === id} disabled={off} onClick={() => setShow(id)} className={`rounded-[4px] px-2.5 py-1 disabled:opacity-40 ${show === id ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`}>
      {text}
    </button>
  );
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-card">
      <div className="flex items-center gap-3 border-b border-line px-3 py-2">
        <div role="tablist" aria-label="Which version" className="inline-flex gap-0.5 rounded-md border border-line bg-rail p-0.5 text-xs font-medium">
          {tab("draft", "Draft")}
          {tab("live", isNew ? "Live (not there yet)" : "Live now", !live)}
        </div>
        <span className="text-xs text-muted">{show === "draft" ? "What visitors will see after you publish." : "What visitors see today."}</span>
      </div>
      {/* A preview: links stay put, except those to another of the site's pages, which open it here. */}
      <div className="max-h-[calc(100dvh-16rem)] min-h-[420px] overflow-y-auto" onClickCapture={(e) => {
        const a = (e.target as HTMLElement).closest("a");
        if (!a) return;
        e.preventDefault();
        const href = a.getAttribute("href") ?? "";
        if (href.startsWith("/") && href.includes("view=check")) router.push(href);
      }}>
        {show === "draft" ? draft : live}
      </div>
    </div>
  );
}
