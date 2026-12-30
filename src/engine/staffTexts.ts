import { toE164 } from "@/whatsapp/core";

/**
 * Staff texts (pure parts): a shop texts its own employees from Settings › Team. Every shop gets
 * it with no setup: texts go from Tailor Waves' own number (TWILIO_STAFF_FROM) with the shop's
 * name in front, or from the shop's own number when it has one. Each person signs up themselves on
 * the shop's sign-up page and ticks the consent box; the first text they get is the opt-in
 * confirmation. Nobody is ever texted on a number someone else typed in. STOP turns texts off and
 * START turns them back on (the carrier and Twilio also enforce STOP on their side).
 */

export type StaffPhoneStatus = "invited" | "active" | "opted_out";

export const STATUS_LABEL: Record<StaffPhoneStatus, string> = {
  invited: "Not signed up",
  active: "Gets texts",
  opted_out: "Stopped texts",
};

/** The longest staff message an owner can write (plus the shop name in front, it stays well under Twilio's 1,600). */
export const MAX_STAFF_TEXT = 640;

/** Keywords people text back. STOP (and the carriers' other stop words) stop, START (or YES) turns texts back on, HELP asks. */
export type StaffKeyword = "yes" | "stop" | "start" | "help";

const STOP = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "OPTOUT", "REVOKE"]);
const START = new Set(["START", "UNSTOP", "OPTIN"]);
const YES = new Set(["YES", "Y", "YEP", "YEAH", "OK", "OKAY", "SURE", "AGREE", "OUI"]);
const HELP = new Set(["HELP", "INFO"]);

export function staffKeyword(body: string): StaffKeyword | null {
  const word = body.trim().replace(/[.!\s]+$/g, "").toUpperCase();
  if (STOP.has(word)) return "stop";
  if (START.has(word)) return "start";
  if (YES.has(word)) return "yes";
  if (HELP.has(word)) return "help";
  return null;
}

/** The shop's name as it goes in front of a text: plain, short, no line breaks. */
export const shopLabel = (name: string) => name.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40) || "Your workplace";

/** The made-up business on the public example pages (/texts/demo, /legal/staff-texts). */
export const SAMPLE_SHOP = "Riverbend Wellness";

/** Program details every consent box and confirmation names (carrier rules for the call to action). */
export const STAFF_TEXT_TOPICS = "shift and schedule changes, closures, work instructions and team updates";

/**
 * The words next to the (unticked) box on the shop's sign-up page. Saved with each person's consent.
 * Names the business, what the texts are, frequency, rates, HELP and STOP (Twilio codes 30568 to 30570).
 */
export const signupConsentText = (shop: string) =>
  `I agree to receive recurring work text messages from ${shopLabel(shop)} (${STAFF_TEXT_TOPICS}) at the mobile number above, sent through Tailor Waves. Message frequency varies. Message and data rates may apply. Reply HELP for help. Reply STOP to opt out at any time.`;

/** The first text anyone gets, right after they sign up (or text START after STOP): the registered opt-in confirmation. */
export const confirmText = (shop: string) =>
  `${shopLabel(shop)} via Tailor Waves: You're signed up for work texts from ${shopLabel(shop)}. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out.`;

export type StaffSignup = { name: string; phone: string };

/** What someone typed on the sign-up page: cleaned, or what's wrong in words. */
export function parseStaffSignup(input: { name?: unknown; phone?: unknown; agreed?: unknown }): { ok: true; value: StaffSignup } | { ok: false; error: string } {
  const name = String(input.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!name) return { ok: false, error: "Add your name." };
  const phone = toE164(String(input.phone ?? ""));
  if (!phone) return { ok: false, error: "Add your mobile number (10 digits, like 204 555 0101)." };
  if (input.agreed !== true) return { ok: false, error: "Tick the box to agree to work texts. You won’t get any texts without it." };
  return { ok: true, value: { name, phone } };
}

/** A message from the shop to its staff. The shop's name goes in front so people know who it's from on a shared number. */
export function staffText(shop: string, body: string): string {
  return `${shopLabel(shop)}: ${body.replace(/\r\n/g, "\n").trim().slice(0, MAX_STAFF_TEXT)}`;
}

/** What the owner typed in "Text staff": cleaned, or what's wrong in words. */
export function parseStaffMessage(raw: unknown): { ok: true; body: string } | { ok: false; error: string } {
  const body = String(raw ?? "").replace(/\r\n/g, "\n").trim();
  if (!body) return { ok: false, error: "Write a message first." };
  if (body.length > MAX_STAFF_TEXT) return { ok: false, error: `Keep it under ${MAX_STAFF_TEXT} characters (it’s ${body.length}).` };
  return { ok: true, body };
}

/** Who a "Text staff" send reaches: only people who agreed. The rest are counted so the owner knows. */
export function staffRecipients<T extends { id: string; status: StaffPhoneStatus }>(phones: T[], picked: "all" | string[]): { send: T[]; waiting: number; stopped: number } {
  const chosen = picked === "all" ? phones : phones.filter((p) => picked.includes(p.id));
  return {
    send: chosen.filter((p) => p.status === "active"),
    waiting: chosen.filter((p) => p.status === "invited").length,
    stopped: chosen.filter((p) => p.status === "opted_out").length,
  };
}

/** One send in the owner's "Recent texts": the outbound key is `staff:<batch>:<phone id>`. */
export const staffKey = (batch: string, phoneId: string) => `staff:${batch}:${phoneId}`;
export const batchOfKey = (key: string) => (key.startsWith("staff:") ? key.split(":")[1] ?? null : null);

/** Answer to HELP (registered with Twilio's toll-free verification): brand, what these texts are, support contact, rates, STOP. */
export const helpText = (supportEmail: string) =>
  `Tailor Waves: You get work texts or appointment reminders from a business that uses Tailor Waves. For help, email ${supportEmail}. Msg & data rates may apply. Reply STOP to opt out.`;

/** Ideas in the "Text staff" box, for the kind of business (its module), so owners start from something real. */
const IDEAS: Record<string, string[]> = {
  farm: [
    "Harvest starts at 7 tomorrow. Meet at the north yard.",
    "Rain today, so no field work. Shop jobs only.",
    "Bin 3 is full. Switch the auger to bin 4.",
    "Seeder is down for repairs. Hold off on the east quarter.",
  ],
  chiro: ["The clinic opens at 10 tomorrow.", "Staff meeting Friday at 8 before the first patient.", "The front desk is short today. Can anyone cover 1 to 5?"],
  salon: ["We open at 10 tomorrow.", "Team meeting Monday at 9.", "Can anyone take a 3 pm client today?"],
};
const IDEAS_DEFAULT = ["Team meeting tomorrow at 9.", "We’re closed Monday for the holiday.", "Can anyone cover a shift on Saturday?"];

export function staffTextIdeas(moduleId?: string): string[] {
  const name = moduleId?.split("/")[1] ?? "";
  return IDEAS[name] ?? IDEAS_DEFAULT;
}

// ---------- appointment reminders to a business's own customers ----------
// Same number and the same rules: a customer agrees by ticking the box when they book, every text
// starts with the business's name, STOP stops them. No marketing: reminders only.

/** The text box on every customer form (booking page, website contact form, landing pages): unticked and optional. Saved with the consent. */
export const reminderConsentLabel = (shop: string) =>
  `Text me appointment reminders from ${shopLabel(shop)} at this number (one before each appointment). Message and data rates may apply. Reply HELP for help, STOP to opt out.`;

/** The first reminder text: confirms the sign-up right after a customer ticks the box. */
export const reminderOptInText = (shop: string) =>
  `${shopLabel(shop)} via Tailor Waves: You're signed up for appointment reminder texts from ${shopLabel(shop)}, one before each appointment. Msg & data rates may apply. Reply HELP for help, STOP to opt out.`;

/** The day-before reminder. */
export const reminderText = (shop: string, when: string) => `${shopLabel(shop)}: Reminder of your appointment ${when}. Reply C to confirm. Reply STOP to opt out.`;

/** Answer to C. */
export const reminderConfirmedText = (shop: string) => `Thanks, your appointment with ${shopLabel(shop)} is confirmed. See you then.`;

/** "C", "Confirm", "Confirmed", "Yes" (to a reminder) → confirm. */
export const isConfirmReply = (body: string) => /^(c|confirm(ed)?|yes|y)[.!\s]*$/i.test(body.trim());
