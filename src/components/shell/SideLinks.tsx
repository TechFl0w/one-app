"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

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

/** "Finish setting up" as a card at the top of the menu, until the setup steps are done. */
export function SetupCard({ href, left }: { href: string; left: number }) {
  const pathname = usePathname();
  if (left <= 0 || pathname === href) return null;
  return (
    <Link href={href} className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-2 text-sm font-medium text-ink hover:border-accent">
      Finish setting up
      <span className="num shrink-0 rounded bg-warn/10 px-1.5 text-[11px] leading-[18px] text-warn">{left} left</span>
    </Link>
  );
}
