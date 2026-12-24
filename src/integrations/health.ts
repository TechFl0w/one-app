/**
 * Alerts for connections that broke and need the owner (access removed, payments switched off,
 * WhatsApp number taken offline). One notification per connection per day while it stays broken,
 * linking to Settings → Integrations, so a retry every few minutes doesn't flood the owner.
 */
export type ConnectionKind = "google_calendar" | "mailchimp" | "stripe" | "whatsapp" | "youtube" | "cnh";

const NAME: Record<ConnectionKind, string> = { google_calendar: "Google Calendar", mailchimp: "Mailchimp", stripe: "Stripe", whatsapp: "WhatsApp", youtube: "YouTube", cnh: "CNH FieldOps" };
const WHAT: Record<ConnectionKind, string> = {
  google_calendar: "stopped syncing because access was removed. Connect it again so bookings keep showing up in the calendar.",
  mailchimp: "stopped syncing because access was removed. Connect it again to keep your mailing list up to date.",
  stripe: "has paused card payments on your account, so clients can’t pay online. Open Payments to see what Stripe needs.",
  whatsapp: "went offline, so customers can’t reach you or the assistant there. Open WhatsApp settings to check it.",
  youtube: "stopped working because access was removed, so uploads, comments and stats are paused. Connect your channel again.",
  cnh: "stopped working because access was removed, so machines and hours no longer come in. Connect FieldOps again.",
};

/** `who`: which account, when a business can have several (a staff member's Google calendar). */
export function connectionAlert(kind: ConnectionKind, opts: { day: string; who?: string | null }): { key: string; message: string; link: { page: "integrations" } } {
  return {
    key: `conn:${kind}:${opts.who ?? "-"}:${opts.day}`,
    message: `${NAME[kind]}${opts.who ? ` (${opts.who})` : ""} ${WHAT[kind]}`,
    link: { page: "integrations" },
  };
}

/** True when an update turns something off that was on (not when it was never on). */
export const turnedOff = (before: boolean | null | undefined, after: boolean) => before === true && !after;
