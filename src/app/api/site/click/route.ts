import { NextResponse } from "next/server";
import { publicSite } from "@/server/site";
import { countSiteClick } from "@/server/siteStats";
import { CLICK_KINDS, cleanLabel, type ClickKind } from "@/engine/siteClicks";

/**
 * A visitor's click on the website or a landing page (sent by the page with sendBeacon). Public:
 * only counts, for a page that exists, in a fixed set of kinds; labels are short plain text.
 */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { slug?: unknown; page?: unknown; kind?: unknown; label?: unknown } | null;
  const slug = typeof b?.slug === "string" ? b.slug : "";
  const page = typeof b?.page === "string" ? b.page : "";
  const kind = typeof b?.kind === "string" && (CLICK_KINDS as readonly string[]).includes(b.kind) ? (b.kind as ClickKind) : null;
  const label = cleanLabel(typeof b?.label === "string" ? b.label : "");
  if (!kind || !label || slug === "demo" || !/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) return new NextResponse(null, { status: 204 });
  const s = await publicSite(slug).catch(() => null);
  if (s && (page === "home" || s.blueprint.site?.pages?.some((p) => p.id === page))) await countSiteClick(s.businessId, page, kind, label).catch(() => {});
  return new NextResponse(null, { status: 204 });
}
