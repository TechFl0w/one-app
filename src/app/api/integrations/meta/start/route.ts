import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getClaims } from "@/lib/auth";
import { instagramLoginConfigured, instagramLoginUrl, metaAppId } from "@/integrations/metaLogin";
import { instagramRedirectUri, signInstagramState } from "@/server/instagram";

/** "Connect Instagram": ?business=<id> → Facebook's sign-in dialog for the Tailor Waves configuration. */
export async function GET(req: NextRequest) {
  const businessId = req.nextUrl.searchParams.get("business") ?? "";
  const back = (msg: string) => NextResponse.redirect(new URL(`/b/${businessId}/settings/integrations/marketing?instagram=${encodeURIComponent(msg)}#instagram-connect`, req.url));
  if (!instagramLoginConfigured()) return back("not_configured");
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const userId = claims?.claims.sub as string | undefined;
  if (!userId) return NextResponse.redirect(new URL("/login", req.url));
  const { data: m } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId).maybeSingle();
  if (!m || !["owner", "admin"].includes(m.role)) return back("not_allowed");
  const origin = req.nextUrl.origin;
  return NextResponse.redirect(
    instagramLoginUrl({ appId: metaAppId(), configId: process.env.META_IG_CONFIG_ID!, redirectUri: instagramRedirectUri(origin), state: signInstagramState({ businessId, userId, origin }) }),
  );
}
