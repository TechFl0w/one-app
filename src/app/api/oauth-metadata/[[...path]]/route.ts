import { NextResponse } from "next/server";
import { clerkFrontendApi, protectedResourceMetadata } from "@/mcp/urls";

/**
 * OAuth Protected Resource Metadata (RFC 9728), served at /.well-known/oauth-protected-resource/…
 * via a rewrite. Tells AI apps that Clerk signs people in for this MCP server.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/oauth-metadata/[[...path]]">) {
  const issuer = clerkFrontendApi(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "");
  if (!issuer) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const path = (await ctx.params).path ?? [];
  const resourcePath = path.length ? `/${path.join("/")}` : "/api/mcp";
  const origin = new URL(req.url).origin;
  return NextResponse.json(protectedResourceMetadata(origin, resourcePath, issuer), {
    headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=300" },
  });
}
