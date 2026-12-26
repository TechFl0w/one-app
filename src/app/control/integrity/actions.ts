"use server";

import { revalidatePath } from "next/cache";
import { reassessIntegrity, runIntegrityNow } from "@/server/control";

const said = (e: unknown) => (e instanceof Error ? e.message : "That didn’t work");

/** Check every business again now, then assess what changed. */
export async function runCheck() {
  try {
    const r = await runIntegrityNow();
    revalidatePath("/control/integrity");
    return { ok: true as const, checked: r.checked, remaining: r.remaining, failed: r.failed.length, assessed: r.assessed };
  } catch (e) {
    return { ok: false as const, error: said(e) };
  }
}

/** Ask the AI again about one business. */
export async function reassess(businessId: string) {
  try {
    const a = await reassessIntegrity(businessId);
    revalidatePath("/control/integrity");
    return { ok: true as const, by: a?.by ?? null };
  } catch (e) {
    return { ok: false as const, error: said(e) };
  }
}
