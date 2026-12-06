import "server-only";
import { auth } from "@clerk/nextjs/server";
import { createClient as createSupabase } from "@supabase/supabase-js";
import { supabaseEnv } from "./env";
import { tokenSecondsLeft } from "./token";

/**
 * Supabase client for server components, server actions and route handlers, acting as the
 * signed-in person: it sends their Clerk session token, which Supabase accepts as a third-party
 * auth provider, so row-level security applies exactly as before (the token's `sub` is the user id).
 * Pass `source: "ai"` when the owner assistant is acting, so the audit log records it.
 */
export async function createClient(opts: { source?: "ai" | "import" } = {}) {
  const { getToken } = await auth(); // reads the request, so pages using this are always dynamic
  const { url, key } = supabaseEnv();
  // The request's session token lives ~60s; an assistant turn can run longer. Once it is close to
  // expiry, mint a fresh one from Clerk (cached until it too runs low).
  let current: string | null = null;
  const accessToken = async () => {
    if (current && tokenSecondsLeft(current) > 15) return current;
    const fromRequest = await getToken();
    current = fromRequest && tokenSecondsLeft(fromRequest) > 15 ? fromRequest : await getToken({ expiresInSeconds: 300 });
    return current;
  };
  return createSupabase(url, key, {
    accessToken,
    auth: { persistSession: false, autoRefreshToken: false },
    // Lets the audit log tell the assistant's writes apart (public.request_source()).
    ...(opts.source ? { global: { headers: { "x-one-source": opts.source } } } : {}),
  });
}
