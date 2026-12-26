"use server";

import { revalidatePath } from "next/cache";
import { parseMarkup } from "@/billing/markup";
import { setPlatformAiMarkup, setShopAiMarkup } from "@/server/control";

/** Control center › AI spend: the markup. Super admins only (checked in the server functions). */

export type MarkupFormState = { ok?: boolean; message?: string };

const BAD = "Enter a markup from 1 to 10, like 2 or 2.5 (1 is your cost).";

export async function saveMarkup(_prev: MarkupFormState, form: FormData): Promise<MarkupFormState> {
  try {
    const clear = form.get("clear") === "1";
    const markup = clear ? null : parseMarkup(form.get("markup"));
    if (!clear && markup === null) return { ok: false, message: BAD };
    const shop = String(form.get("businessId") ?? "");
    if (shop) await setShopAiMarkup(shop, markup);
    else await setPlatformAiMarkup(markup);
    revalidatePath("/control/ai");
    return { ok: true, message: clear ? (shop ? "This shop now follows the markup for all shops." : "Back to the default.") : "Saved." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn’t save it." };
  }
}
