"use server";

import { revalidatePath } from "next/cache";
import { decideLines, payWork, requestService } from "@/server/portal";

/** The portal and its unit pages show the change on the next render (no stale list after a request). */
const fresh = (token: string) => revalidatePath(`/c/${encodeURIComponent(String(token))}`, "layout");

/** The customer's actions in their portal. Errors come back as text for the page to show. */
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (e: unknown): { ok: false; error: string } => ({ ok: false, error: e instanceof Error ? e.message : "Something went wrong" });

export async function portalDecide(token: string, workId: string, decisions: Record<string, "approved" | "declined">): Promise<Result> {
  try {
    const clean = Object.fromEntries(Object.entries(decisions ?? {}).filter(([k, v]) => typeof k === "string" && (v === "approved" || v === "declined")));
    await decideLines(String(token), String(workId), clean);
    fresh(token);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function portalPay(token: string, workId: string): Promise<Result<{ url: string }>> {
  try {
    return { ok: true, url: await payWork(String(token), String(workId)) };
  } catch (e) {
    return fail(e);
  }
}

export async function portalRequest(token: string, unit: string | null, text: string): Promise<Result> {
  try {
    await requestService(String(token), { ...(unit ? { unit: String(unit) } : {}), text: String(text ?? "") });
    fresh(token);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
