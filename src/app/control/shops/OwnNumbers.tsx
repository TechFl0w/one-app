"use client";

import { useState, useTransition } from "react";
import type { OwnNumberRow } from "@/server/staffTexts";
import { setNumberRegistered } from "./actions";

const nice = (e164: string) => (/^\+1\d{10}$/.test(e164) ? `(${e164.slice(2, 5)}) ${e164.slice(5, 8)}-${e164.slice(8)}` : e164);

/**
 * Shops' own numbers (the local number add-on). Each must be registered with the carriers in Twilio
 * (Canada 10DLC, or A2P 10DLC for US numbers, in that shop's sub-account) before it texts staff; mark it
 * here once Twilio approves it. Until then the shop's staff texts go from Tailor Waves' toll-free number.
 */
export function OwnNumbers({ rows }: { rows: OwnNumberRow[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!rows.length) return null;
  return (
    <section className="card">
      <div className="border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold">Shops’ own numbers</h2>
        <p className="text-[13px] text-muted">
          Register each new number with the phone companies in Twilio (the shop’s sub-account › the number › Finish setting up), then mark it registered here. Until then that shop’s staff texts go from Tailor Waves’ number.
        </p>
      </div>
      <ul className="divide-y divide-line-soft">
        {rows.map((r) => (
          <li key={r.businessId} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
            <span className="min-w-0 flex-1 truncate font-medium">{r.shop}</span>
            <span className="font-mono text-[13px] text-muted">{nice(r.phone)}</span>
            <span className={`rounded-md px-2 py-0.5 text-[12px] font-medium ${r.registeredAt ? "bg-accent/10 text-accent" : "bg-warn/10 text-warn"}`}>{r.registeredAt ? "Registered" : "Waiting for registration"}</span>
            <button
              type="button"
              className="btn-ghost cursor-pointer border border-line px-2.5 py-1 text-[13px]"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const res = await setNumberRegistered(r.businessId, !r.registeredAt);
                  if (!res.ok) setError(res.error ?? "That didn’t work.");
                })
              }
            >
              {r.registeredAt ? "Mark not registered" : "Mark registered"}
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="border-t border-line px-4 py-2.5 text-sm text-bad">{error}</p>}
    </section>
  );
}
