import { NextResponse, type NextRequest } from "next/server";
import { publicSite, signPhotos } from "@/server/site";

/**
 * The link-preview picture of the website or a landing page (?page=lp_…). Social apps fetch it
 * whenever they want, so it signs a fresh photo link each time and redirects there.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const s = await publicSite(slug);
  const site = s?.blueprint.site;
  if (!s || !site) return new NextResponse(null, { status: 404 });
  const pageId = req.nextUrl.searchParams.get("page");
  const page = pageId ? site.pages?.find((p) => p.id === pageId) : undefined;
  const path = (page?.image ?? site.image ?? s.blueprint.business.cover)?.path;
  if (!path) return new NextResponse(null, { status: 404 });
  const url = (await signPhotos(s.businessId, [path]))[path];
  if (!url) return new NextResponse(null, { status: 404 });
  return NextResponse.redirect(url, { status: 302, headers: { "cache-control": "public, max-age=1800" } });
}
