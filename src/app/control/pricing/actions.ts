"use server";

import { revalidatePath } from "next/cache";
import { parseAmount } from "@/billing/catalog";
import { setPrice, setUpMissingPrices } from "@/server/stripeCatalog";

/** Control center › Pricing. Platform admins only (checked in the server functions). */

export type PriceFormState = { ok?: boolean; message?: string };

export async function changePrice(_prev: PriceFormState, form: FormData): Promise<PriceFormState> {
  const cents = parseAmount(form.get("amount"));
  if (cents === null) return { ok: false, message: "Enter an amount between $1 and $99,999, like 59 or 59.00." };
  const r = await setPrice(String(form.get("lookupKey") ?? ""), cents, form.get("moveCurrent") === "on");
  revalidatePath("/control/pricing");
  return r.ok ? { ok: true, message: r.message } : { ok: false, message: r.error };
}

export async function setUpPrices(_prev: PriceFormState): Promise<PriceFormState> {
  const r = await setUpMissingPrices();
  revalidatePath("/control/pricing");
  return r.ok ? { ok: true, message: r.message } : { ok: false, message: r.error };
}
