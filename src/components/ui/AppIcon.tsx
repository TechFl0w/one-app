import type { LucideIcon } from "lucide-react";
import { APP_MARKS, type AppId } from "./appMarks";

/** Brand colours light enough that a white mark wouldn't show (Mailchimp's yellow): the mark goes dark. */
function lightBrand(hex: string): boolean {
  const n = parseInt(hex, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 186;
}

export function isAppId(id: string | undefined | null): id is AppId {
  return !!id && Object.prototype.hasOwnProperty.call(APP_MARKS, id);
}

const SIZE = { sm: "h-6 w-6 rounded-[5px] [&>svg]:h-3.5 [&>svg]:w-3.5", md: "h-8 w-8 rounded-md [&>svg]:h-4 [&>svg]:w-4", lg: "h-10 w-10 rounded-lg [&>svg]:h-5 [&>svg]:w-5" };

/**
 * An integration's own icon, so owners spot the app at a glance: the brand's mark on its brand colour.
 * Every connection card, list row and catalog tile uses this. For something with no brand (Email, your
 * website, an export) pass `fallback`, a plain icon on the usual neutral tile.
 */
export function AppIcon({ app, fallback: Fallback, size = "md", className = "" }: { app?: AppId | string | null; fallback?: LucideIcon; size?: keyof typeof SIZE; className?: string }) {
  const base = `flex shrink-0 items-center justify-center ${SIZE[size]} ${className}`;
  if (isAppId(app)) {
    const m = APP_MARKS[app];
    return (
      <span className={base} style={{ background: `#${m.hex}`, color: lightBrand(m.hex) ? "#18191a" : "#ffffff" }} title={m.title}>
        <svg viewBox="0 0 24 24" fill="currentColor" role="img" aria-label={m.title}>
          <path d={m.path} />
        </svg>
      </span>
    );
  }
  return (
    <span className={`${base} border border-line bg-ground text-muted`} aria-hidden>
      {Fallback ? <Fallback /> : null}
    </span>
  );
}
