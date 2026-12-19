import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Blueprint } from "@/schema/blueprint";
import { resolvePhotos, snapshotInput } from "@/engine/siteSnapshot";
import { allSiteSections, sectionCode } from "@/engine/site";
import { snapshotMarkup } from "@/components/sandbox/srcdoc";

/** The current key of every custom section: a saved snapshot is only served while it matches. */
export function snapshotKeys(bp: Blueprint, dataKey = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of allSiteSections(bp.site)) {
    if (s.type !== "custom") continue;
    const c = bp.components?.find((x) => x.id === s.component);
    // dataKey: what the site's lists show (siteListsKey); empty without lists, so other sites keep their keys.
    out[s.id] = createHash("sha256").update(snapshotInput(s, c && sectionCode(bp, c), bp.site?.style) + (dataKey ? `\nlists:${dataKey}` : "")).digest("hex");
  }
  return out;
}

/** Saved snapshots by section id; `fresh` only those that match the sections as they are now. */
async function stored(db: SupabaseClient, businessId: string, bp: Blueprint, dataKey = "") {
  const keys = snapshotKeys(bp, dataKey);
  if (!Object.keys(keys).length) return { keys, rows: [] as { section_id: string; key: string; html: string }[] };
  const { data } = await db.from("site_snapshots").select("section_id, key, html").eq("business_id", businessId).in("section_id", Object.keys(keys));
  return { keys, rows: (data ?? []) as { section_id: string; key: string; html: string }[] };
}

/** Public page: each custom section's snapshot as ready-to-render markup (declarative shadow root). */
export async function siteSnapshots(db: SupabaseClient, businessId: string, bp: Blueprint, photos: Record<string, string>, dataKey = ""): Promise<Record<string, string>> {
  const { keys, rows } = await stored(db, businessId, bp, dataKey).catch(() => ({ keys: {} as Record<string, string>, rows: [] }));
  const out: Record<string, string> = {};
  for (const r of rows) {
    if (keys[r.section_id] !== r.key) continue;
    const s = allSiteSections(bp.site).find((x) => x.id === r.section_id);
    const c = s?.type === "custom" ? bp.components?.find((x) => x.id === s.component) : undefined;
    out[r.section_id] = snapshotMarkup(resolvePhotos(r.html, photos), bp.theme, c && sectionCode(bp, c).css, bp.site?.style);
  }
  return out;
}

/** Website editor: the sections whose snapshot is missing or out of date (key to save it under). */
export async function staleSnapshots(db: SupabaseClient, businessId: string, bp: Blueprint, dataKey = ""): Promise<Record<string, string>> {
  const { keys, rows } = await stored(db, businessId, bp, dataKey).catch(() => ({ keys: snapshotKeys(bp, dataKey), rows: [] }));
  return Object.fromEntries(Object.entries(keys).filter(([id, key]) => !rows.some((r) => r.section_id === id && r.key === key)));
}
