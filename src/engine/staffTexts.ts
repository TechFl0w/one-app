import { toE164 } from "@/whatsapp/core";

/**
 * Staff texts (pure parts): a shop texts its own employees from Settings › Team. Every shop gets
 * it with no setup: texts go from Tailor Waves' own number (TWILIO_STAFF_FROM) with the shop's
 * name in front, or from the shop's own number when it has one. Each person agrees first by
 * replying YES to an invite text; STOP turns texts off and START turns them back on (the carrier
 * and Twilio also enforce STOP on their side, so we never text someone who stopped).
 */

export type StaffPhoneStatus = "invited" | "active" | "opted_out";

export const STATUS_LABEL: Record<StaffPhoneStatus, string> = {
  invited: "Waiting for YES",
  active: "Gets texts",
  opted_out: "Stopped texts",
};

/** The longest staff message an owner can write (plus the shop name in front, it stays well under Twilio's 1,600). */
export const MAX_STAFF_TEXT = 640;

export interface StaffPhoneInput {
  name: string;
  phone: string;
}

/**
 * What the owner pasted into "+ Add phones": one person per line, a name and a mobile number in
 * any order ("Sam Lee, 204 555 0101", "(204) 555-0101 Sam", "Sam: +12045550101"). Returns the
 * people it understood (each number once) and, for the rest, the line and what's wrong with it.
 */
export function parseStaffPhones(text: string): { people: StaffPhoneInput[]; problems: { line: string; reason: string }[] } {
  const people: StaffPhoneInput[] = [];
  const problems: { line: string; reason: string }[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    // The number: the longest run of digits, spaces, dots, dashes and brackets, with an optional +.
    const m = line.match(/\+?\(?\d[\d\s().-]{6,}\d/);
    const phone = m ? toE164(m[0]) : null;
    if (!m || !phone) {
      problems.push({ line: line.slice(0, 120), reason: "No mobile number found (use 10 digits, like 204 555 0101)" });
      continue;
    }
    const name = (line.slice(0, m.index) + " " + line.slice((m.index ?? 0) + m[0].length))
      .replace(/[,;:|\t]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80);
    if (!name) {
      problems.push({ line: line.slice(0, 120), reason: "Add their name before or after the number" });
      continue;
    }
    if (seen.has(phone)) continue;
    seen.add(phone);
    people.push({ name, phone });
  }
  return { people, problems };
}

/** Keywords people text back. YES/START agree, STOP (and the carriers' other stop words) stop, HELP asks. */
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

/** First text to a new staff phone. Says who, what, how to agree and how to stop (carrier rules). */
export const inviteText = (shop: string) =>
  `${shopLabel(shop)} would like to send you work texts (shifts, schedules and team updates) through Tailor Waves. Reply YES to agree. Reply STOP at any time to stop. Msg & data rates may apply.`;

/** Answer to YES or START (the opt-in message registered with Twilio's toll-free verification). */
export const confirmText = (shop: string) => `${shopLabel(shop)} via Tailor Waves: You're now opted in to texts from ${shopLabel(shop)}. For help, reply HELP. To opt out, reply STOP.`;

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

/** Answer to HELP (also what Twilio's toll-free verification was told). */
export const helpText = (supportEmail: string) => `You're receiving texts from your employer or provider through Tailor Waves. For assistance, reply HELP or email ${supportEmail}. To opt out, reply STOP.`;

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

/** The box on the booking form (unticked). */
export const reminderConsentLabel = (shop: string) => `Text me reminders about my appointments with ${shopLabel(shop)}. Msg & data rates may apply. Reply STOP to stop.`;

/** The day-before reminder. */
export const reminderText = (shop: string, when: string) => `${shopLabel(shop)}: Reminder of your appointment ${when}. Reply C to confirm. Reply STOP to opt out.`;

/** Answer to C. */
export const reminderConfirmedText = (shop: string) => `Thanks, your appointment with ${shopLabel(shop)} is confirmed. See you then.`;

/** "C", "Confirm", "Confirmed", "Yes" (to a reminder) → confirm. */
export const isConfirmReply = (body: string) => /^(c|confirm(ed)?|yes|y)[.!\s]*$/i.test(body.trim());
