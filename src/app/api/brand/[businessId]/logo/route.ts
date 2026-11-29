import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentBlueprint } from "@/server/blueprints";
import { FILES_BUCKET, isBusinessFilePath } from "@/lib/files";

/**
 * A business's logo at a lasting address, for emails (an email can't use a link that expires):
 * redirects to a fresh short-lived link to the file. The logo is public anyway (booking page, site).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(businessId)) return new Response("Not found", { status: 404 });
  const admin = createAdminClient("public");
  const bp = await getCurrentBlueprint(admin, businessId).catch(() => null);
  const path = bp?.business.logo?.path;
  if (!path || !isBusinessFilePath(businessId, path)) return new Response("Not found", { status: 404 });
  const { data } = await admin.storage.from(FILES_BUCKET).createSignedUrl(path, 86_400);
  if (!data?.signedUrl) return new Response("Not found", { status: 404 });
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: { "cache-control": "public, max-age=3600" } });
}
