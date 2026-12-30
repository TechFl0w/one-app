import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { tenantDb } from "@/lib/supabase/tenant";
import { FILES_BUCKET, isBusinessFilePath } from "@/lib/files";

/**
 * The public staff sign-up page (/texts/<token>): finds the business by its sign-up token. This is
 * the only lookup across businesses; everything after it is locked to the business found.
 */
export interface StaffSignupShop {
  businessId: string;
  name: string;
  logo: string | null;
}

export async function staffSignupShop(token: string): Promise<StaffSignupShop | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const { data } = await createAdminClient("public").from("staff_text_links").select("business_id").eq("token", token).maybeSingle();
  if (!data?.business_id) return null;
  const businessId = data.business_id as string;
  const db = tenantDb(businessId, "public");
  const { data: biz } = await db.from("businesses").select("name").maybeSingle();
  if (!biz?.name) return null;
  // The business's logo, so people know whose page it is (it lives in private storage: sign it).
  const { data: bp } = await db.from("current_blueprints").select("json").maybeSingle();
  const path = (bp?.json as { business?: { logo?: { path?: string } } } | null)?.business?.logo?.path;
  let logo: string | null = null;
  if (path && isBusinessFilePath(businessId, path)) {
    const { data: signed } = await db.storage.from(FILES_BUCKET).createSignedUrl(path, 3600);
    logo = signed?.signedUrl ?? null;
  }
  return { businessId, name: biz.name as string, logo };
}
