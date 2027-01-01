"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ListChecks } from "lucide-react";

/** A labelled group of links under the pages in the side menu (Messages, Website, …). */
export function SideGroup({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-px">
      {label && <p className="px-2.5 pb-0.5 text-[10.5px] leading-4 font-medium uppercase tracking-[0.06em] text-faint">{label}</p>}
      {children}
    </div>
  );
}

/** One link in a side-menu group; it shows as open on its own page and the pages under it. */
export function SideLink({ href, icon, badge, children }: { href: string; icon: React.ReactNode; badge?: React.ReactNode; children: React.ReactNode }) {
  const pathname = usePathname();
  const active = pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors ${
        active ? "bg-[color-mix(in_srgb,var(--sand)_45%,var(--card))] text-ink" : "text-muted hover:bg-ink/[0.04] hover:text-ink"
      }`}
    >
      {icon}
      <span className="truncate">{children}</span>
      {badge}
    </Link>
  );
}

/** "Finish setup": a quiet row at the foot of the menu, above Settings, until the setup steps are done.
 * Plain like the links around it (no box, no warning colour), so it stays easy to find without pulling the eye. */
export function SetupRow({ href, left }: { href: string; left: number }) {
  const pathname = usePathname();
  if (left <= 0) return null;
  const active = pathname === href;
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      title={`${left} setup step${left === 1 ? "" : "s"} left`}
      className={`mb-1 flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors ${
        active ? "bg-[color-mix(in_srgb,var(--sand)_45%,var(--card))] text-ink" : "text-muted hover:bg-ink/[0.04] hover:text-ink"
      }`}
    >
      <ListChecks className="h-4 w-4 shrink-0" aria-hidden />
      <span className="truncate">Finish setup</span>
      <span className="num ml-auto shrink-0 text-[11px] font-normal text-faint">{left} left</span>
    </Link>
  );
}
