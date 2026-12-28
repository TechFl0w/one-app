import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getClaims } from "@/lib/auth";
import { metaAppId } from "@/integrations/metaLogin";
import { pageLoginConfigured, pageLoginUrl } from "@/integrations/metaPages";
import { instagramRedirectUri, signInstagramState } from "@/server/instagram";

/** "Connect Facebook Page": ?business=<id> → Facebook's dialog for the Pages configuration. */
export async function GET(req: NextRequest) {
  const businessId = req.nextUrl.searchParams.get("business") ?? "";
  const back = (msg: string) => NextResponse.redirect(new URL(`/b/${businessId}/settings/integrations/marketing?facebook=${encodeURIComponent(msg)}#facebook-connect`, req.url));
  if (!pageLoginConfigured()) return back("not_configured");
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const userId = claims?.claims.sub as string | undefined;
  if (!userId) return NextResponse.redirect(new URL("/login", req.url));
  const { data: m } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId).maybeSingle();
  if (!m || !["owner", "admin"].includes(m.role)) return back("not_allowed");
  const origin = req.nextUrl.origin;
  // Same callback as Instagram (one redirect URL to save in Meta); the state says it's a Page.
  return NextResponse.redirect(
    pageLoginUrl({ appId: metaAppId(), configId: process.env.META_PAGE_CONFIG_ID!, redirectUri: instagramRedirectUri(origin), state: signInstagramState({ businessId, userId, origin }, "facebook") }),
  );
}
