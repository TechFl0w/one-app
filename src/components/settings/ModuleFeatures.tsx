"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

type Result = { ok?: boolean; message?: string };

/** Settings › More for your shop: features made after this app was, each added in one tap. */
export function ModuleFeatures({ features, add }: { features: { id: string; label: string; description: string }[]; add: (id: string) => Promise<Result> }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, Result>>({});
  return (
    <ul className="divide-y divide-line">
      {features.map((f) => (
        <li key={f.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{f.label}</p>
            <p className="mt-0.5 text-[13px] text-muted">{f.description}</p>
            {done[f.id]?.message && <p className={`mt-1 text-xs ${done[f.id].ok ? "text-emerald-700" : "text-red-700"}`}>{done[f.id].message}</p>}
          </div>
          <button
            type="button"
            disabled={busy !== null || !!done[f.id]?.ok}
            onClick={async () => {
              setBusy(f.id);
              const r = await add(f.id);
              setBusy(null);
              setDone((d) => ({ ...d, [f.id]: r }));
              if (r.ok) router.refresh();
            }}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-on-accent hover:bg-accent-hover disabled:opacity-60"
          >
            <Plus className="h-4 w-4" aria-hidden /> {busy === f.id ? "Adding…" : done[f.id]?.ok ? "Added" : "Add"}
          </button>
        </li>
      ))}
    </ul>
  );
}
