import "server-only";
import { Blueprint } from "@/schema/blueprint";
import { createAdminClient } from "@/lib/supabase/admin";
import { tenantDb } from "@/lib/supabase/tenant";
import { supabaseOwnerBackend } from "./ownerBackend";
import { FILES_BUCKET, isBusinessFilePath } from "@/lib/files";
import { urlsFor } from "./siteDomain";
import { withoutDraft } from "@/engine/siteDraft";
import { contactPeople, type ContactPerson } from "@/engine/site";
import type { OwnerBackend } from "@/agent/types";

/**
 * The public website at /s/<slug> (the same slug as the booking page). Uses the service role
 * (visitors aren't signed in); everything is limited to the one business the slug belongs to.
 */
export async function publicSite(slug: string) {
  if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) return null;
  const admin = createAdminClient("public");
  const { data } = await admin.from("booking_pages").select("business_id, slug, enabled, site_domain, site_domain_landing, site_domain_root, site_domain_status").eq("slug", slug).maybeSingle();
  if (!data) return null;
  // Found the business by its public slug; from here on everything is locked to it.
  const db = tenantDb(data.business_id as string, "public");
  const { data: bp } = await db.from("current_blueprints").select("json").maybeSingle();
  const parsed = bp ? Blueprint.safeParse(bp.json) : null;
  if (!parsed?.success || !parsed.data.site?.enabled) return null;
  // Visitors get the live site only: a draft being worked on never leaves the server.
  return { blueprint: withoutDraft(parsed.data), businessId: data.business_id as string, slug, bookingOn: !!data.enabled && !!parsed.data.scheduling, urls: urlsFor(data), backend: supabaseOwnerBackend(db, data.business_id as string) };
}

/** Signed links for the site's photos (only files of this business). */
export async function signPhotos(businessId: string, paths: (string | undefined)[]): Promise<Record<string, string>> {
  const mine = [...new Set(paths.filter((p): p is string => !!p && isBusinessFilePath(businessId, p)))];
  if (!mine.length) return {};
  const { data } = await tenantDb(businessId, "public").storage.from(FILES_BUCKET).createSignedUrls(mine, 3600);
  return Object.fromEntries((data ?? []).filter((d) => d.path && d.signedUrl).map((d) => [d.path!, d.signedUrl as string]));
}

/** The people a site's contact form can be addressed to (site.contact.to), with their emails: server only. */
export async function loadContactPeople(bp: Blueprint, backend: Pick<OwnerBackend, "query">): Promise<ContactPerson[]> {
  const to = bp.site?.contact?.to;
  if (!to) return [];
  const { records } = await backend.query({ table: to.table, filters: [{ field: to.email, op: "not_empty" }], limit: 100 });
  return contactPeople(bp, records);
}
