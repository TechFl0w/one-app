"use server";

import { redirect } from "next/navigation";
import { getClaims } from "@/lib/auth";
import { ownedBusinesses, removeAccountData } from "@/server/account";
import { log } from "@/lib/log";

export type FormResult = { ok?: boolean; message?: string };

/** Deletes the signed-in person's own account (Settings › Your account). */
export async function deleteMyAccount(_prev: FormResult, form: FormData): Promise<FormResult> {
  try {
    const { data } = await getClaims();
    const userId = data?.claims.sub;
    if (!userId) return { ok: false, message: "Please sign in again." };
    if (String(form.get("confirm") ?? "").trim().toLowerCase() !== "delete my account") return { ok: false, message: "Type “delete my account” to confirm." };
    const owned = await ownedBusinesses(userId);
    if (owned.length) return { ok: false, message: `You still own ${owned.map((b) => b.name).join(", ")}. Delete ${owned.length === 1 ? "it" : "them"} first (Settings › General, at the bottom).` };
    await removeAccountData(userId, { via: "settings" });
    const { clerkClient } = await import("@clerk/nextjs/server");
    await (await clerkClient()).users.deleteUser(userId);
  } catch (e) {
    log.error("account.delete_failed", {}, e);
    return { ok: false, message: "Couldn’t delete the account. Please try again, or contact support." };
  }
  redirect("/login");
}
