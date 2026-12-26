import "server-only";
import { tenantDb } from "@/lib/supabase/tenant";
import { effectiveMarkup } from "@/billing/markup";

/**
 * The markup a shop's AI use is charged at (see billing/markup): its own, else the one for all
 * shops, both set in Control center › AI spend. If they can't be read, the server default applies.
 */
export async function aiMarkup(businessId: string): Promise<number> {
  const { data, error } = await tenantDb(businessId).rpc("ai_markup_for", { p_business_id: businessId });
  if (error) console.error("ai markup not read:", error.message);
  return effectiveMarkup({ platform: error ? null : data }).markup;
}
