import type { SupabaseClient } from "@supabase/supabase-js";
import type { Blueprint } from "@/schema/blueprint";
import { isBusinessFilePath } from "@/lib/files";

/** One stored picture of the business, and where it came from. */
export interface BusinessPicture {
  path: string;
  name: string;
  size: number;
  createdAt: string;
  /** site: the website's photos. chat: sent to the assistant. files: uploaded by an AI app. table: in a record. */
  from: "site" | "chat" | "files" | "table";
  /** For a record's picture: the table's name. */
  table?: string;
}

/** Every picture the business has stored, newest first (Website › Images). */
export async function businessPictures(db: SupabaseClient, businessId: string, bp: Blueprint): Promise<BusinessPicture[]> {
  const { data, error } = await db.rpc("business_pictures", { bid: businessId });
  if (error) throw new Error(error.message);
  const tables = new Map(bp.tables.map((t) => [t.id, t.label]));
  return ((data ?? []) as { path: string; size: number | string; created_at: string }[])
    .filter((r) => typeof r.path === "string" && isBusinessFilePath(businessId, r.path))
    .map((r) => {
      const folder = r.path.split("/")[1];
      const from: BusinessPicture["from"] = folder === "site" || folder === "chat" || folder === "files" ? folder : "table";
      return { path: r.path, name: r.path.split("/").pop() ?? "photo", size: Number(r.size) || 0, createdAt: r.created_at, from, ...(from === "table" ? { table: tables.get(folder) ?? "Records" } : {}) };
    });
}
