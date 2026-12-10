import { letterIcon } from "@/engine/siteIcon";

/** One App's own browser-tab icon (business sites show their own). */
export function GET() {
  return new Response(letterIcon("1"), { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } });
}
