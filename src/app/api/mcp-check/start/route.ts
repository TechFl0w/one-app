import { NextResponse } from "next/server";
import { AI_APPS_OFF, aiAppsAllowed } from "@/server/billing";
import { createOAuthClient, removeOAuthClientsLabelled } from "@/server/oauthClients";
import { CHECK_COOKIE, CHECK_LABEL, CheckError, authorizeUrl, checkCallback, checkClientId, discover, pkce, type CheckMode } from "@/server/mcpCheck";
import { UUID, back, managerId } from "../shared";
import { isSuperAdmin } from "@/server/superAdmin";

/**
 * Starts the connection check (see src/server/mcpCheck.ts): ?business=<id>&mode=app|details.
 * "app" signs in the way ChatGPT and Claude do (they register themselves); "details" makes
 * throwaway sign-in details the way Muse uses them, and removes them afterwards.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const origin = url.origin;
  const businessId = url.searchParams.get("business") ?? "";
  const mode: CheckMode = url.searchParams.get("mode") === "details" ? "details" : "app";
  if (!UUID.test(businessId)) return new NextResponse("Not found", { status: 404 });
  // The connection test is a platform tool (Settings › AI apps shows it to super admins only).
  if (!(await isSuperAdmin())) return new NextResponse("Not found", { status: 404 });
  const uid = await managerId(businessId);
  if (!uid) return new NextResponse("Only owners and admins of this business can run the check.", { status: 403 });
  if (!(await aiAppsAllowed(businessId))) return back(origin, businessId, { check: "fail", mode, step: "plan", why: AI_APPS_OFF });
  try {
    const d = await discover(origin, businessId);
    let clientId = checkClientId(origin);
    let secret: string | undefined;
    if (mode === "app") {
      if (!d.cimd) throw new CheckError("signin", d.dcr ? "This copy’s sign-in service only offers the older way for apps to register, which ChatGPT no longer uses." : "This copy’s sign-in service doesn’t let AI apps like ChatGPT and Claude register themselves.");
    } else {
      await removeOAuthClientsLabelled(businessId, CHECK_LABEL);
      ({ clientId, clientSecret: secret } = await createOAuthClient(businessId, CHECK_LABEL, checkCallback(origin)));
    }
    const p = pkce();
    const res = NextResponse.redirect(authorizeUrl(d, clientId, checkCallback(origin), p.challenge, p.state));
    res.cookies.set(CHECK_COOKIE, JSON.stringify({ s: p.state, v: p.verifier, b: businessId, m: mode, c: clientId, k: secret, u: uid }), {
      httpOnly: true,
      secure: origin.startsWith("https:"),
      sameSite: "lax",
      path: "/api/mcp-check",
      maxAge: 600,
    });
    return res;
  } catch (e) {
    return back(origin, businessId, { check: "fail", mode, step: e instanceof CheckError ? e.step : "start", why: (e instanceof Error ? e.message : "It stopped.").slice(0, 200) });
  }
}
