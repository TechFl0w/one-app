/** Public URLs for the MCP server and its OAuth discovery documents (RFC 9728). */
export const mcpBusinessUrl = (origin: string, businessId: string) => `${origin}/api/mcp/${businessId}`;

export const resourceMetadataUrl = (origin: string, businessId?: string) =>
  `${origin}/.well-known/oauth-protected-resource/api/mcp${businessId ? `/${businessId}` : ""}`;

/**
 * Clerk is the authorization server (OAuth 2.1 with dynamic client registration). Its address, the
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
