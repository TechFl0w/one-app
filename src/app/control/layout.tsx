import Link from "next/link";
import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/server/control";

export const metadata: Metadata = { title: "Control center · Tailor Waves", robots: { index: false, follow: false } };

/** Tailor Waves' own control center: every app users built, and what the system learns from them. */
export default async function ControlLayout({ children }: LayoutProps<"/control">) {
  const { email } = await requirePlatformAdmin();
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b border-line bg-ink px-4 py-2.5 text-sm text-ground md:px-8">
        <Link href="/control" className="mr-4 font-semibold">
          Tailor Waves · Control center
        </Link>
        <Link href="/control" className="rounded-md px-3 py-1 hover:bg-ground/10">
          Overview
        </Link>
        <Link href="/control/apps" className="rounded-md px-3 py-1 hover:bg-ground/10">
          Apps
        </Link>
        <Link href="/control/learning" className="rounded-md px-3 py-1 hover:bg-ground/10">
          Learning
        </Link>
        <Link href="/control/requests" className="rounded-md px-3 py-1 hover:bg-ground/10">
          Requests
        </Link>
        <Link href="/control/integrity" className="rounded-md px-3 py-1 hover:bg-ground/10">
          Integrity
        </Link>
        <span className="ml-auto text-ground/60">{email}</span>
      </header>
      {children}
    </div>
  );
}
