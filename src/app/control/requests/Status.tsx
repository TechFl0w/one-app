"use client";

import { useState, useTransition } from "react";
import { Select } from "@/components/ui/Select";
import type { RequestStatus } from "@/engine/featureRequests";
import { markRequests } from "./actions";

const OPTIONS: { value: RequestStatus; label: string }[] = [
  { value: "new", label: "New" },
  { value: "planned", label: "Planned" },
  { value: "done", label: "Built" },
  { value: "declined", label: "Not doing" },
];

/**
 * The status of a requested feature (all requests with its topic). Choosing Built asks for a short
 * message first: every business that asked gets it as a notice, and its assistant brings it up.
 */
export function Status({ topic, status, waiting }: { topic: string; status: RequestStatus; waiting: number }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [built, setBuilt] = useState(false);
  const [note, setNote] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const save = (s: RequestStatus, resolution?: string) =>
    start(async () => {
      setError(null);
      const r = await markRequests(topic, s, resolution);
      if (!r.ok) return setError(r.error);
      setBuilt(false);
      if (s === "done") setDone(r.told ? `Told ${r.told} business${r.told > 1 ? "es" : ""}.` : "Marked built.");
    });
  return (
    // Inside a <summary>: a click here must not open or close the row.
    <span className="inline-flex flex-wrap items-center gap-2" onClick={(e) => e.preventDefault()} onKeyDown={(e) => e.key === " " && e.stopPropagation()}>
      {built ? (
        <>
          <input
            autoFocus
            className="input h-8 w-72 text-sm"
            maxLength={300}
            placeholder="Message to owners, e.g. “Ask the assistant to connect it.”"
            aria-label="Message to owners"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), save("done", note))}
          />
          <button type="button" className="btn-primary px-3 py-1 text-[13px]" disabled={pending} onClick={() => save("done", note)}>
            {waiting ? `Mark built · tell ${waiting}` : "Mark built"}
          </button>
          <button type="button" className="btn-ghost px-2 py-1 text-[13px]" disabled={pending} onClick={() => setBuilt(false)}>Cancel</button>
        </>
      ) : (
        <Select size="sm" value={status} ariaLabel={`Status of ${topic}`} options={OPTIONS} onChange={(v) => (v === "done" ? setBuilt(true) : !pending && save(v as RequestStatus))} />
      )}
      {done && <span className="text-xs text-accent">{done}</span>}
      {error && <span className="text-xs text-red-700">{error}</span>}
    </span>
  );
}
