"use server";

import { revalidatePath } from "next/cache";
import { addSuperAdmin, removeSuperAdmin } from "@/server/control";

/** Control center › Super admins. Super admins only (checked in the server functions). */

export async function addSuperAdminAction(email: string): Promise<{ ok: boolean; error?: string; email?: string }> {
  try {
    const r = await addSuperAdmin(String(email));
    revalidatePath("/control/admins");
    return r;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn’t add them." };
  }
}

export async function removeSuperAdminAction(userId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await removeSuperAdmin(String(userId));
    revalidatePath("/control/admins");
    return r;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn’t remove them." };
  }
}
