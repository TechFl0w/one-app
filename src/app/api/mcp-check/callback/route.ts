import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { removeOAuthClientsLabelled } from "@/server/oauthClients";
import { CHECK_COOKIE, CHECK_LABEL, CheckError, checkCallback, discover, exchangeCode, revoke, tokenClaims, callTools, type CheckMode } from "@/server/mcpCheck";
import { UUID, back, managerId } from "../shared";
import { probeQuote } from "@/server/mcpProbe";

interface State { s: string; v: string; b: string; m: CheckMode; c: string; k?: string; u: string; pt?: string; pi?: string }

/** Where the sign-in service sends the connection check back: swap the code, use the tools, clean up. */
export async function GET(req: Request) {
  const res = await run(req);
  res.cookies.set(CHECK_COOKIE, "", { path: "/api/mcp-check", maxAge: 0 });
  return res;
}

async function run(req: Request): Promise<NextResponse> {
  const url = new URL(req.url);
  const origin = url.origin;
  const jar = await cookies();
  let st: State | null = null;
  try {
    st = JSON.parse(jar.get(CHECK_COOKIE)?.value ?? "null") as State | null;
  } catch {
    st = null;
  }
  if (!st || !UUID.test(st.b)) return new NextResponse("The check took too long, or was started in another browser. Start it again from Connect AI apps.", { status: 400 });
  const businessId = st.b;
  const mode = st.m;
  let token: string | null = null;
  let d: Awaited<ReturnType<typeof discover>> | null = null;
  try {
    const uid = await managerId(businessId);
    if (!uid || uid !== st.u) throw new CheckError("start", "You’re signed in to this page as someone else than when the check started.");
    const err = url.searchParams.get("error");
    if (err) throw new CheckError("signin", url.searchParams.get("error_description") ?? err);
    if (url.searchParams.get("state") !== st.s) throw new CheckError("signin", "The sign-in came back for another check.");
    d = await discover(origin, businessId);
    token = await exchangeCode(d, st.c, st.k, url.searchParams.get("code") ?? "", st.v, checkCallback(origin));
    const claims = tokenClaims(token);
    // TEST BRANCH ONLY: call the quote tools over MCP like an AI app and show what came back.
    if (st.pt && st.pi) return NextResponse.json(await probeQuote(d.resource, token, st.pt, st.pi));
    const tools = await callTools(d.resource, token);
    return back(origin, businessId, {
      check: "ok",
      mode,
      signin: new URL(d.issuer).host,
      tools: String(tools),
      same: claims.sub === uid ? "1" : "0",
    });
  } catch (e) {
    return back(origin, businessId, { check: "fail", mode, step: e instanceof CheckError ? e.step : "token", why: (e instanceof Error ? e.message : "It stopped.").slice(0, 200) });
  } finally {
    if (d && token) await revoke(d, st.c, st.k, token);
    if (mode === "details") await removeOAuthClientsLabelled(businessId, CHECK_LABEL).catch(() => undefined);
  }
}
