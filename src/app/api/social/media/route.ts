import type { NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { FILES_BUCKET } from "@/lib/files";
import { readMediaProxy } from "@/server/social";

/**
 * A post's photo or video on our own address, for networks that only pull from a verified
 * domain (TikTok). Signed and time-limited; streams the file from storage.
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const path = readMediaProxy(q.get("p") ?? "", q.get("e") ?? "", q.get("s") ?? "");
  if (!path) return new Response("Not found", { status: 404 });
  const { data } = await createAdminClient().storage.from(FILES_BUCKET).createSignedUrl(path, 600);
  if (!data) return new Response("Not found", { status: 404 });
  const upstream = await fetch(data.signedUrl, { headers: req.headers.get("range") ? { range: req.headers.get("range")! } : {} });
  const headers = new Headers();
  for (const h of ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified"]) {
    const v = upstream.headers.get(h);
    if (v) headers.set(h, v);
  }
  headers.set("cache-control", "private, max-age=600");
  return new Response(upstream.body, { status: upstream.status, headers });
}
