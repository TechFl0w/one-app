"use client";

import { useEffect } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { applyThemeMode, type ThemeMode } from "@/theme/mode";
import { useThemeMode } from "@/theme/useMode";

const OPTIONS: { mode: ThemeMode; label: string; Icon: typeof Sun }[] = [
  { mode: "light", label: "Light", Icon: Sun },
  { mode: "dark", label: "Dark", Icon: Moon },
  { mode: "system", label: "Match device", Icon: Monitor },
];

/** Light / dark / match device, for this person on this device. */
export function ThemeToggle() {
  const mode = useThemeMode();
  // In "match device", follow the OS when it switches (e.g. at sunset).
  useEffect(() => {
    if (mode !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const on = () => applyThemeMode("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [mode]);
  return (
    <div role="radiogroup" aria-label="Appearance" className="inline-flex gap-0.5 rounded-md border border-line bg-ground p-0.5">
      {OPTIONS.map(({ mode: m, label, Icon }) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={mode === m}
          title={label}
          aria-label={label}
          onClick={() => applyThemeMode(m)}
          className={`rounded-[4px] p-1 transition-colors ${mode === m ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-faint hover:text-ink"}`}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden />
        </button>
      ))}
    </div>
  );
}
