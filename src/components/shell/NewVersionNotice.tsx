"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { isNewerBuild } from "./newVersion";

const LOADED = process.env.NEXT_PUBLIC_BUILD_ID;
const EVERY_MS = 2 * 60 * 1000;

/**
 * An open tab keeps using the version it loaded, assistant included, until it reloads. When a new
 * version is live, say so with a Reload button (never reload by itself: a form may be half filled).
 */
export function NewVersionNotice() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!LOADED) return;
    let stopped = false;
    const check = async () => {
      if (stopped || document.visibilityState !== "visible") return;
      try {
        const r = await fetch("/api/version", { cache: "no-store" });
        const { build } = (await r.json()) as { build?: unknown };
        if (!stopped && isNewerBuild(LOADED, build)) setReady(true);
      } catch {
        // Offline or a blip: try again at the next check.
      }
    };
    const timer = setInterval(check, EVERY_MS);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, []);
  if (!ready) return null;
  return (
    <div role="status" className="fixed bottom-4 left-4 z-50 flex items-center gap-3 rounded-lg border border-line bg-card px-4 py-3 text-sm shadow-lg">
      <span>A new version of Tailor Waves is ready.</span>
      <button type="button" className="btn-primary inline-flex items-center gap-1.5 px-3 py-1 text-[13px]" onClick={() => window.location.reload()}>
        <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Reload
      </button>
    </div>
  );
}
