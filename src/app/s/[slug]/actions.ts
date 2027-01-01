"use server";

import { publicSite } from "@/server/site";
import { RecordError } from "@/engine/records";
import { getEntitlements } from "@/server/billing";
import { optInValues } from "@/integrations/consent";
import { recordReminderConsent } from "@/server/staffTexts";
import { leadSource, sourceField } from "@/engine/site";
import { countSiteEvent } from "@/server/siteStats";
import { tenantDb } from "@/lib/supabase/tenant";
import { LIMITS, publicAllowed } from "@/server/rateLimit";
import { HUMAN_CHECK_FAILED, humanCheck } from "@/server/humanCheck";
import { ensureEnquiryTable } from "@/server/enquiries";
import { EQ, ENQUIRY_TABLE, enquiryClientTable, enquiryValues } from "@/engine/enquiries";
import type { Blueprint } from "@/schema/blueprint";
import type { SupabaseClient } from "@supabase/supabase-js";

/** In a hidden website's preview the form shows but sends nothing: the site isn't open to visitors yet. */
export async function previewContact(): Promise<{ ok?: boolean; message?: string }> {
  return { ok: true, message: "This is a preview, so nothing was sent. The form works once the website is published." };
}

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
  // Optional extras from quote forms and custom website forms (what they need, where, the rest).
  const service = String(form.get("service") ?? "").trim().slice(0, 200);
  const address = String(form.get("address") ?? "").trim().slice(0, 300);
  const details = String(form.get("details") ?? "").trim().slice(0, 4000);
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
  // The text box (only shown when the business can text): consent and the opt-in confirmation text.
  if (phone && form.get("text_reminders") === "true") await recordReminderConsent(s.businessId, phone, "website").catch((e) => console.error("website text consent:", e));
  const optIn = optInValues(s.blueprint.tables.find((t) => t.id === c.table), form.get("opt_in") === "true");
  Object.assign(values, optIn);
  const db = tenantDb(s.businessId, "public");
  const clientTable = enquiryClientTable(s.blueprint)?.id === c.table ? c.table : undefined;
  // The Enquiries inbox gets every message, linked to the client; a problem there is logged and
  // never stops the form. It's saved even when the contact record couldn't be, so no lead is lost.
  const enquiry = (clientId?: string) =>
    saveEnquiry(db, s.businessId, s.blueprint, s.backend.createRecord, { name, email, phone, message, service, address, details, from: via || "Website", clientId }).then(
      () => true,
      (e) => {
        console.error("website enquiry:", e);
        return false;
      },
    );
  const thanks = { ok: true, message: `Thanks, ${name.split(" ")[0]} — ${s.blueprint.business.name} will get back to you soon.` };
  try {
    // Someone who is already a client isn't added twice: the enquiry links to them instead.
    const known = clientTable ? await knownClient(db, clientTable, c.email ? { field: c.email, value: email } : null, c.phone ? { field: c.phone, value: phone } : null).catch(() => null) : null;
    if (known && Object.keys(optIn).length) await s.backend.updateRecord(c.table, known, optIn).catch((e) => console.error("website contact opt-in:", e));
    const contactId = known ?? (await s.backend.createRecord(c.table, values)).id;
    await enquiry(clientTable ? contactId : undefined);
    await countSiteEvent(s.businessId, page?.id ?? "home", "lead").catch(() => {});
    return thanks;
  } catch (e) {
    // The owner's setup can need a field the form doesn't ask for: a visitor can't fix that, so
    // they get a plain message (and it's logged) rather than "Stage is required".
    console.error("website contact form:", e instanceof RecordError ? e.message : e);
    // …and the owner hears about it (once a day), so they can fix the form.
    if (e instanceof RecordError) {
      const day = new Date().toISOString().slice(0, 10);
      await Promise.resolve()
        .then(() => db.from("notifications")
        .upsert(
          { business_id: s.businessId, key: `site_contact_failed:${day}:${(email || phone).slice(0, 60)}`, message: `Your website couldn’t save an enquiry from ${name}: ${e.message}. Ask the assistant to fix the form, and contact them at ${email || phone}.`, link: { page: "website" } },
          { onConflict: "business_id,key", ignoreDuplicates: true },
        ))
        .then(({ error }) => error && console.error("contact failure notice:", error.message), (err) => console.error("contact failure notice:", err));
    }
    // The message still reached the owner through the Enquiries inbox: the visitor is done.
    if (await enquiry()) {
      await countSiteEvent(s.businessId, page?.id ?? "home", "lead").catch(() => {});
      return thanks;
    }
    return { message: "Sorry — this form couldn’t be sent just now. Please call or email us instead." };
  }
}

/** An existing client with this email (any case) or phone, if there's exactly one way to tell. */
async function knownClient(db: SupabaseClient, table: string, byEmail: { field: string; value: string } | null, byPhone: { field: string; value: string } | null): Promise<string | null> {
  // (PostgREST reads * as a wildcard too, so such an address is only matched by phone.)
  if (byEmail?.value && !byEmail.value.includes("*")) {
    const pattern = byEmail.value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
    const { data } = await db.from("records").select("id").eq("table_id", table).filter(`data->>${byEmail.field}`, "ilike", pattern).limit(2);
    if (data?.length === 1) return data[0].id as string;
    if (data?.length) return null;
  }
  if (byPhone?.value) {
    const { data } = await db.from("records").select("id").eq("table_id", table).filter(`data->>${byPhone.field}`, "eq", byPhone.value).limit(2);
    if (data?.length === 1) return data[0].id as string;
  }
  return null;
}

/** Adds the message to the Enquiries inbox (made the first time) and tells the owner. */
async function saveEnquiry(
  db: SupabaseClient,
  businessId: string,
  bp: Blueprint,
  create: (table: string, values: Record<string, unknown>) => Promise<{ id: string }>,
  input: Parameters<typeof enquiryValues>[0],
): Promise<void> {
  const ready = await ensureEnquiryTable(db, businessId, bp);
  const link = ready.tables.find((t) => t.id === ENQUIRY_TABLE)?.fields.find((f) => f.id === EQ.client);
  const linkable = link?.type === "link" && link.to === enquiryClientTable(ready)?.id;
  const rec = await create(ENQUIRY_TABLE, enquiryValues({ ...input, clientId: linkable ? input.clientId : undefined }));
  const { error } = await db.from("notifications").upsert(
    { business_id: businessId, key: `enquiry:${rec.id}`, message: `New enquiry from ${input.name}${input.service ? ` about ${input.service}` : ""}`.slice(0, 300), link: { page: "enquiries" } },
    { onConflict: "business_id,key", ignoreDuplicates: true },
  );
  if (error) console.error("enquiry notice:", error.message);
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
