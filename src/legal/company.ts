/**
 * Who runs One App, for the legal pages, the security contact and support links (launch plan
 * items 34 and 37). Unset values show as a visible [placeholder] so a draft can't pass as final.
 */
type Env = Record<string, string | undefined>;
const v = (env: Env, key: string, placeholder: string) => env[key]?.trim() || `[${placeholder}]`;

export function company(env: Env = process.env) {
  return {
    product: "One App",
    name: v(env, "LEGAL_ENTITY_NAME", "Company legal name"),
    address: v(env, "LEGAL_ADDRESS", "Registered address"),
    jurisdiction: v(env, "LEGAL_JURISDICTION", "Province or state, country"),
    supportEmail: v(env, "SUPPORT_EMAIL", "support email"),
    privacyEmail: env.PRIVACY_EMAIL?.trim() || v(env, "SUPPORT_EMAIL", "privacy email"),
    securityEmail: v(env, "SECURITY_EMAIL", "security email"),
    statusUrl: env.STATUS_PAGE_URL?.trim() || null,
    /** Until a lawyer has reviewed the texts (LEGAL_REVIEWED=on), every page says it's a draft. */
    reviewed: env.LEGAL_REVIEWED === "on",
  };
}

/** Bump when a text changes in substance; shown on the pages and stored with consent. */
export const LEGAL_VERSION = "2026-12-09";

/** Services that process business data for us. Shown on /legal/subprocessors and referenced by the DPA. */
export const SUBPROCESSORS: { name: string; purpose: string; data: string; location: string; when?: string }[] = [
  { name: "Vercel Inc.", purpose: "Hosting the app and websites", data: "All data in transit; request logs", location: "United States (functions in the region we choose)" },
  { name: "Supabase Inc.", purpose: "Database and file storage", data: "All business data and files", location: "The region of our database project" },
  { name: "Clerk Inc.", purpose: "Sign-in and accounts", data: "Names, email addresses, sign-in details of owners and staff", location: "United States" },
  { name: "Anthropic PBC", purpose: "The AI assistant", data: "What's sent to the assistant: messages and the records it reads", location: "United States" },
  { name: "Stripe, Inc. / Stripe Payments Europe Ltd.", purpose: "Payments and One App billing", data: "Payment details, amounts, customer names and emails", location: "United States, Ireland" },
  { name: "Resend Inc.", purpose: "Sending and receiving email", data: "Email addresses and message contents", location: "United States" },
  { name: "Twilio Inc.", purpose: "WhatsApp and text messages", data: "Phone numbers and message contents", location: "United States", when: "When a business turns on WhatsApp & texts" },
  { name: "Meta Platforms, Inc.", purpose: "WhatsApp Business", data: "Phone numbers and message contents", location: "United States, Ireland", when: "When a business turns on WhatsApp" },
  { name: "Google LLC", purpose: "Calendar sync", data: "Booking times and titles", location: "United States", when: "When a business connects Google Calendar" },
  { name: "Intuit Mailchimp", purpose: "Marketing lists", data: "Names and email addresses of customers who agreed to marketing", location: "United States", when: "When a business connects Mailchimp" },
  { name: "Functional Software, Inc. (Sentry)", purpose: "Error reports", data: "Technical error details (no record contents)", location: "United States" },
];
