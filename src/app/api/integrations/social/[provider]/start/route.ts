import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getClaims } from "@/lib/auth";
import { provider } from "@/integrations/social";
import { signState, socialRedirectUri } from "@/server/social";

/** "Connect Instagram" (etc.): ?business=<id> → the network's sign-in. Owners and admins only. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const def = provider((await params).provider);
  const businessId = req.nextUrl.searchParams.get("business") ?? "";
  if (!def || !/^[0-9a-f-]{36}$/i.test(businessId)) return new Response("Unknown business or network", { status: 400 });
  const back = (msg: string) => NextResponse.redirect(new URL(`/b/${businessId}/settings/integrations?social=${def.id}:${encodeURIComponent(msg)}#social`, req.url));
  if (!def.configured()) return back("not_configured");
  const { data: claims } = await getClaims();
  const userId = claims?.claims.sub as string | undefined;
  if (!userId) return NextResponse.redirect(new URL("/login", req.url));
  const { data: m } = await (await createClient()).from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId).maybeSingle();
  if (!m || !["owner", "admin"].includes(m.role)) return back("not_allowed");
  const origin = req.nextUrl.origin;
  return NextResponse.redirect(def.authUrl(socialRedirectUri(def.id, origin), signState({ businessId, userId, origin, provider: def.id })));
}
