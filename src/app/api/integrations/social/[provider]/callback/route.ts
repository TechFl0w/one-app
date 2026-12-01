import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { provider } from "@/integrations/social";
import { readState, refreshStats, saveAccounts, socialRedirectUri } from "@/server/social";

/** The network sends the owner back here after they allow access: keep every account it gave. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const def = provider((await params).provider);
  if (!def) return new Response("Unknown network", { status: 400 });
  const state = readState(def.id, req.nextUrl.searchParams.get("state") ?? "");
  if (!state) return new Response("This link has expired — connect again from Settings › Integrations.", { status: 400 });
  const back = (msg: string) => NextResponse.redirect(`${state.origin}/b/${state.businessId}/settings/integrations?social=${def.id}:${encodeURIComponent(msg)}#social`);
  const code = req.nextUrl.searchParams.get("code");
  if (!code) return back("cancelled");
  try {
    const tokens = await def.exchange(code, socialRedirectUri(def.id, state.origin));
    const found = await def.accounts(tokens);
    if (!found.length) return back("none");
    const admin = createAdminClient();
    const ids = await saveAccounts(admin, { businessId: state.businessId, userId: state.userId, provider: def.id, found });
    // First numbers right away, so the Social page isn't empty.
    await Promise.all(ids.slice(0, 5).map((id) => refreshStats(admin, state.businessId, id)));
    return back(`connected:${found.length}`);
  } catch (e) {
    console.error(`${def.id} connect`, e);
    return back(`failed:${e instanceof Error ? e.message.slice(0, 200) : ""}`);
  }
}
