"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

/** A private value (alarm code, lockbox): dots until tapped, hidden again on a second tap. */
export function Secret({ text }: { text: string }) {
  const [shown, setShown] = useState(false);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        setShown((s) => !s);
      }}
      className="inline-flex items-center gap-1.5 rounded border border-line-soft bg-ground px-1.5 text-sm leading-[22px] hover:text-ink"
      aria-label={shown ? "Hide" : "Show private value"}
    >
      {shown ? <EyeOff className="h-3.5 w-3.5 text-muted" /> : <Eye className="h-3.5 w-3.5 text-muted" />}
      <span className={shown ? "num font-medium" : "tracking-widest text-muted"}>{shown ? text : "••••••"}</span>
    </button>
  );
}
