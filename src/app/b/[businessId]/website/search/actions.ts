"use server";

import { createClient } from "@/lib/supabase/server";
import { getClaims } from "@/lib/auth";
import { tenantDb } from "@/lib/supabase/tenant";
import { allow } from "@/server/rateLimit";
import { checkPage, type Finding } from "@/engine/seo";

export type PageCheck = { url: string; score: number; title: string | null; description: string | null; findings: Finding[] } | { url: string; error: string };

/** The SEO checkup of one public page (the business's own site or any other), for Website › Search. */
export async function checkWebsite(businessId: string, _prev: PageCheck | null, form: FormData): Promise<PageCheck | null> {
  const url = String(form.get("url") ?? "").trim().slice(0, 500);
  if (!url) return null;
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const { data: m } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", (claims?.claims.sub as string) ?? "").maybeSingle();
  if (!m) return { url, error: "Only people in this business can run the checkup." };
  if (!(await allow(tenantDb(businessId, "public"), businessId, "seo_check", { limit: 30, windowSeconds: 3600 }))) return { url, error: "That's a lot of checkups in an hour. Try again a little later." };
  try {
    const { fetchForSeo } = await import("@/server/seoFetch");
    const r = checkPage(await fetchForSeo(url));
    return { url, score: r.score, title: r.page.title || null, description: r.page.description ?? null, findings: r.findings };
  } catch (e) {
    const { SeoFetchError } = await import("@/server/seoFetch");
    return { url, error: e instanceof SeoFetchError ? e.message : "The page couldn't be checked. Check the address and try again." };
  }
}
