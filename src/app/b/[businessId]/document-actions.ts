"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { commitChangeSet, getCurrentBlueprint } from "@/server/blueprints";
import { DocumentStyle, type DocumentDef } from "@/schema/blueprint";
import type { Operation } from "@/schema/changeSet";
import type { FormResult } from "./settings-actions";

/** What Settings › Documents saves: the shared look, the business details on the letterhead, and each document's wording. */
const Input = z.strictObject({
  style: DocumentStyle.nullable(),
  business: z.strictObject({
    address: z.string().max(300),
    phone: z.string().max(40),
    email: z.union([z.literal(""), z.email().max(254)]),
    website: z.string().max(200),
    taxNumber: z.string().max(60),
    /** Sales tax new quotes and invoices start with; null = none. */
    taxName: z.string().max(20).optional(),
    taxRate: z.number().min(0, "The tax rate can’t be below 0%.").max(30, "The tax rate can be 30% at most.").nullable().optional(),
    logo: z.strictObject({ path: z.string().min(1).max(500), name: z.string().max(255) }).nullable().optional(),
  }),
  documents: z
    .array(
      z.strictObject({
        id: z.string(),
        label: z.string().trim().min(1, "Give each document a name.").max(60),
        prefix: z.string().max(10),
        footer: z.string().max(2000),
        notes: z.string().max(1000),
        dueDays: z.int().min(0).max(365),
      }),
    )
    .max(20),
});
export type DocumentSettingsInput = z.input<typeof Input>;

/** Saves Settings › Documents as one change set (so it can be undone in one step, like any other change). */
export async function saveDocumentSettings(businessId: string, input: DocumentSettingsInput): Promise<FormResult> {
  try {
    const parsed = Input.safeParse(input);
    if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.path.includes("email") ? "That email address doesn’t look right." : parsed.error.issues[0]?.message ?? "Check the fields." };
    const { style, business, documents } = parsed.data;
    const supabase = await createClient();
    const bp = await getCurrentBlueprint(supabase, businessId);
    const ops: Operation[] = [];

    if (JSON.stringify(style ?? null) !== JSON.stringify(bp.documentStyle ?? null)) ops.push({ op: "setDocumentStyle", style });

    const set: Record<string, unknown> = {};
    const clear: string[] = [];
    for (const key of ["address", "phone", "email", "website", "taxNumber"] as const) {
      const v = business[key].trim();
      const old = bp.business[key] ?? "";
      if (v === old) continue;
      if (v) set[key] = v;
      else clear.push(key);
    }
    if (business.taxName !== undefined) {
      const v = business.taxName.trim();
      if (v !== (bp.business.taxName ?? "")) {
        if (v) set.taxName = v;
        else clear.push("taxName");
      }
    }
    if (business.taxRate !== undefined && (business.taxRate ?? undefined) !== bp.business.taxRate) {
      if (business.taxRate !== null) set.taxRate = Math.round(business.taxRate * 1000) / 1000;
      else clear.push("taxRate");
    }
    if (business.logo !== undefined && business.logo?.path !== bp.business.logo?.path) {
      if (business.logo) set.logo = business.logo;
      else clear.push("logo");
    }
    if (Object.keys(set).length || clear.length) ops.push({ op: "updateBusiness", business: set, ...(clear.length ? { clear } : {}) } as Operation);

    for (const d of documents) {
      const def = (bp.documents ?? []).find((x) => x.id === d.id);
      if (!def) continue;
      const next: DocumentDef = { ...def, label: d.label.trim() };
      const opt = <K extends "prefix" | "footer" | "notes">(k: K, v: string) => {
        if (v.trim()) next[k] = v.trim();
        else delete next[k];
      };
      opt("prefix", d.prefix);
      opt("footer", d.footer);
      opt("notes", d.notes);
      const standard = def.kind === "quote" ? 30 : 14;
      if (d.dueDays === standard) delete next.dueDays;
      else next.dueDays = d.dueDays;
      if (JSON.stringify(next) !== JSON.stringify(def)) ops.push({ op: "setDocument", document: next });
    }

    if (!ops.length) return { ok: true, message: "Nothing changed." };
    await commitChangeSet(supabase, businessId, {
      baseVersion: bp.version,
      source: "ui",
      summary: "Change how quotes and invoices look",
      ops,
    });
    revalidatePath(`/b/${businessId}`, "layout");
    return { ok: true, message: "Saved. New and existing documents use it now." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn’t save." };
  }
}
