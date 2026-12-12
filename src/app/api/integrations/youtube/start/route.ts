import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { authUrl } from "@/integrations/googleCalendar";
import { YOUTUBE_SCOPES, youtubeConfigured } from "@/integrations/youtube";
import { signState } from "@/server/googleCalendar";
import { youtubeRedirectUri } from "@/server/youtube";
import { getClaims } from "@/lib/auth";

/** "Connect YouTube": ?business=<id> → Google's consent screen, asking for YouTube access. */
export async function GET(req: NextRequest) {
  const businessId = req.nextUrl.searchParams.get("business") ?? "";
  const back = (msg: string) => NextResponse.redirect(new URL(`/b/${businessId}/settings/integrations?youtube=${encodeURIComponent(msg)}#youtube`, req.url));
  if (!youtubeConfigured()) return back("not_configured");
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const userId = claims?.claims.sub as string | undefined;
  if (!userId) return NextResponse.redirect(new URL("/login", req.url));
  const { data: m } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId).maybeSingle();
  if (!m || !["owner", "admin"].includes(m.role)) return back("not_allowed");
  const origin = req.nextUrl.origin;
  return NextResponse.redirect(authUrl(youtubeRedirectUri(origin), signState({ businessId, personId: null, userId, origin, purpose: "youtube" }), YOUTUBE_SCOPES));
}
