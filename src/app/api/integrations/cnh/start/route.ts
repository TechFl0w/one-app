import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { authUrl, cnhConfigured } from "@/integrations/cnhFieldOps";
import { cnhRedirectUri, signState } from "@/server/cnhFieldOps";
import { getClaims } from "@/lib/auth";

/** "Connect FieldOps": ?business=<id> → CNH's sign-in. Owners and admins only. */
export async function GET(req: NextRequest) {
  const businessId = req.nextUrl.searchParams.get("business") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(businessId)) return new Response("Unknown business", { status: 400 });
  const back = (msg: string) => NextResponse.redirect(new URL(`/b/${businessId}/settings/integrations/cnh?cnh=${encodeURIComponent(msg)}`, req.url));
  if (!cnhConfigured()) return back("not_configured");
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const userId = claims?.claims.sub as string | undefined;
  if (!userId) return NextResponse.redirect(new URL("/login", req.url));
  const { data: m } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId).maybeSingle();
  if (!m || !["owner", "admin"].includes(m.role)) return back("not_allowed");
  // Back to the address they started from, which must be the callback saved in CNH's Developer Portal.
  const origin = req.nextUrl.origin;
  return NextResponse.redirect(authUrl(cnhRedirectUri(origin), signState({ businessId, userId, origin })));
}
