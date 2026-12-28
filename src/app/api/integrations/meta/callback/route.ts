import { NextResponse, type NextRequest } from "next/server";
import { tenantDb } from "@/lib/supabase/tenant";
import { connectInstagram, instagramRedirectUri, NoInstagramAccount, readInstagramState } from "@/server/instagram";

/** Facebook sends the owner back here after the sign-in dialog: keep the Instagram account. */
export async function GET(req: NextRequest) {
  const state = readInstagramState(req.nextUrl.searchParams.get("state") ?? "");
  if (!state) return new Response("This link has expired — connect again from Settings › Integrations › Marketing.", { status: 400 });
  const back = (msg: string) => NextResponse.redirect(`${state.origin}/b/${state.businessId}/settings/integrations/marketing?instagram=${encodeURIComponent(msg)}#instagram-connect`);
  const code = req.nextUrl.searchParams.get("code");
  if (!code) return back("cancelled");
  try {
    const r = await connectInstagram(tenantDb(state.businessId), { businessId: state.businessId, userId: state.userId, code, redirectUri: instagramRedirectUri(state.origin) });
    return back(r.others > 0 ? "connected_first" : "connected");
  } catch (e) {
    console.error("instagram connect", e);
    if (e instanceof NoInstagramAccount) return back("no_account");
    return back("failed");
  }
}
