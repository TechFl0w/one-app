import "server-only";
import { NextResponse } from "next/server";
import { getClaims } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Back to the Connect AI apps page with the check's result (nothing secret goes in the address). */
export function back(origin: string, businessId: string, result: Record<string, string>) {
  return NextResponse.redirect(`${origin}/b/${businessId}/settings/connections?${new URLSearchParams(result)}#check`);
}

/** The signed-in person, if they own or run this business. */
export async function managerId(businessId: string): Promise<string | null> {
  const { data } = await getClaims();
  const uid = data?.claims.sub;
  if (!uid) return null;
  const supabase = await createClient();
  const { data: m } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", uid).maybeSingle();
  return m && ["owner", "admin"].includes(m.role) ? uid : null;
}
