import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { userAgent } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentBlueprint } from "./blueprints";
import { ChangeSetError } from "@/engine/changeSet";
import { deviceFromUserAgent, type Device } from "@/engine/layout";
import { getClaims } from "@/lib/auth";
import { claimLegacyAccount } from "./account";

/** Per-request business context, shared by layouts and pages (React cache dedupes it). */
export const getBusinessContext = cache(async (businessId: string) => {
  const supabase = await createClient();
  const load = () =>
    Promise.all([getClaims(), getCurrentBlueprint(supabase, businessId), supabase.from("businesses").select("id, name").order("created_at")]).then(
      (ok) => ({ ok }) as const,
      (error: unknown) => ({ error }) as const,
    );
  // Someone who signed up before the move to Clerk gets their businesses on first visit. That check
  // runs beside the loads (one wait, not two); only when it just moved their businesses are the
  // loads done again, since they ran before the businesses were theirs.
  const [first, moved] = await Promise.all([load(), claimLegacyAccount(supabase)]);
  const result = moved ? await load() : first;
  if ("error" in result) {
    if (result.error instanceof ChangeSetError && result.error.code === "not_found") notFound();
    throw result.error;
  }
  const [{ data: claims }, blueprint, { data: businesses }] = result.ok;
  return {
    supabase,
    blueprint,
    userId: claims?.claims.sub as string | undefined,
    businesses: (businesses ?? []) as { id: string; name: string }[],
  };
});

export const getDevice = cache(async (): Promise<Device> => deviceFromUserAgent(userAgent({ headers: await headers() })));
