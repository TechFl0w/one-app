"use server";

import { loadContactPeople, publicSite } from "@/server/site";
import { HUMAN_CHECK_FAILED, humanCheck } from "@/server/humanCheck";
import { ensureEmailSettings, sendEmail } from "@/server/email";
import { RecordError } from "@/engine/records";
import { getEntitlements } from "@/server/billing";
import { optInValues } from "@/integrations/consent";
import { contactEmail, leadSource, sourceField } from "@/engine/site";
import { countSiteEvent } from "@/server/siteStats";
import { tenantDb } from "@/lib/supabase/tenant";
import { LIMITS, publicAllowed } from "@/server/rateLimit";

/** The website's contact form: adds the person to the business (a lead or client record). */
export async function submitContact(slug: string, _prev: { ok?: boolean; message?: string }, form: FormData): Promise<{ ok?: boolean; message?: string }> {
  if (String(form.get("website") ?? "")) return { ok: true, message: "Thanks — we’ll be in touch." }; // honeypot
  if (slug === "demo") return { ok: true, message: "Thanks! (This is the sample salon — nothing was sent.)" };
  const s = await publicSite(slug);
  const c = s?.blueprint.site?.contact;
  if (!s || !c) return { message: "This form isn’t available right now." };
  if ((await getEntitlements(s.businessId)).readOnly) return { message: "This form isn’t available right now." };
  if ((await humanCheck(String(form.get("human") ?? ""), "contact")) !== "ok") return { message: HUMAN_CHECK_FAILED };
  if (!(await publicAllowed(s.businessId, "contact", LIMITS.contactPerVisitor, LIMITS.contactPerBusiness))) return { message: "Too many messages from here just now. Please wait a few minutes and try again." };
  const name = String(form.get("name") ?? "").trim().slice(0, 100);
  const email = String(form.get("email") ?? "").trim().slice(0, 200);
  const phone = String(form.get("phone") ?? "").trim().slice(0, 40);
  const message = String(form.get("message") ?? "").trim().slice(0, 2000);
  if (!name) return { message: "Please give your name." };
  if (!email && !phone) return { message: "Please give an email or phone number so we can reply." };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { message: "That email address doesn’t look right." };
  // Who it's for (a practitioner): checked against the live list, so a forged id reaches no one.
  const toId = String(form.get("to") ?? "").slice(0, 64);
  const forPerson = c.to && toId ? (await loadContactPeople(s.blueprint, s.backend).catch(() => [])).find((p) => p.id === toId) : undefined;
  const values: Record<string, unknown> = { [c.name]: name };
  if (forPerson && c.to?.link) values[c.to.link] = forPerson.id;
  if (c.email && email) values[c.email] = email;
  if (c.phone && phone) values[c.phone] = phone;
  // Where the lead came from: the landing page and the ad or post's tags, in a "Source" field or the message.
  const pageId = String(form.get("page") ?? "");
  const page = s.blueprint.site?.pages?.find((p) => p.id === pageId) ?? null;
  const utm = (k: string) => String(form.get(`utm_${k}`) ?? "").slice(0, 100);
  const via = leadSource(page, { source: utm("source"), medium: utm("medium"), campaign: utm("campaign") });
  const sourceTo = sourceField(s.blueprint);
  if (via && sourceTo) values[sourceTo] = via;
  const note = forPerson && !c.to?.link ? `${message}${message ? "\n\n" : ""}(for ${forPerson.name})` : message;
  if (c.message && (note || (via && !sourceTo))) values[c.message] = via && !sourceTo ? `${note}${note ? "\n\n" : ""}(via ${via})` : note;
  Object.assign(values, optInValues(s.blueprint.tables.find((t) => t.id === c.table), form.get("opt_in") === "true"));
  try {
    const rec = await s.backend.createRecord(c.table, values);
    await countSiteEvent(s.businessId, page?.id ?? "home", "lead").catch(() => {});
    await emailContact(s.businessId, s.blueprint.business.name, rec.id, forPerson, { name, email, phone, message, via }).catch((e) => console.error("website contact email:", e));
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

/**
 * The message by email: to the person the visitor picked, else to the owner's address (Settings ›
 * Email). Replies go straight to the visitor. The record is already saved, so a failed email
 * loses nothing.
 */
async function emailContact(businessId: string, business: string, recordId: string, forPerson: { name: string; email: string } | undefined, v: { name: string; email: string; phone: string; message: string; via?: string }) {
  const db = tenantDb(businessId, "public");
  const settings = await ensureEmailSettings(db, businessId, business);
  const to = forPerson?.email ?? settings.ownerEmail;
  if (!to) return;
  const mail = contactEmail(business, { ...v, forName: forPerson?.name });
  const r = await sendEmail(db, settings, { to, subject: mail.subject, text: mail.text, ...(v.email ? { replyTo: v.email } : {}), key: `site_contact:${recordId}` });
  if (!r.sent) console.error("website contact email not sent:", r.reason);
}
