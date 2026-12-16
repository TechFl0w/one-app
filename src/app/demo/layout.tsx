import Link from "next/link";
import { Inbox, Zap } from "lucide-react";
import { SewingButton } from "@/components/brand/SewingIcons";
import { AppShell } from "@/components/shell/AppShell";
import { currentDemo } from "@/demo/current";
import { menuCounts } from "@/engine/menuCounts";
import { withComputed } from "@/engine/computed";
import { memoryStore } from "@/engine/store";
import { demoSandboxCreate, demoSandboxGet, demoSandboxList, demoSandboxRemove, demoSandboxUpdate, demoFreeTimes, demoSearch, demoBookTime } from "./sandbox-actions";

/** Sample salon running on in-memory data — no account or Supabase needed. */
// The assistant's server actions run here: rebuilding pages from a design can take a few minutes.
export const maxDuration = 300;

export default async function DemoLayout({ children }: LayoutProps<"/demo">) {
  const demo = await currentDemo();
  const counts = await menuCounts(demo.blueprint, withComputed(memoryStore(demo.records), demo.blueprint));
  return (
    <AppShell
      blueprint={demo.blueprint}
      mode={{ kind: "local" }}
      counts={counts}
      basePath="/demo"
      sandbox={{ list: demoSandboxList, get: demoSandboxGet, create: demoSandboxCreate, update: demoSandboxUpdate, remove: demoSandboxRemove, freeTimes: demoFreeTimes, bookTime: demoBookTime, search: demoSearch }}
      footer={
        <div className="space-y-px">
          <Link href="/demo/inbox" className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-muted hover:bg-ink/[0.04] hover:text-ink">
            <Inbox className="h-4 w-4" /> Inbox
            <span className="ml-auto num rounded bg-accent px-1.5 text-[11px] font-medium leading-[18px] text-on-accent">1</span>
          </Link>
          {/* Only businesses that take online bookings have a public booking page. */}
          {demo.blueprint.scheduling && (
            <Link href="/book/demo" className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-muted hover:bg-ink/[0.04] hover:text-ink">
              <SewingButton className="h-4 w-4" /> Booking page
            </Link>
          )}
          <Link href="/demo/automations" className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-muted hover:bg-ink/[0.04] hover:text-ink">
            <Zap className="h-4 w-4" /> Automations
          </Link>
        </div>
      }
      banner={
        <div className="border-b border-line bg-accent-tint px-4 py-2 text-center text-sm text-accent md:px-8">
          {`Demo: ${demo.blueprint.business.name}`} with sample data. <Link href="/login" className="font-semibold underline">Create your own</Link>
        </div>
      }
    >
      {children}
    </AppShell>
  );
}
