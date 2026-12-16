/**
 * Who runs Tailor Waves, for the legal pages, the security contact and support links (launch plan
 * items 34 and 37). Unset values show as a visible [placeholder] so a draft can't pass as final.
 */
type Env = Record<string, string | undefined>;
const get = (env: Env, key: string) => env[key]?.trim() || undefined;
const v = (env: Env, key: string, placeholder: string) => get(env, key) ?? `[${placeholder}]`;

/** Our own details; the env overrides them (e.g. a different entity in another deployment). */
const DEFAULTS = {
  LEGAL_ENTITY_NAME: "Building Waves Tech Ltd",
  LEGAL_TRADING_NAME: "Tailor Waves",
  SUPPORT_EMAIL: "hello@buildingwaves.tech",
  LEGAL_JURISDICTION: "the Province of British Columbia and the federal laws of Canada that apply there",
  LEGAL_COURTS: "the courts of British Columbia",
};

export function company(env: Env = process.env) {
  const e: Env = { ...DEFAULTS, ...Object.fromEntries(Object.entries(env).filter(([, x]) => x?.trim())) };
  const entity = v(e, "LEGAL_ENTITY_NAME", "Company legal name");
  const trading = get(e, "LEGAL_TRADING_NAME");
  const number = get(e, "LEGAL_COMPANY_NUMBER");
  const address = get(e, "LEGAL_ADDRESS");
  const jurisdiction = v(e, "LEGAL_JURISDICTION", "Governing law");
  const courts = v(e, "LEGAL_COURTS", "Courts");
  const supportEmail = v(e, "SUPPORT_EMAIL", "support email");
  return {
    product: "Tailor Waves",
    /** How the texts name us: "Building Waves Tech Ltd (trading as Tailor Waves)". */
    name: trading ? `${entity} (trading as ${trading})` : entity,
    entity,
    /** The full identification line: entity, number, where registered, registered office (when given). */
    who: [
      trading ? `${trading} is a trading name of ${entity}` : entity,
      number && `incorporation number ${number}`,
      address && `registered office ${address}`,
    ].filter(Boolean).join(", "),
    address: address ?? null,
    jurisdiction,
    courts,
    supportEmail,
    privacyEmail: get(e, "PRIVACY_EMAIL") ?? supportEmail,
    securityEmail: get(e, "SECURITY_EMAIL") ?? supportEmail,
    statusUrl: get(e, "STATUS_PAGE_URL") ?? null,
    /** Until a lawyer has reviewed the texts (LEGAL_REVIEWED=on), every page says it's a draft. */
    reviewed: e.LEGAL_REVIEWED === "on",
  };
}

/** Bump when a text changes in substance; shown on the pages and stored with consent. */
export const LEGAL_VERSION = "2026-12-12";

/** Services that process business data for us. Shown on /legal/subprocessors and referenced by the DPA. */
export const SUBPROCESSORS: { name: string; purpose: string; data: string; location: string; when?: string }[] = [
  { name: "Vercel Inc.", purpose: "Hosting the app and websites", data: "All data in transit; request logs", location: "United States (functions in the region we choose)" },
  { name: "Supabase Inc.", purpose: "Database and file storage", data: "All business data and files", location: "The region of our database project" },
  { name: "Clerk Inc.", purpose: "Sign-in and accounts", data: "Names, email addresses, sign-in details of owners and staff", location: "United States" },
  { name: "Anthropic PBC", purpose: "The AI assistant", data: "What's sent to the assistant: messages and the records it reads", location: "United States" },
  { name: "Stripe, Inc. / Stripe Payments Europe Ltd.", purpose: "Payments and Tailor Waves billing", data: "Payment details, amounts, customer names and emails", location: "United States, Ireland" },
  { name: "Resend Inc.", purpose: "Sending and receiving email", data: "Email addresses and message contents", location: "United States" },
  { name: "Twilio Inc.", purpose: "WhatsApp and text messages", data: "Phone numbers and message contents", location: "United States", when: "When a business turns on WhatsApp & texts" },
  { name: "Meta Platforms, Inc.", purpose: "WhatsApp Business; Instagram and Facebook Page posting, comments and stats", data: "Phone numbers and message contents; posts, comments and account statistics", location: "United States, Ireland", when: "When a business turns on WhatsApp or connects Instagram or a Facebook Page" },
  { name: "Google LLC", purpose: "Calendar sync; YouTube posting, comments and stats", data: "Booking times and titles; videos, comments and channel statistics", location: "United States", when: "When a business connects Google Calendar or a YouTube channel" },
  { name: "TikTok Pte. Ltd. and its affiliates", purpose: "TikTok posting, comments and stats", data: "Videos, comments and account statistics", location: "Singapore, United States and other regions", when: "When a business connects TikTok" },
  { name: "Intuit Mailchimp", purpose: "Marketing lists", data: "Names and email addresses of customers who agreed to marketing", location: "United States", when: "When a business connects Mailchimp" },
  { name: "Functional Software, Inc. (Sentry)", purpose: "Error reports", data: "Technical error details (no record contents)", location: "United States" },
];
