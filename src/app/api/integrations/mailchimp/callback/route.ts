import { NextResponse, type NextRequest } from "next/server";
import { tenantDb } from "@/lib/supabase/tenant";
import { accountMetadata, exchangeCode } from "@/integrations/mailchimp";
import { mailchimpRedirectUri, readState, saveConnection } from "@/server/mailchimp";

/** Mailchimp sends the owner back here after they allow access: keep the connection. */
export async function GET(req: NextRequest) {
  const state = readState(req.nextUrl.searchParams.get("state") ?? "");
  if (!state) return new Response("This link has expired — connect again from Settings › Integrations.", { status: 400 });
  const back = (msg: string) => NextResponse.redirect(`${state.origin}/b/${state.businessId}/settings/integrations/marketing?mailchimp=${msg}#mailchimp`);
  const code = req.nextUrl.searchParams.get("code");
  if (!code) return back("cancelled");
  try {
    const token = await exchangeCode(code, mailchimpRedirectUri(state.origin));
    const account = await accountMetadata(token);
    await saveConnection(tenantDb(state.businessId), { businessId: state.businessId, userId: state.userId, token, account });
    return back("connected");
  } catch (e) {
    console.error("mailchimp connect", e);
    return back("failed");
  }
}
