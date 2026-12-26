"use client";

import { useState, useTransition } from "react";
import { decideBug } from "./actions";

/** Buttons on a bug fix request: have Claude Code fix it, mark it not a bug, or sort it again. */
export function BugActions({ id, show }: { id: string; show: ("fix" | "not_bug" | "reopen")[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const go = (a: "fix" | "not_bug" | "reopen") =>
    start(async () => {
      setError(null);
      const r = await decideBug(id, a);
      if (!r.ok) setError(r.error);
    });
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {show.includes("fix") && (
        <button type="button" disabled={pending} onClick={() => go("fix")} className="rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-on-accent hover:bg-accent-hover disabled:opacity-60">
          Fix it
        </button>
      )}
      {show.includes("not_bug") && (
        <button type="button" disabled={pending} onClick={() => go("not_bug")} className="rounded-md border border-line bg-card px-2.5 py-1 text-xs font-medium text-ink hover:bg-ground disabled:opacity-60">
          Not a bug
        </button>
      )}
      {show.includes("reopen") && (
        <button type="button" disabled={pending} onClick={() => go("reopen")} className="rounded-md px-2 py-1 text-xs text-muted underline hover:text-ink disabled:opacity-60">
          Sort again
        </button>
      )}
      {error && <span className="text-xs text-bad">{error}</span>}
    </span>
  );
}
