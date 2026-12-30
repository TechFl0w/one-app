import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { moduleById, moduleOf } from "@/modules/registry";
import { signPhotos } from "./site";

/** One business on the "Your businesses" screen. */
export interface BusinessCard {
  id: string;
  name: string;
  /** Its industry module (tailorwaves/chiro, tailorwaves/farm…): picks the icon. */
  kind: string;
  /** The industry in words ("Chiro & health clinics"). */
  kindLabel: string;
  /** The signed-in person's role there (none for a super admin looking in). */
  role?: "owner" | "admin" | "staff";
  /** A test business (captured emails and texts). */
  test: boolean;
  /** The business's logo, signed for an hour. */
  logo?: string;
  createdAt: string;
}

const FARM = /\bfarms?\b|ranch|acres|grain|cattle/i;

/**
 * Everything the business picker shows, in three reads at once: the businesses (RLS keeps them to
 * the caller's), the caller's role in each, and each one's module and logo from its live setup
 * (just those two values, not the whole setup). Logos are signed in one go per business that has one.
 */
export async function listBusinessCards(supabase: SupabaseClient, userId: string | undefined): Promise<BusinessCard[]> {
  const [biz, roles, setups] = await Promise.all([
    supabase.from("businesses").select("id, name, type, is_test, created_at").order("created_at"),
    userId ? supabase.from("memberships").select("business_id, role").eq("user_id", userId) : Promise.resolve({ data: [], error: null }),
    supabase.from("current_blueprints").select("business_id, logo:json->business->logo, module:json->business->module->>id"),
  ]);
  if (biz.error) throw new Error(biz.error.message);
  const roleOf = new Map((roles.data ?? []).map((r) => [r.business_id as string, r.role as BusinessCard["role"]]));
  const setupOf = new Map(
    (setups.data ?? []).map((s) => [s.business_id as string, { logo: (s.logo as { path?: string } | null)?.path, module: s.module as string | null }]),
  );

  const logos = await Promise.all(
    (biz.data ?? []).map(async (b) => {
      const path = setupOf.get(b.id)?.logo;
      if (!path) return [b.id, undefined] as const;
      const signed = await signPhotos(b.id, [path]).catch(() => ({}) as Record<string, string>);
      return [b.id, signed[path]] as const;
    }),
  );
  const logoOf = new Map(logos);

  return (biz.data ?? []).map((b) => {
    const stored = setupOf.get(b.id)?.module ?? undefined;
    const type = (b.type as string) || "other";
    const mod =
      moduleById(stored) ??
      (FARM.test(b.name) && (type === "other" || type === "farm") ? moduleById("tailorwaves/farm")! : moduleOf({ business: { name: b.name, type, module: undefined } as never, tables: [] }).module);
    return {
      id: b.id as string,
      name: b.name as string,
      kind: mod.id,
      kindLabel: mod.label,
      role: roleOf.get(b.id),
      test: !!b.is_test,
      logo: logoOf.get(b.id),
      createdAt: b.created_at as string,
    };
  });
}
