import { markSvg } from "@/brand/mark";

/** Tailor Waves' own browser-tab icon, the simple mark (business sites show their own). */
export function GET() {
  return new Response(markSvg(32), { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } });
}
