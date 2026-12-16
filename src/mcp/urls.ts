/** Public URLs for the MCP server and its OAuth discovery documents (RFC 9728). */
export const mcpBusinessUrl = (origin: string, businessId: string) => `${origin}/api/mcp/${businessId}`;

export const resourceMetadataUrl = (origin: string, businessId?: string) =>
  `${origin}/.well-known/oauth-protected-resource/api/mcp${businessId ? `/${businessId}` : ""}`;

/**
 * Clerk is the authorization server (OAuth 2.1; AI apps register by client ID metadata document). Its address, the
 * "Frontend API", is encoded in the publishable key: pk_live_<base64("clerk.example.com$")>.
 */
export function clerkFrontendApi(publishableKey: string): string | null {
  const m = /^pk_(?:test|live)_(.+)$/.exec(publishableKey);
  if (!m) return null;
  try {
    const host = atob(m[1]).replace(/\$$/, "");
    return /^[a-z0-9.-]+$/i.test(host) ? `https://${host}` : null;
  } catch {
    return null;
  }
}

export function protectedResourceMetadata(origin: string, resourcePath: string, authorizationServer: string) {
  return {
    resource: `${origin}${resourcePath}`,
    authorization_servers: [authorizationServer],
    bearer_methods_supported: ["header"],
    resource_name: "Tailor Waves",
  };
}

/** True when the token names an MCP address, and none of them is on this server. */
export function wrongAudience(aud: string[] | undefined, origin: string): boolean {
  const ours = (aud ?? []).filter((a) => /^https?:\/\/[^/]+\/api\/mcp(\/|$)/.test(a));
  return ours.length > 0 && !ours.some((a) => a.startsWith(`${origin}/api/mcp`));
}
