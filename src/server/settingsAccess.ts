import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getClaims } from "@/lib/auth";
import type { Role } from "./access";

/** The signed-in person's role in this business, or null. Read with their own client (RLS). */
export const myRole = cache(async (businessId: string): Promise<Role | null> => {
  const [supabase, { data }] = await Promise.all([createClient(), getClaims()]);
  const userId = data?.claims.sub;
  if (!userId) return null;
  const { data: m } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId).maybeSingle();
  return (m?.role as Role | undefined) ?? null;
});

/**
 * Shop settings are for owners and admins. Staff do day-to-day work only, so a settings page they
 * can't use sends them back to General (their account) instead of showing buttons that fail.
 * The database refuses their changes either way; this keeps the screens honest.
 */
export async function keepStaffOut(businessId: string) {
  if ((await myRole(businessId)) === "staff") redirect(`/b/${businessId}/settings`);
}

/**
 * Pages for running the business itself (website, landing pages, automations, activity, analytics,
 * setup checklist, approvals) are for owners and admins. Staff who open one land on the app's home.
 */
export async function ownersOnlyPage(businessId: string) {
  if ((await myRole(businessId)) === "staff") redirect(`/b/${businessId}`);
}
