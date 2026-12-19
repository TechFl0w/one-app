import Link from "next/link";
import { MailOpen } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Blueprint } from "@/schema/blueprint";
import { ENQUIRY_TABLE, EQ, NEW_ENQUIRY, timeAgo } from "@/engine/enquiries";

type Row = { id: string; data: Record<string, unknown>; created_at: string };
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);

/** On Today: the newest enquiries nobody has answered yet (up to 3), each leading to the inbox. Nothing when there are none. */
export async function NewEnquiries({ supabase, businessId, blueprint }: { supabase: SupabaseClient; businessId: string; blueprint: Blueprint }) {
  if (!blueprint.tables.some((t) => t.id === ENQUIRY_TABLE)) return null;
  const { data, count, error } = await supabase
    .from("records")
    .select("id, data, created_at", { count: "exact" })
    .eq("business_id", businessId)
    .eq("table_id", ENQUIRY_TABLE)
    .filter(`data->>${EQ.status}`, "eq", NEW_ENQUIRY)
    .order("created_at", { ascending: false })
    .limit(3);
  const rows = (data ?? []) as Row[];
  if (error || !rows.length) return null;
  const href = `/b/${businessId}/enquiries`;
  const now = new Date();
  return (
    <section className="card mb-4 p-4" aria-label="New enquiries">
      <div className="mb-2 flex items-center gap-2">
        <MailOpen className="h-4 w-4 text-accent" />
        <h2 className="flex-1 text-sm font-semibold">
          New enquiries <span className="num text-faint">{count ?? rows.length}</span>
        </h2>
        <Link href={href} className="text-sm font-medium text-accent hover:underline">See all</Link>
      </div>
      <ul className="divide-y divide-line-soft">
        {rows.map((r) => {
          const what = str(r.data[EQ.service]) ?? str(r.data[EQ.message]);
          return (
            <li key={r.id}>
              <Link href={href} className="flex items-baseline gap-3 py-2 text-sm hover:text-accent">
                <span className="shrink-0 font-medium">{str(r.data[EQ.name]) ?? "Someone"}</span>
                <span className="min-w-0 flex-1 truncate text-muted">{what}</span>
                <span className="shrink-0 text-xs text-faint">{timeAgo(str(r.data[EQ.received]) ?? r.created_at, now)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
