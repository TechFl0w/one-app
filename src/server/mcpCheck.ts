import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { mcpBusinessUrl } from "@/mcp/urls";

/**
 * "Test connection" on the Connect AI apps page: this server plays an AI app against itself, the
 * whole way an app like ChatGPT or Muse does it. It starts from the business's MCP address, follows
 * the discovery documents to the sign-in service, signs the owner in there, calls a tool with the
 * token it gets, then throws the token (and any sign-in details it made) away. The result says
 * which sign-in service answered and whose account it was, so a staging connection that lands on
 * live, or details made on the wrong copy, show up at once.
 */
export type CheckMode = "app" | "details";
export const CHECK_LABEL = "Connection check";
export const CHECK_COOKIE = "tw_mcp_check";

export const checkClientId = (origin: string) => `${origin}/api/mcp-check/client.json`;
export const checkCallback = (origin: string) => `${origin}/api/mcp-check/callback`;

/** The client ID metadata document AI apps publish (ChatGPT's is chatgpt.com/oauth/client.json). */
export function checkClientDocument(origin: string) {
  return {
    client_id: checkClientId(origin),
    client_name: "Tailor Waves connection check",
    client_uri: origin,
    redirect_uris: [checkCallback(origin)],
    grant_types: ["authorization_code"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
}

export class CheckError extends Error {
  constructor(readonly step: string, message: string) {
    super(message);
  }
}

export interface Discovery {
  resource: string;
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  revocationEndpoint?: string;
  /** AI apps can register themselves: by client ID metadata document (ChatGPT, Claude) or by dynamic registration. */
  cimd: boolean;
  dcr: boolean;
  authMethods: string[];
}

async function getJson(url: string, step: string): Promise<Record<string, unknown>> {
  const r = await fetch(url, { headers: { accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!r?.ok) throw new CheckError(step, `${url} answered ${r ? r.status : "nothing"}.`);
  return (await r.json().catch(() => ({}))) as Record<string, unknown>;
}

/** Discovery as an AI app does it: knock on the MCP address, then follow where the answer points. */
export async function discover(origin: string, businessId: string): Promise<Discovery> {
  const resource = mcpBusinessUrl(origin, businessId);
  const knock = await fetch(resource, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: initParams() }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  const header = knock?.headers.get("www-authenticate") ?? "";
  const metaUrl = /resource_metadata="([^"]+)"/.exec(header)?.[1];
  if (knock?.status !== 401 || !metaUrl) throw new CheckError("address", `The address didn’t ask for sign-in the way AI apps expect (status ${knock?.status ?? "none"}).`);
  const prm = await getJson(metaUrl, "address");
  if (prm.resource !== resource) throw new CheckError("address", `The address’s discovery document names ${String(prm.resource)} instead of itself.`);
  const issuer = (prm.authorization_servers as string[] | undefined)?.[0];
  if (!issuer) throw new CheckError("address", "The address names no sign-in service.");
  const as = await getJson(`${issuer.replace(/\/$/, "")}/.well-known/oauth-authorization-server`, "signin");
  return {
    resource,
    issuer,
    authorizationEndpoint: String(as.authorization_endpoint ?? ""),
    tokenEndpoint: String(as.token_endpoint ?? ""),
    revocationEndpoint: typeof as.revocation_endpoint === "string" ? as.revocation_endpoint : undefined,
    cimd: as.client_id_metadata_document_supported === true,
    dcr: typeof as.registration_endpoint === "string",
    authMethods: (as.token_endpoint_auth_methods_supported as string[] | undefined) ?? ["client_secret_basic"],
  };
}

export const initParams = () => ({ protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "tailor-waves-check", version: "1.0.0" } });

export function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url"), state: randomBytes(16).toString("base64url") };
}

export function authorizeUrl(d: Discovery, clientId: string, callback: string, challenge: string, state: string) {
  const u = new URL(d.authorizationEndpoint);
  u.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: callback,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    scope: "profile email",
    resource: d.resource,
  }).toString();
  return u.toString();
}

function clientAuth(d: Discovery, clientId: string, secret: string | undefined, body: URLSearchParams): Record<string, string> {
  if (!secret) {
    body.set("client_id", clientId);
    return {};
  }
  if (!d.authMethods.includes("client_secret_basic") && d.authMethods.includes("client_secret_post")) {
    body.set("client_id", clientId);
    body.set("client_secret", secret);
    return {};
  }
  return { authorization: `Basic ${Buffer.from(`${encodeURIComponent(clientId)}:${encodeURIComponent(secret)}`).toString("base64")}` };
}

export async function exchangeCode(d: Discovery, clientId: string, secret: string | undefined, code: string, verifier: string, callback: string): Promise<string> {
  const body = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: callback, code_verifier: verifier, resource: d.resource });
  const headers = { "content-type": "application/x-www-form-urlencoded", accept: "application/json", ...clientAuth(d, clientId, secret, body) };
  const r = await fetch(d.tokenEndpoint, { method: "POST", headers, body, signal: AbortSignal.timeout(10_000) }).catch(() => null);
  const j = (await r?.json().catch(() => ({}))) as { access_token?: string; error?: string; error_description?: string } | undefined;
  if (!r?.ok || !j?.access_token) throw new CheckError("token", j?.error_description ?? j?.error ?? `The sign-in service answered ${r?.status ?? "nothing"}.`);
  return j.access_token;
}

export async function revoke(d: Discovery, clientId: string, secret: string | undefined, token: string) {
  if (!d.revocationEndpoint) return;
  const body = new URLSearchParams({ token });
  const headers = { "content-type": "application/x-www-form-urlencoded", ...clientAuth(d, clientId, secret, body) };
  await fetch(d.revocationEndpoint, { method: "POST", headers, body, signal: AbortSignal.timeout(10_000) }).catch(() => null);
}

export async function rpc(resource: string, token: string, id: number, method: string, params: unknown) {
  const r = await fetch(resource, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  const j = (await r?.json().catch(() => null)) as { result?: Record<string, unknown>; error?: { message?: string } } | null;
  if (!r?.ok || !j?.result) throw new CheckError("tools", j?.error?.message ?? `The address answered ${r?.status ?? "nothing"} to ${method}.`);
  return j.result;
}

/** Uses the token like an AI app: start, list the tools, and run one that only reads. */
export async function callTools(resource: string, token: string): Promise<number> {
  await rpc(resource, token, 1, "initialize", initParams());
  const list = await rpc(resource, token, 2, "tools/list", {});
  const tools = (list.tools as { name: string }[] | undefined) ?? [];
  const call = await rpc(resource, token, 3, "tools/call", { name: "get_setup", arguments: {} });
  if (call.isError) throw new CheckError("tools", "The get_setup tool answered with an error.");
  return tools.length;
}

/** The token's issuer and subject, read (not verified: the MCP call above did that). */
export function tokenClaims(token: string): { iss?: string; sub?: string } {
  try {
    const p = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { iss?: string; sub?: string };
    return { iss: p.iss, sub: p.sub };
  } catch {
    return {};
  }
}
