import "server-only";
import { auth, currentUser } from "@clerk/nextjs/server";

/**
 * The signed-in person (Clerk). Same shape the app used with Supabase Auth's getClaims(), so call
 * sites read `claims.sub`. `email` costs a Clerk API call, so it's only fetched when asked for.
 */
export async function getClaims(opts: { email?: boolean } = {}): Promise<{ data: { claims: { sub: string; email?: string; name?: string } } | null }> {
  const { userId } = await auth();
  if (!userId) return { data: null };
  if (!opts.email) return { data: { claims: { sub: userId } } };
  const u = await currentUser();
  const email = u?.primaryEmailAddress?.emailAddress;
  const name = [u?.firstName, u?.lastName].filter(Boolean).join(" ") || undefined;
  return { data: { claims: { sub: userId, ...(email ? { email } : {}), ...(name ? { name } : {}) } } };
}

/** The verified primary email of the signed-in person (null if none is verified). */
export async function verifiedEmail(): Promise<string | null> {
  const u = await currentUser();
  const e = u?.primaryEmailAddress;
  return e && e.verification?.status === "verified" ? e.emailAddress : null;
}
