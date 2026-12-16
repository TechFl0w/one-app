import { NextResponse, type NextRequest } from "next/server";
import { ImageResponse } from "next/og";
import { publicSite, signPhotos } from "@/server/site";

/**
 * The link-preview picture of the website or a landing page (?page=lp_…). Social apps fetch it
 * whenever they want, so it signs a fresh photo link each time and redirects there. With no photo
 * (or one that can't be signed) it draws a card in the shop's colours with the page's title, so a
 * preview never comes out blank: a blank one lets ChatGPT and others pick a picture off the web.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const s = await publicSite(slug);
  const site = s?.blueprint.site;
  if (!s || !site) return new NextResponse(null, { status: 404 });
  const pageId = req.nextUrl.searchParams.get("page");
  const page = pageId ? site.pages?.find((p) => p.id === pageId) : undefined;
  const path = (page?.image ?? site.image ?? s.blueprint.business.cover)?.path;
  const url = path ? (await signPhotos(s.businessId, [path]))[path] : undefined;
  if (url) return NextResponse.redirect(url, { status: 302, headers: { "cache-control": "public, max-age=1800" } });
  const b = s.blueprint.business;
  return previewCard({ name: b.name, title: page?.title ?? site.title ?? b.name, line: page?.description ?? site.description ?? "", accent: s.blueprint.theme?.colors?.accent });
}

const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

/** A 1200×630 card: the page's title, a line about it and the business's name on its accent colour. */
function previewCard(c: { name: string; title: string; line: string; accent?: string }) {
  const bg = c.accent && /^#[0-9a-fA-F]{6}$/.test(c.accent) ? c.accent : "#0E4F63";
  const letter = [...(c.name.trim().match(/[\p{L}\p{N}]/u)?.[0] ?? "•")][0].toUpperCase();
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: bg, color: "#fff", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          <div style={{ width: 72, height: 72, borderRadius: 18, background: "rgba(255,255,255,0.18)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 40, fontWeight: 700 }}>{letter}</div>
          <div style={{ fontSize: 34, opacity: 0.92 }}>{clip(c.name, 48)}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ fontSize: c.title.length > 40 ? 60 : 72, fontWeight: 700, lineHeight: 1.1 }}>{clip(c.title, 90)}</div>
          {c.line ? <div style={{ fontSize: 30, opacity: 0.85, lineHeight: 1.3 }}>{clip(c.line, 140)}</div> : null}
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "cache-control": "public, max-age=1800" } },
  );
}
