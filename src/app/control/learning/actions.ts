"use server";

import { revalidatePath } from "next/cache";
import { decideLearning, requirePlatformAdmin } from "@/server/control";
import { decideBugReport } from "@/server/bugReports";

/** Approve a pattern as advice / a template addition, dismiss it, or undo the decision. */
export async function decide(input: { businessType: string; pattern: string; kind: string; text: string; payload?: unknown; businesses: number; status: "advice" | "template" | "dismissed" | "undecided" }) {
  try {
    await decideLearning(input);
    revalidatePath("/control/learning");
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : "Couldn’t save that" };
  }
}

/** A super admin's call on a bug fix request: fix it (queued for Claude Code), not a bug, or sort it again. */
export async function decideBug(id: string, action: "fix" | "not_bug" | "reopen") {
  try {
    const { userId } = await requirePlatformAdmin();
    if (!["fix", "not_bug", "reopen"].includes(action)) throw new Error("Unknown action");
    await decideBugReport(id, action, userId);
    revalidatePath("/control/learning");
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : "Couldn’t save that" };
  }
}
