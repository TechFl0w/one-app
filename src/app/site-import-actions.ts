"use server";

import type { SiteImport } from "@/engine/siteImport";
import { publicAiLeft, recordPublicAi, visitorKey } from "@/server/publicAi";
import { readWebsite } from "@/server/siteImport";

/**
 * Onboarding and website setup: reads the owner's current website and returns what it found, for
 * the owner to keep or drop. Nothing is saved here. Open to signed-out visitors (onboarding), so
 * the small model call is on the public daily budget; without budget, only what the site itself
 * marks up (its business details and links) is read.
 */
export async function readCurrentWebsite(url: string): Promise<{ import: SiteImport; full: boolean; why?: string } | { error: string }> {
  const input = String(url ?? "").trim().slice(0, 500);
  if (!input) return { error: "Type your website’s address." };
  let visitor = "";
  let left = 0;
  try {
    visitor = await visitorKey();
    left = await publicAiLeft("pick", visitor);
  } catch {
    left = 0;
  }
  const read = await readWebsite(input, left);
  if (!read.ok) return { error: read.message };
  if (read.cost > 0 && visitor) await recordPublicAi("pick", visitor, read.cost).catch((e) => void console.error("public ai usage", e));
  // `full`: the words were read too (services, team, questions); else only what the site marks up.
  return { import: read.import, full: read.full, ...(read.why ? { why: read.why } : {}) };
}
