import { frontDoorRobots } from "@/engine/frontDoorSeo";

/** tailorwaves.com/robots.txt (the front door rewrites to here; business sites have their own). */
export function GET() {
  return new Response(frontDoorRobots(process.env.NEXT_PUBLIC_APP_URL), {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" },
  });
}
