import { markSvg } from "@/brand/mark";

/**
 * Tailor Waves' own browser-tab icon, the simple mark (business sites show their own). A new address
 * on purpose: browsers keep a tab icon per address for a long time, and /one-app-icon.svg once served
 * the old One App "1", so some browsers kept showing it.
 */
export function GET() {
  return new Response(markSvg(32), { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } });
}
