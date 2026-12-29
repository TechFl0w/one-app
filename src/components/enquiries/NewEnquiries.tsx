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
  // query_records: as the signed-in member may see them (staff access applies).
  const { data, error } = await supabase.rpc("query_records", {
    p_business_id: businessId,
    p_table_id: ENQUIRY_TABLE,
    p_filters: [{ field: EQ.status, op: "eq", value: NEW_ENQUIRY, kind: "text" }],
    p_sort: [{ field: "_created_at", dir: "desc" }],
    p_limit: 3,
    p_offset: 0,
  });
  const rows = (data ?? []) as (Row & { total: number })[];
  const count = rows.length ? Number(rows[0].total) : 0;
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
