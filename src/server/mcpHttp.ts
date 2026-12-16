import "server-only";
import { clerkClient } from "@clerk/nextjs/server";
import { isClerkConfigured } from "@/lib/clerkEnv";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createAdminClient } from "@/lib/supabase/admin";
import { tenantDb } from "@/lib/supabase/tenant";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { TOKEN_PREFIX } from "@/mcp/tokens";
import { buildMcpServer } from "@/mcp/server";
import { approvalsUrl, requestApproval, verifyToken } from "./mcp";
import { supabaseOwnerBackend } from "./ownerBackend";
import { allow, LIMITS } from "./rateLimit";
import { AI_APPS_OFF, aiAppsAllowed } from "./billing";
import { log } from "@/lib/log";
import type { OwnerBackend, PendingAction } from "@/agent/types";
import { mcpBusinessUrl, resourceMetadataUrl, wrongAudience } from "@/mcp/urls";

/**
 * Serves the MCP server over Streamable HTTP (stateless). Two ways in:
 * - OAuth (Claude.ai, ChatGPT…): a Clerk OAuth access token for an owner or admin. The business
 *   comes from the URL.
 * - Personal access token (one_…): for tools that take a header. The token picks the business.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function unauthorized(req: Request, businessId: string | undefined, message = "Sign in to Tailor Waves to connect.") {
  return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32001, message }, id: null }), {
    status: 401,
    headers: {
      "content-type": "application/json",
      "www-authenticate": `Bearer realm="one-app", resource_metadata="${resourceMetadataUrl(new URL(req.url).origin, businessId)}"`,
    },
  });
}

/**
 * OAuth (Claude.ai, ChatGPT…): Clerk is the authorization server. Clerk verifies the access token
 * and names the person; they must be an owner or admin of the business in the URL. Calls then run
 * like a personal access token's (service role, scoped to that business, approvals in their name).
 */
async function viaOAuth(token: string, businessId: string, origin: string): Promise<{ backend: OwnerBackend; approve: (a: PendingAction) => Promise<{ approvalUrl: string }>; db: ReturnType<typeof tenantDb> } | string> {
  if (!isClerkConfigured()) return "Sign-in for AI apps isn’t switched on for this server yet.";
  let userId: string;
  try {
    const t = await (await clerkClient()).idPOAuthAccessToken.verify(token);
    if (t.revoked || t.expired || !t.subject) {
      log.warn("mcp.oauth_rejected", { business_id: businessId, reason: t.revoked ? "revoked" : t.expired ? "expired" : "no_subject", client: t.clientId });
      return "Your sign-in expired. Reconnect Tailor Waves in your AI app.";
    }
    // A token made for another copy of Tailor Waves (say, live while this is staging) never works
    // here: say so plainly, so the owner removes the old connector instead of signing in again and again.
    if (wrongAudience(t.aud, origin)) {
      log.warn("mcp.oauth_rejected", { business_id: businessId, reason: "wrong_audience", client: t.clientId });
      return `This connection was made for another Tailor Waves address. Remove it from your AI app and add it again with ${mcpBusinessUrl(origin, businessId)}.`;
    }
    userId = t.subject;
  } catch (e) {
    log.warn("mcp.oauth_rejected", { business_id: businessId, reason: "verify_failed" }, e);
    return "Your sign-in expired. Reconnect Tailor Waves in your AI app.";
  }
  const admin = createAdminClient("mcp");
  const { data: m } = await admin.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId).maybeSingle();
  if (!m || !["owner", "admin"].includes(m.role)) {
    log.warn("mcp.oauth_rejected", { business_id: businessId, reason: "not_manager" });
    return "Only owners and admins of this business can connect AI apps.";
  }
  const owner = { tokenId: "oauth", businessId, userId };
  const db = tenantDb(businessId, "mcp"); // the AI app works on this business only
  return {
    backend: supabaseOwnerBackend(db, businessId, { verifiedManager: true, origin }),
    approve: (a) => requestApproval(db, owner, a, origin),
    db,
  };
}

export async function handleMcp(req: Request, pathBusinessId?: string): Promise<Response> {
  if (!isSupabaseConfigured()) return new Response("Not configured", { status: 503 });
  if (pathBusinessId && !UUID.test(pathBusinessId)) return new Response("Not found", { status: 404 });
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "");
  if (!m) return unauthorized(req, pathBusinessId);
  const bearer = m[1];

  let backend: OwnerBackend;
  let approve: (a: PendingAction) => Promise<{ approvalUrl: string }>;
  let businessId: string;
  let scoped: ReturnType<typeof tenantDb>;
  if (bearer.startsWith(TOKEN_PREFIX)) {
    const admin = createAdminClient("mcp");
    const owner = await verifyToken(admin, bearer);
    if (!owner || (pathBusinessId && owner.businessId !== pathBusinessId)) return unauthorized(req, pathBusinessId, "Invalid token.");
    businessId = owner.businessId;
    const db = tenantDb(owner.businessId, "mcp"); // the token's business only
    scoped = db;
    // Links and approvals stay on the address the app called (staging, a preview or live).
    const origin = new URL(req.url).origin;
    backend = supabaseOwnerBackend(db, owner.businessId, { verifiedManager: true, origin });
    approve = (a) => requestApproval(db, owner, a, origin);
  } else {
    if (!pathBusinessId) log.warn("mcp.oauth_rejected", { reason: "no_business_in_url", ua: req.headers.get("user-agent")?.slice(0, 80) });
    if (!pathBusinessId) return unauthorized(req, undefined, `Use your business’s own server URL (${mcpBusinessUrl(new URL(req.url).origin, "<business id>")}), shown under Connect AI apps.`);
    const r = await viaOAuth(bearer, pathBusinessId, new URL(req.url).origin);
    if (typeof r === "string") return unauthorized(req, pathBusinessId, r);
    ({ backend, approve, db: scoped } = r);
    businessId = pathBusinessId;
  }
  // A plan without AI apps: signed in fine, but not included (403, so the app doesn't ask to sign in again).
  if (!(await aiAppsAllowed(businessId))) {
    log.info("mcp.not_on_plan", { business_id: businessId });
    return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32003, message: AI_APPS_OFF }, id: null }), { status: 403, headers: { "content-type": "application/json" } });
  }
  if (!(await allow(scoped, businessId, "mcp", LIMITS.mcpPerBusiness))) {
    return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Too many requests: slow down and try again in a minute." }, id: null }), { status: 429, headers: { "content-type": "application/json", "retry-after": "60" } });
  }

  const server = buildMcpServer({ backend, requestApproval: approve });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    void server.close();
  }
}

