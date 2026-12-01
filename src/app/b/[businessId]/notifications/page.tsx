import Link from "next/link";
import { Bell, ChevronRight, Search } from "lucide-react";
import { getBusinessContext } from "@/server/context";
import { formatDateTime } from "@/components/blocks/format";
import { notificationHref, type NotificationLink } from "@/engine/notifications";
import { markNotificationsRead } from "../notification-actions";

type Row = { id: number; message: string; link: NotificationLink; read_at: string | null; created_at: string };

/** What the app needs the owner to know: handovers from the assistant, automation alerts, AI credit. */
export default async function NotificationsPage({ params, searchParams }: PageProps<"/b/[businessId]/notifications">) {
  const { businessId } = await params;
  const raw = (await searchParams).q;
  const q = (typeof raw === "string" ? raw : "").trim().slice(0, 100);
  const { supabase, blueprint } = await getBusinessContext(businessId);
  const { data } = await supabase
    .from("notifications")
    .select("id, message, link, read_at, created_at")
    .eq("business_id", businessId)
    .order("created_at", { ascending: false })
    .limit(100);
  const all = (data ?? []) as Row[];
  const unread = all.filter((r) => !r.read_at).length;
  const rows = q ? all.filter((r) => r.message.toLowerCase().includes(q.toLowerCase())) : all;
  const base = `/b/${businessId}`;
  const ctx = { timezone: blueprint.business.timezone };

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-5 flex items-center gap-2.5">
        <Bell className="h-5 w-5 text-accent" />
        <h1 className="flex-1 text-[22px] font-semibold tracking-[-0.02em]">Notifications</h1>
        {unread > 0 && (
          <form action={markNotificationsRead.bind(null, businessId)}>
            <button className="rounded-md border border-line bg-card px-3 py-1.5 text-sm font-medium hover:bg-ink/[0.04]">Mark all read</button>
          </form>
        )}
      </div>
      <form className="relative mb-3" role="search">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
        <input name="q" defaultValue={q} placeholder="Search notifications" aria-label="Search notifications" className="w-full rounded-md border border-line bg-card py-1.5 pl-8 pr-3 text-sm placeholder:text-faint" />
      </form>
      {rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line p-10 text-center text-sm text-muted">{q ? "No notifications match." : "Nothing yet — or only owners and admins see notifications."}</div>
      ) : (
        <ol className="card divide-y divide-line-soft">
          {rows.map((r) => {
            const href = notificationHref(base, r.link);
            const body = (
              <>
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${r.read_at ? "bg-transparent" : "bg-accent"}`} aria-label={r.read_at ? undefined : "Unread"} />
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm ${r.read_at ? "text-muted" : "font-medium"}`}>{r.message}</span>
                  <time className="num text-xs text-faint" dateTime={r.created_at}>{formatDateTime(r.created_at, ctx)}</time>
                </span>
                {href && <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-faint" />}
              </>
            );
            return (
              <li key={r.id}>
                {href ? (
                  <Link href={href} className="flex gap-3 px-4 py-3 hover:bg-ink/[0.025]">{body}</Link>
                ) : (
                  <div className="flex gap-3 px-4 py-3">{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
