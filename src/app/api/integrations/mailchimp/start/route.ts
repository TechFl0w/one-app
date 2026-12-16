import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { authUrl, mailchimpConfigured } from "@/integrations/mailchimp";
import { mailchimpRedirectUri, signState } from "@/server/mailchimp";
import { getClaims } from "@/lib/auth";

/** "Connect Mailchimp": ?business=<id> → Mailchimp's sign-in. Owners and admins only. */
export async function GET(req: NextRequest) {
  const businessId = req.nextUrl.searchParams.get("business") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(businessId)) return new Response("Unknown business", { status: 400 });
  const back = (msg: string) => NextResponse.redirect(new URL(`/b/${businessId}/settings/integrations/marketing?mailchimp=${encodeURIComponent(msg)}#mailchimp`, req.url));
  if (!mailchimpConfigured()) return back("not_configured");
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const userId = claims?.claims.sub as string | undefined;
  if (!userId) return NextResponse.redirect(new URL("/login", req.url));
  const { data: m } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId).maybeSingle();
  if (!m || !["owner", "admin"].includes(m.role)) return back("not_allowed");
  // Back to the address they started from (production or a preview), which Mailchimp must know.
  const origin = req.nextUrl.origin;
  return NextResponse.redirect(authUrl(mailchimpRedirectUri(origin), signState({ businessId, userId, origin })));
}
