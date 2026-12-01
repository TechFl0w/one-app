"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

/** Marks the business's notifications read, as the signed-in user (RLS: owners and admins, read_at only). */
export async function markNotificationsRead(businessId: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("business_id", businessId).is("read_at", null);
  if (error) throw new Error(`Couldn’t mark notifications read: ${error.message}`);
  revalidatePath(`/b/${businessId}`, "layout");
}
