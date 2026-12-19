"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SuperAdminMark } from "./SuperAdminMark";

export interface SettingsTab {
  href: string;
  label: string;
  /** Pages that open from this tab (it stays underlined on them). */
  also?: string[];
  /** Shown to super admins only; marked so they know shop owners don't see it. */
  superAdmin?: boolean;
}

/** Settings sections as tabs across the top, so owners never scroll to find one. */
export function SettingsTabs({ tabs }: { tabs: SettingsTab[] }) {
  const pathname = usePathname();
  // The longest matching tab wins (General is the settings root).
  // The underline is an inset shadow, not a border, so the scrolling row doesn't clip the active tab's 2px line.
  const under = (p: string) => pathname === p || pathname.startsWith(`${p}/`);
  const active = [...tabs].sort((a, b) => b.href.length - a.href.length).find((t) => under(t.href) || t.also?.some(under))?.href;
  return (
    <nav aria-label="Settings" className="mx-auto -mt-2 mb-6 flex max-w-3xl gap-5 overflow-x-auto shadow-[inset_0_-1px_0_var(--line)]">
      {tabs.map((t) => {
        const on = t.href === active;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={`shrink-0 whitespace-nowrap border-b-2 py-2.5 text-sm font-medium transition-colors ${on ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"}`}
          >
            {t.label}
            {t.superAdmin && <SuperAdminMark compact />}
          </Link>
        );
      })}
    </nav>
  );
}
