import { NextResponse, type NextRequest } from "next/server";
import { tenantDb } from "@/lib/supabase/tenant";
import { GoogleError } from "@/integrations/googleCalendar";
import { readState } from "@/server/googleCalendar";
import { connectYoutube, youtubeRedirectUri } from "@/server/youtube";

/** Google sends the owner back here after they allow YouTube access: keep the channel. */
export async function GET(req: NextRequest) {
  const state = readState(req.nextUrl.searchParams.get("state") ?? "");
  if (!state || state.purpose !== "youtube") return new Response("This link has expired — connect again from Settings › Integrations.", { status: 400 });
  const back = (msg: string) => NextResponse.redirect(`${state.origin}/b/${state.businessId}/settings/integrations?youtube=${encodeURIComponent(msg)}#youtube`);
  const code = req.nextUrl.searchParams.get("code");
  if (!code) return back("cancelled");
  try {
    await connectYoutube(tenantDb(state.businessId), { businessId: state.businessId, userId: state.userId, code, redirectUri: youtubeRedirectUri(state.origin) });
    return back("connected");
  } catch (e) {
    console.error("youtube connect", e);
    if (e instanceof GoogleError && e.message === "no_offline_access") return back("no_offline_access");
    if (e instanceof GoogleError && e.message.includes("no YouTube channel")) return back("no_channel");
    return back("failed");
  }
}
