/**
 * How well-known APIs expect their key, so the owner only ever pastes the key itself: the app
 * (or the assistant) fills in the name, host, header and what goes before the key.
 */
export interface KeyPreset {
  /** Suggested key name, used as secret("NAME") in server code. */
  name: string;
  /** What the owner sees ("YouTube"). */
  label: string;
  host: string;
  header: string;
  /** Text before the key in the header ("Bearer "), or "" for the key on its own. */
  prefix: string;
  /** Where to get a key, for the owner. */
  help?: string;
}

const google = (name: string, label: string, host: string, help: string): KeyPreset => ({ name, label, host, header: "X-Goog-Api-Key", prefix: "", help });

export const KEY_PRESETS: KeyPreset[] = [
  google("YOUTUBE", "YouTube", "youtube.googleapis.com", "Google Cloud Console → APIs & Services → Credentials → Create API key (enable “YouTube Data API v3”)."),
  google("GOOGLE_MAPS", "Google Maps", "maps.googleapis.com", "Google Cloud Console → APIs & Services → Credentials → Create API key."),
  google("GOOGLE_PLACES", "Google Places", "places.googleapis.com", "Google Cloud Console → APIs & Services → Credentials → Create API key."),
  google("GEMINI", "Gemini", "generativelanguage.googleapis.com", "aistudio.google.com → Get API key."),
  { name: "OPENAI", label: "OpenAI", host: "api.openai.com", header: "Authorization", prefix: "Bearer ", help: "platform.openai.com → API keys." },
  { name: "ANTHROPIC", label: "Anthropic", host: "api.anthropic.com", header: "x-api-key", prefix: "", help: "console.anthropic.com → API keys." },
  { name: "STRIPE", label: "Stripe", host: "api.stripe.com", header: "Authorization", prefix: "Bearer ", help: "Stripe Dashboard → Developers → API keys (a restricted key is best)." },
  { name: "SHIPPO", label: "Shippo", host: "api.goshippo.com", header: "Authorization", prefix: "ShippoToken ", help: "Shippo → Settings → API." },
  { name: "AIRTABLE", label: "Airtable", host: "api.airtable.com", header: "Authorization", prefix: "Bearer ", help: "airtable.com/create/tokens." },
  { name: "NOTION", label: "Notion", host: "api.notion.com", header: "Authorization", prefix: "Bearer ", help: "notion.so/my-integrations → New integration → Internal secret." },
  { name: "GITHUB", label: "GitHub", host: "api.github.com", header: "Authorization", prefix: "Bearer ", help: "GitHub → Settings → Developer settings → Personal access tokens." },
  { name: "SLACK", label: "Slack", host: "slack.com", header: "Authorization", prefix: "Bearer ", help: "api.slack.com/apps → your app → OAuth & Permissions → Bot token." },
  { name: "MAILERLITE", label: "MailerLite", host: "connect.mailerlite.com", header: "Authorization", prefix: "Bearer ", help: "MailerLite → Integrations → API." },
  { name: "BREVO", label: "Brevo", host: "api.brevo.com", header: "api-key", prefix: "", help: "Brevo → SMTP & API → API keys." },
  { name: "RESEND", label: "Resend", host: "api.resend.com", header: "Authorization", prefix: "Bearer ", help: "resend.com → API Keys." },
  { name: "HUBSPOT", label: "HubSpot", host: "api.hubapi.com", header: "Authorization", prefix: "Bearer ", help: "HubSpot → Settings → Integrations → Private apps → Access token." },
  { name: "PIPEDRIVE", label: "Pipedrive", host: "api.pipedrive.com", header: "x-api-token", prefix: "", help: "Pipedrive → Personal preferences → API." },
  { name: "MONEYBIRD", label: "Moneybird", host: "moneybird.com", header: "Authorization", prefix: "Bearer ", help: "Moneybird → Settings → Developers → API tokens." },
  { name: "EXACT_ONLINE", label: "Exact Online", host: "start.exactonline.nl", header: "Authorization", prefix: "Bearer ", help: "Exact Online app centre → your app." },
  { name: "QUICKBOOKS", label: "QuickBooks", host: "quickbooks.api.intuit.com", header: "Authorization", prefix: "Bearer ", help: "developer.intuit.com → your app → Keys." },
  { name: "XERO", label: "Xero", host: "api.xero.com", header: "Authorization", prefix: "Bearer ", help: "developer.xero.com → your app." },
  { name: "SHOPIFY", label: "Shopify", host: "admin.shopify.com", header: "X-Shopify-Access-Token", prefix: "", help: "Shopify admin → Settings → Apps → Develop apps → Admin API access token." },
  { name: "OPENWEATHER", label: "OpenWeather", host: "api.openweathermap.org", header: "x-api-key", prefix: "", help: "home.openweathermap.org/api_keys." },
  { name: "MOLLIE", label: "Mollie", host: "api.mollie.com", header: "Authorization", prefix: "Bearer ", help: "Mollie Dashboard → Developers → API keys." },
];

/** Turns what someone typed ("https://api.x.com/v1/…") into a bare host. */
export function cleanHost(input: string): string {
  return input.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/?#:].*$/, "");
}

/** The preset for a host: exact, else the API's family (any *.googleapis.com uses Google's key header). */
export function presetForHost(input: string): KeyPreset | null {
  const host = cleanHost(input);
  if (!host) return null;
  const exact = KEY_PRESETS.find((p) => p.host === host);
  if (exact) return exact;
  if (host.endsWith(".googleapis.com")) return { name: host.split(".")[0].toUpperCase().replace(/[^A-Z0-9]/g, "_"), label: host, host, header: "X-Goog-Api-Key", prefix: "" };
  if (host.endsWith(".myshopify.com")) return { ...KEY_PRESETS.find((p) => p.name === "SHOPIFY")!, host };
  return null;
}

/** A key name from a service name or host ("api.goshippo.com" → "GOSHIPPO"). */
export function keyNameFor(input: string): string {
  const host = cleanHost(input);
  const base = host.includes(".") ? (host.split(".").filter((p) => !["api", "www", "app", "com", "io", "net", "org", "co", "dev"].includes(p))[0] ?? host) : input;
  const name = base.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  return /^[A-Z]/.test(name) ? name : `KEY_${name}`.slice(0, 40);
}

/**
 * The key's full settings from as little as the host: a known API's own settings, else the most
 * common ones (Authorization: Bearer …). Anything given explicitly wins.
 */
export function keySettings(input: { host: string; name?: string; header?: string; prefix?: string }): { name: string; host: string; header: string; prefix: string; known: boolean } {
  const host = cleanHost(input.host);
  const preset = presetForHost(host);
  return {
    name: input.name || preset?.name || keyNameFor(host),
    host,
    header: input.header || preset?.header || "Authorization",
    prefix: input.prefix ?? preset?.prefix ?? "Bearer ",
    known: !!preset,
  };
}

/** What a request with this key sends, for showing the owner (never with the real key). */
export const headerPreview = (header: string, prefix: string) => `${header}: ${prefix}••••`;
