import { NextResponse } from "next/server";
import { isOwnAddress } from "@/engine/siteAddress";

/**
 * Browsers, bookmarks and search engines ask every host for /favicon.ico. Tailor Waves' own hosts get
 * the mark; a business's site answers "not found" so its own icon (set by the page) is the only one.
 */
export function GET(request: Request) {
  const host = (request.headers.get("host") ?? "").toLowerCase().split(":")[0];
  if (!isOwnAddress(host, { appUrl: process.env.NEXT_PUBLIC_APP_URL, siteDomain: process.env.SITE_DOMAIN })) {
    return new NextResponse(null, { status: 404 });
  }
  return NextResponse.redirect(new URL("/tw-favicon.ico", request.url), { status: 302, headers: { "cache-control": "public, max-age=86400" } });
}
