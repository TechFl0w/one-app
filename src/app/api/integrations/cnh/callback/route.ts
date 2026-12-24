import { NextResponse, type NextRequest } from "next/server";
import { tenantDb } from "@/lib/supabase/tenant";
import { CnhError } from "@/integrations/cnhFieldOps";
import { cnhRedirectUri, connectCnh, readState } from "@/server/cnhFieldOps";

/** CNH sends the farmer back here after they allow access: keep the connection. */
export async function GET(req: NextRequest) {
  const state = readState(req.nextUrl.searchParams.get("state") ?? "");
  if (!state) return new Response("This link has expired — connect again from Settings › Integrations.", { status: 400 });
  const back = (msg: string) => NextResponse.redirect(`${state.origin}/b/${state.businessId}/settings/integrations/cnh?cnh=${encodeURIComponent(msg)}`);
  const code = req.nextUrl.searchParams.get("code");
  if (!code) return back(req.nextUrl.searchParams.get("error") === "access_denied" ? "cancelled" : "failed");
  try {
    await connectCnh(tenantDb(state.businessId), { businessId: state.businessId, userId: state.userId, code, redirectUri: cnhRedirectUri(state.origin) });
    return back("connected");
  } catch (e) {
    console.error("cnh connect", e);
    if (e instanceof CnhError && e.message === "no_offline_access") return back("no_offline_access");
    return back("failed");
  }
}
