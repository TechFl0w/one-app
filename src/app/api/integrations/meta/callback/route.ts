import { NextResponse, type NextRequest } from "next/server";
import { tenantDb } from "@/lib/supabase/tenant";
import { connectInstagram, instagramRedirectUri, NoInstagramAccount, readMetaState } from "@/server/instagram";
import { connectFacebookPage, NoFacebookPage } from "@/server/facebookPage";

/** Facebook sends the owner back here after the sign-in dialog: keep the Instagram account or Facebook Page. */
export async function GET(req: NextRequest) {
  const state = readMetaState(req.nextUrl.searchParams.get("state") ?? "");
  if (!state) return new Response("This link has expired — connect again from Settings › Integrations › Marketing.", { status: 400 });
  const which = state.p;
  const back = (msg: string) => NextResponse.redirect(`${state.origin}/b/${state.businessId}/settings/integrations/marketing?${which}=${encodeURIComponent(msg)}#${which}-connect`);
  const code = req.nextUrl.searchParams.get("code");
  if (!code) return back("cancelled");
  const v = { businessId: state.businessId, userId: state.userId, code, redirectUri: instagramRedirectUri(state.origin) };
  try {
    const r = which === "facebook" ? await connectFacebookPage(tenantDb(state.businessId), v) : await connectInstagram(tenantDb(state.businessId), v);
    return back(r.others > 0 ? "connected_first" : "connected");
  } catch (e) {
    console.error(`${which} connect`, e);
    if (e instanceof NoInstagramAccount || e instanceof NoFacebookPage) return back("no_account");
    return back("failed");
  }
}
