import { frontDoorSitemap } from "@/engine/frontDoorSeo";

/** tailorwaves.com/sitemap.xml (the front door rewrites to here; business sites have their own). */
export function GET() {
  return new Response(frontDoorSitemap(process.env.NEXT_PUBLIC_APP_URL), {
    headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" },
  });
}
