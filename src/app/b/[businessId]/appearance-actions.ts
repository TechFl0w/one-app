"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { commitChangeSet, getCurrentBlueprint } from "@/server/blueprints";
import { Theme } from "@/schema/blueprint";
import type { FormResult } from "./settings-actions";

/** Saves the business's look (Settings › Appearance). `null` goes back to the standard Tailor Waves look. */
export async function saveAppearance(businessId: string, theme: Theme | null): Promise<FormResult> {
  try {
    const parsed = theme === null ? null : Theme.parse(theme);
    const supabase = await createClient();
    const bp = await getCurrentBlueprint(supabase, businessId);
    await commitChangeSet(supabase, businessId, {
      baseVersion: bp.version,
      source: "ui",
      summary: parsed ? "Change the booking page and website look" : "Reset the booking page and website look",
      ops: [{ op: "setTheme", theme: parsed }],
    });
    revalidatePath(`/b/${businessId}`, "layout");
    return { ok: true, message: "Saved." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn’t save." };
  }
}
