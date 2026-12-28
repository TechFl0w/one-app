import { markSvg } from "@/brand/mark";

/** The old address of the tab icon (now /tw-mark.svg), kept for bookmarks and pages saved with it. */
export function GET() {
  return new Response(markSvg(32), { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } });
}
