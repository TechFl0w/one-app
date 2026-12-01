import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { connectionAlert, type ConnectionKind } from "@/integrations/health";

/** Tells the owner a connection broke (once a day per connection). Service role; never throws. */
export async function alertConnectionBroken(admin: SupabaseClient, businessId: string, kind: ConnectionKind, who?: string | null) {
  try {
    const a = connectionAlert(kind, { day: new Date().toISOString().slice(0, 10), who });
    const { error } = await admin
      .from("notifications")
      .upsert({ business_id: businessId, key: a.key, message: a.message, link: a.link }, { onConflict: "business_id,key", ignoreDuplicates: true });
    if (error) console.error(`${kind} alert not saved:`, error.message);
  } catch (e) {
    console.error(`${kind} alert not saved:`, e);
  }
}
