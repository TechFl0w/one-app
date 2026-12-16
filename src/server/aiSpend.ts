import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { monthRange, usageBreakdown, type UsageRow } from "@/billing/aiSpend";

/** One business's AI use in a month (RLS: owners and admins read their business's rows). */
export async function loadBusinessAiUsage(supabase: SupabaseClient, businessId: string, me: string, month?: unknown) {
  const range = monthRange(month);
  const { data, error } = await supabase
    .from("ai_usage")
    .select("created_at, model, user_id, requests, fallback_requests, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd")
    .eq("business_id", businessId)
    .gte("created_at", range.start.toISOString())
    .lt("created_at", range.end.toISOString())
    .order("created_at", { ascending: true })
    .limit(20000);
  if (error) throw new Error(`Couldn’t read AI usage: ${error.message}`);
  return { range, usage: usageBreakdown((data ?? []) as UsageRow[], me) };
}
