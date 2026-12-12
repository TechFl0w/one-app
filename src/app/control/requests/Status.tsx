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

/** The status of a requested feature (all requests with its topic). */
export function Status({ topic, status }: { topic: string; status: RequestStatus }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    // Inside a <summary>: a click here must not open or close the row.
    <span className="inline-flex items-center gap-2" onClick={(e) => e.preventDefault()}>
      <Select
        value={status}
        size="sm"
        ariaLabel={`Status of ${topic}`}
        options={OPTIONS}
        onChange={(v) =>
          !pending &&
          start(async () => {
            setError(null);
            const r = await markRequests(topic, v as RequestStatus);
            if (!r.ok) setError(r.error);
          })
        }
      />
      {error && <span className="text-xs text-red-700">{error}</span>}
    </span>
  );
}
