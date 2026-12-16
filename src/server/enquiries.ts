import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Blueprint } from "@/schema/blueprint";
import { enquiryTableOps } from "@/engine/enquiries";
import { commitChangeSet, getCurrentBlueprint } from "./blueprints";

/**
 * Makes sure the business has its Enquiries inbox (src/engine/enquiries.ts), through a change set
 * like any other setup change, and returns the blueprint that has it. Nothing is saved when it's
 * already there. Someone else saving first is retried once against the fresh setup, so the table
 * is never added twice (adding a table clears its records).
 */
export async function ensureEnquiryTable(supabase: SupabaseClient, businessId: string, bp: Blueprint): Promise<Blueprint> {
  let current = bp;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ops = enquiryTableOps(current);
    if (!ops.length) return current;
    try {
      const r = await commitChangeSet(supabase, businessId, { baseVersion: current.version, source: "system", summary: "Add an Enquiries inbox", ops });
      return r.blueprint;
    } catch (e) {
      if (attempt > 0) throw e;
      current = await getCurrentBlueprint(supabase, businessId);
    }
  }
  return current;
}
