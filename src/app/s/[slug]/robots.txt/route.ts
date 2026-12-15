import { type NextRequest } from "next/server";
import { publicSite } from "@/server/site";
import { robotsTxt } from "@/engine/seo";
import { isOwnAddress } from "@/engine/siteAddress";

/** robots.txt of a website on its own address: open to search engines, with the sitemap's address. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const s = await publicSite(slug);
  if (!s?.blueprint.site) return new Response("Not found", { status: 404 });
  const host = (req.headers.get("host") ?? "").toLowerCase().split(":")[0];
  // On the site's own address (its domain or <slug>.<SITE_DOMAIN>) the sitemap sits beside it;
  // on the app's address robots.txt isn't read at /s/<slug>, so it names none.
  const own = !host || isOwnAddress(host, { appUrl: process.env.NEXT_PUBLIC_APP_URL, siteDomain: process.env.SITE_DOMAIN });
  const origin = own ? null : `https://${host}`;
  return new Response(robotsTxt(origin), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
