"use server";

import { revalidatePath } from "next/cache";
import { setRequestStatus } from "@/server/control";
import type { RequestStatus } from "@/engine/featureRequests";

/** Marks every request with this topic as planned / done / declined (or back to new). */
export async function markRequests(topic: string, status: RequestStatus, resolution?: string) {
  try {
    if (!["new", "planned", "done", "declined"].includes(status)) return { ok: false as const, error: "Unknown status" };
    const { told } = await setRequestStatus(topic, status, resolution);
    revalidatePath("/control/requests");
    return { ok: true as const, told };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : "Couldn’t save that" };
  }
}
