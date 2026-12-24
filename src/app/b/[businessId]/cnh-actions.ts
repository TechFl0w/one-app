"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { tenantDb } from "@/lib/supabase/tenant";
import { getClaims } from "@/lib/auth";
import { disconnectCnh, syncCnhMachines } from "@/server/cnhFieldOps";

/** Owners/admins only — checked as the user before the service role touches the connection. */
async function requireManager(businessId: string) {
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const uid = claims?.claims.sub as string | undefined;
  const { data } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", uid ?? "").maybeSingle();
  if (!data || !["owner", "admin"].includes(data.role)) throw new Error("Only owners and admins can manage FieldOps");
}

const settings = (businessId: string) => `/b/${businessId}/settings/integrations/cnh`;

/** "Bring in machines": FieldOps machines into Equipment, hours where the meter went up. */
export async function syncCnh(businessId: string) {
  await requireManager(businessId);
  let msg: string;
  try {
    const r = await syncCnhMachines(tenantDb(businessId), businessId);
    msg = `synced:${r.machinesAdded}:${r.machinesMatched}:${r.hoursAdded}`;
  } catch (e) {
    msg = `error:${e instanceof Error ? e.message.slice(0, 300) : "Couldn’t reach FieldOps"}`;
  }
  redirect(`${settings(businessId)}?cnh=${encodeURIComponent(msg)}`);
}

export async function disconnectCnhAccount(businessId: string) {
  await requireManager(businessId);
  await disconnectCnh(tenantDb(businessId), businessId);
  revalidatePath(settings(businessId));
}
