import { NextResponse, type NextRequest } from "next/server";
import { publicSite } from "@/server/site";
import { offerState } from "@/engine/site";
import { sitemapEntries, sitemapXml } from "@/engine/seo";

/**
 * The website's sitemap for search engines: <site>/sitemap.xml (the proxy brings the site's own
 * address here). The home page and every landing page that isn't kept out of search or over.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const s = await publicSite(slug);
  if (!s?.blueprint.site) return new NextResponse("Not found", { status: 404 });
  const tz = s.blueprint.business.timezone;
  const endedIds = new Set((s.blueprint.site.pages ?? []).filter((p) => offerState(p, tz).state === "ended").map((p) => p.id));
  const host = (req.headers.get("host") ?? "").toLowerCase().split(":")[0];
  const xml = sitemapXml(sitemapEntries(s.blueprint, s.urls, { host, endedIds }));
  return new NextResponse(xml, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
