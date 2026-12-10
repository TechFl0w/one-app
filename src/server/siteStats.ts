import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { groupClicks, type ClickKind, type PageClicks } from "@/engine/siteClicks";

/** Counts a visit or a lead on a website page ("home" or a landing page id). */
export async function countSiteEvent(businessId: string, pageId: string, kind: "view" | "lead"): Promise<void> {
  if (!businessId || !(pageId === "home" || /^lp_[a-z0-9_]{1,40}$/.test(pageId))) return;
  await createAdminClient("public").rpc("count_site_event", { p_business: businessId, p_page: pageId, p_kind: kind });
}

/** Visits and leads per page over the last `days` days (owners and admins; row-level security). */
export async function siteStats(db: SupabaseClient, businessId: string, days = 30): Promise<Record<string, { views: number; leads: number }>> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const { data } = await db.from("site_page_stats").select("page_id, views, leads").eq("business_id", businessId).gte("day", since);
  const out: Record<string, { views: number; leads: number }> = {};
  for (const r of (data ?? []) as { page_id: string; views: number; leads: number }[]) {
    const t = (out[r.page_id] ??= { views: 0, leads: 0 });
    t.views += r.views;
    t.leads += r.leads;
  }
  return out;
}

/** Counts one click on a website page ("home", "book" or a landing page id). */
export async function countSiteClick(businessId: string, pageId: string, kind: ClickKind, label: string): Promise<void> {
  if (!businessId || !(pageId === "home" || pageId === "book" || /^lp_[a-z0-9_]{1,40}$/.test(pageId))) return;
  await createAdminClient("public").rpc("count_site_click", { p_business: businessId, p_page: pageId, p_kind: kind, p_label: label });
}

/** What visitors clicked per page over the last `days` days (owners and admins; row-level security). */
export async function siteClicks(db: SupabaseClient, businessId: string, days = 30): Promise<PageClicks> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const { data } = await db.from("site_page_clicks").select("page_id, kind, label, clicks").eq("business_id", businessId).gte("day", since).limit(5000);
  return groupClicks(((data ?? []) as { page_id: string; kind: string; label: string; clicks: number }[]).map((r) => ({ ...r, count: r.clicks })));
}
