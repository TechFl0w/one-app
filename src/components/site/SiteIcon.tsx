"use client";

import { DynamicIcon, type IconName } from "lucide-react/dynamic";

/** An icon the owner picked from the icon library, by its name ("leaf"). Loads on its own, so pages stay light. */
export function SiteIcon({ name, className, strokeWidth = 1.75 }: { name: string; className?: string; strokeWidth?: number }) {
  return <DynamicIcon name={name as IconName} className={className} strokeWidth={strokeWidth} aria-hidden fallback={() => <span aria-hidden className={`inline-block ${className ?? ""}`} />} />;
}
