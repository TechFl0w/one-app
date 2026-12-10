import { NextResponse } from "next/server";
import { publicSite, signPhotos } from "@/server/site";
import { publicBooking } from "@/server/bookingPage";
import { letterIcon } from "@/engine/siteIcon";

/**
 * A business's browser-tab icon (website, landing pages, booking page): its icon, else its logo
 * (a fresh signed link each time), else its first letter on its accent colour.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const s = await publicSite(slug);
  const b = s ?? (await publicBooking(slug).then((x) => (x ? { blueprint: x.blueprint, businessId: x.page.businessId } : null)));
  if (!b) return new NextResponse(null, { status: 404 });
  const bp = b.blueprint;
  const path = (bp.site?.favicon ?? bp.business.logo)?.path;
  if (path) {
    const url = (await signPhotos(b.businessId, [path]))[path];
    if (url) return NextResponse.redirect(url, { status: 302, headers: { "cache-control": "public, max-age=1800" } });
  }
  return new NextResponse(letterIcon(bp.business.name, bp.theme?.colors?.accent), { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=1800" } });
}
