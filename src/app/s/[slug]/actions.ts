"use server";

import { publicSite } from "@/server/site";
import { RecordError } from "@/engine/records";
import { getEntitlements } from "@/server/billing";
import { optInValues } from "@/integrations/consent";
import { leadSource, sourceField } from "@/engine/site";
import { countSiteEvent } from "@/server/siteStats";
import { tenantDb } from "@/lib/supabase/tenant";
import { LIMITS, publicAllowed } from "@/server/rateLimit";
import { recordAdSource, visitFrom } from "@/server/adEvents";
import { after } from "next/server";
import { headers } from "next/headers";

/** The website's contact form: adds the person to the business (a lead or client record). */
export async function submitContact(slug: string, _prev: { ok?: boolean; message?: string }, form: FormData): Promise<{ ok?: boolean; message?: string }> {
  if (String(form.get("website") ?? "")) return { ok: true, message: "Thanks — we’ll be in touch." }; // honeypot
  if (slug === "demo") return { ok: true, message: "Thanks! (This is the sample salon — nothing was sent.)" };
  const s = await publicSite(slug);
  const c = s?.blueprint.site?.contact;
  if (!s || !c) return { message: "This form isn’t available right now." };
  if ((await getEntitlements(s.businessId)).readOnly) return { message: "This form isn’t available right now." };
  if (!(await publicAllowed(s.businessId, "contact", LIMITS.contactPerVisitor, LIMITS.contactPerBusiness))) return { message: "Too many messages from here just now. Please wait a few minutes and try again." };
  const name = String(form.get("name") ?? "").trim().slice(0, 100);
  const email = String(form.get("email") ?? "").trim().slice(0, 200);
  const phone = String(form.get("phone") ?? "").trim().slice(0, 40);
  const message = String(form.get("message") ?? "").trim().slice(0, 2000);
  if (!name) return { message: "Please give your name." };
  if (!email && !phone) return { message: "Please give an email or phone number so we can reply." };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { message: "That email address doesn’t look right." };
  const values: Record<string, unknown> = { [c.name]: name };
  if (c.email && email) values[c.email] = email;
  if (c.phone && phone) values[c.phone] = phone;
  // Where the lead came from: the landing page and the ad or post's tags, in a "Source" field or the message.
  const pageId = String(form.get("page") ?? "");
  const page = s.blueprint.site?.pages?.find((p) => p.id === pageId) ?? null;
  const utm = (k: string) => String(form.get(`utm_${k}`) ?? "").slice(0, 100);
  const via = leadSource(page, { source: utm("source"), medium: utm("medium"), campaign: utm("campaign") });
  const sourceTo = sourceField(s.blueprint);
  if (via && sourceTo) values[sourceTo] = via;
  if (c.message && (message || (via && !sourceTo))) values[c.message] = via && !sourceTo ? `${message}${message ? "\n\n" : ""}(via ${via})` : message;
  Object.assign(values, optInValues(s.blueprint.tables.find((t) => t.id === c.table), form.get("opt_in") === "true"));
  try {
    const lead = await s.backend.createRecord(c.table, values);
    await countSiteEvent(s.businessId, page?.id ?? "home", "lead").catch(() => {});
    // The ad click and campaign tags behind the lead, and its Lead event to Meta and TikTok (after
    // the visitor has their answer; it never holds up or breaks the form).
    const visit = visitFrom((k) => form.get(k));
    const userAgent = (await headers()).get("user-agent") ?? undefined;
    const tracking = s.blueprint.site?.tracking;
    after(() => recordAdSource(s.businessId, tracking, visit, { tableId: c.table, recordId: lead.id, kind: "lead", pageId: page?.id ?? "home" }, { userAgent, send: true }));
    return { ok: true, message: `Thanks, ${name.split(" ")[0]} — ${s.blueprint.business.name} will get back to you soon.` };
  } catch (e) {
    // The owner's setup can need a field the form doesn't ask for: a visitor can't fix that, so
    // they get a plain message (and it's logged) rather than "Stage is required".
    console.error("website contact form:", e instanceof RecordError ? e.message : e);
    // …and the owner hears about it (once a day), since this is a lost lead.
    if (e instanceof RecordError) {
      const day = new Date().toISOString().slice(0, 10);
      await Promise.resolve()
        .then(() => tenantDb(s.businessId, "public").from("notifications")
        .upsert(
          { business_id: s.businessId, key: `site_contact_failed:${day}:${(email || phone).slice(0, 60)}`, message: `Your website couldn’t save an enquiry from ${name}: ${e.message}. Ask the assistant to fix the form, and contact them at ${email || phone}.`, link: { page: "website" } },
          { onConflict: "business_id,key", ignoreDuplicates: true },
        ))
        .then(({ error }) => error && console.error("contact failure notice:", error.message), (err) => console.error("contact failure notice:", err));
    }
    return { message: "Sorry — this form couldn’t be sent just now. Please call or email us instead." };
  }
}

/**
 * A visit to the website or one of its landing pages, sent by the visitor's browser once the page
 * shows (so crawlers and link previews aren't counted).
 */
export async function countVisit(slug: string, pageId: string): Promise<void> {
  if (slug === "demo") return;
  const s = await publicSite(slug);
  if (!s || (pageId !== "home" && !s.blueprint.site?.pages?.some((p) => p.id === pageId))) return;
  await countSiteEvent(s.businessId, pageId, "view").catch(() => {});
}
