import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { tenantDb } from "@/lib/supabase/tenant";
import { FILES_BUCKET } from "@/lib/files";
import { log } from "@/lib/log";
import { stripeClient } from "./payments";

/**
 * Deleting a business completely (launch plan item 36). The database rows go by cascade; this does
 * what the cascade can't: our own plan at Stripe, the business's email domain at Resend, its files
 * in storage, and an entry in deletion_log. Callers have checked the person is the owner.
 */

const ENDED = new Set(["canceled", "incomplete_expired"]);

/** Before the rows go: things outside the database that need them. Best effort, each logged. */
export async function releaseOutside(businessId: string): Promise<{ planCancelled: boolean }> {
  const db = tenantDb(businessId);
  let planCancelled = false;
  const { data: sub } = await db.from("subscriptions").select("status, stripe_subscription_id").maybeSingle();
  if (sub?.stripe_subscription_id && !ENDED.has(sub.status as string)) {
    // Not best effort: a deleted business must never be charged again.
    await stripeClient().subscriptions.cancel(sub.stripe_subscription_id as string, { prorate: false });
    planCancelled = true;
  }
  await import("./emailDomain")
    .then((m) => m.removeDomain(db, businessId))
    .catch((e) => log.warn("delete.email_domain", { businessId }, e));
  return { planCancelled };
}

/** Every file in the business's folder (uploads nobody linked too). */
export async function listBusinessFiles(db: SupabaseClient, businessId: string): Promise<string[]> {
  const bucket = db.storage.from(FILES_BUCKET);
  const out: string[] = [];
  const walk = async (folder: string, depth: number) => {
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await bucket.list(folder, { limit: 1000, offset });
      if (error) throw new Error(`Could not list files: ${error.message}`);
      for (const item of data ?? []) {
        const path = `${folder}/${item.name}`;
        // Folders have no id; files do. Paths are <business>/<table>/<file id>/<name>.
        if (item.id === null && depth < 3) await walk(path, depth + 1);
        else if (item.id !== null) out.push(path);
      }
      if ((data ?? []).length < 1000) break;
    }
  };
  await walk(businessId, 1);
  return out;
}

/** After the rows are gone: the files, then the log entry. */
export async function finishDeletion(businessId: string, details: Record<string, unknown>): Promise<{ files: number }> {
  const db = tenantDb(businessId);
  let files = 0;
  try {
    const paths = await listBusinessFiles(db, businessId);
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await db.storage.from(FILES_BUCKET).remove(paths.slice(i, i + 100));
      if (error) throw new Error(error.message);
      files += Math.min(100, paths.length - i);
    }
  } catch (e) {
    // The business is already gone: the log line names it so the leftover folder can be removed by hand.
    log.error("delete.files_failed", { businessId, files }, e);
  }
  const { error } = await db.rpc("log_business_deletion", { p_business_id: businessId, p_details: { ...details, files } });
  if (error) log.error("delete.log_failed", { businessId }, error);
  return { files };
}
