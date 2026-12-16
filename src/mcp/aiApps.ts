/**
 * The AI apps an owner can connect to their business (over our MCP server), with the steps for each.
 * One list for the "Connect AI apps" page and the assistant, so both say the same thing.
 */
export interface AiApp {
  id: string;
  name: string;
  /** Other names owners use for it (lowercase). */
  aliases: string[];
  /**
   * "oauth": paste the address and sign in (the app registers itself). "client": the app signs in too,
   * but wants a Client ID and secret first, made on the page ("Create sign-in details").
   * "token": the app needs a personal token instead.
   */
  auth: "oauth" | "client" | "token";
  /** Where the app sends people back after sign-in, for "client" apps (prefilled on the page). */
  callbackUrl?: string;
  steps: string[];
  /** How to use it on a phone once connected. */
  phone?: string;
  note?: string;
}

/** First step for apps that keep a connector: an old one keeps signing in where it was first made. */
const FRESH = "Added Tailor Waves to this app before? Delete that connector first. Don't edit it: an old one keeps signing in where it was first made.";

export const AI_APPS: AiApp[] = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    aliases: ["chatgpt", "chat gpt", "openai"],
    auth: "oauth",
    steps: [
      FRESH,
      "On chatgpt.com in a computer browser, open Settings › Apps › Advanced settings and turn on Developer mode.",
      "In Settings › Apps, choose Create. Name it “Tailor Waves”, paste the address below, pick OAuth and tick “I trust this application”. Leave Client ID and secret empty.",
      "Choose Create, sign in to Tailor Waves and allow it.",
    ],
    phone: "On your iPhone, open the ChatGPT app with the same account. In a chat, tap + and pick Tailor Waves.",
    note: "Needs a paid ChatGPT plan. In a Business or Enterprise workspace, an admin turns on Developer mode first. The iPhone app can't add it, but uses it once it's added.",
  },
  {
    id: "claude",
    name: "Claude",
    aliases: ["claude", "claude.ai", "anthropic"],
    auth: "oauth",
    steps: [
      FRESH,
      "In claude.ai or the Claude desktop app, open Settings › Connectors and choose Add custom connector.",
      "Name it “Tailor Waves” and paste the address below. Leave Advanced settings empty.",
      "Choose Add, then Connect, sign in to Tailor Waves and allow it.",
    ],
    phone: "On your iPhone, open the Claude app with the same account. In a chat, tap + and turn on Tailor Waves.",
  },
  {
    id: "muse",
    name: "Muse (Meta)",
    aliases: ["muse", "meta muse", "meta ai"],
    auth: "client",
    callbackUrl: "https://agent.meta.ai/api/hatch/oauth/callback",
    steps: [
      FRESH,
      "Choose Create sign-in details below and copy the Client ID and Client secret.",
      "In Muse, choose Add custom connector and paste the address below as the website. Use this page's address: the details only work with it.",
      "Paste the Client ID and Client secret (if Muse sends a secure page for them, open it in your normal browser, not inside WhatsApp).",
      "Tap Connect, sign in to Tailor Waves and allow it.",
    ],
    phone: "Once it's connected, Muse can use your business wherever you use Muse, your phone included.",
  },
  {
    id: "dev",
    name: "Claude Code, Cursor…",
    aliases: ["claude code", "cursor", "windsurf", "codex", "vs code", "vscode", "copilot"],
    auth: "token",
    steps: [
      "Create a token below.",
      "Claude Code: run the command it shows in your terminal.",
      "Other tools: add the address below as an HTTP MCP server with the header Authorization: Bearer <token>.",
    ],
  },
  {
    id: "other",
    name: "Another AI app",
    aliases: [],
    auth: "oauth",
    steps: [
      "In the app's settings, find Connectors, Apps, Integrations or “MCP server” and add a custom one with the address below.",
      "If it offers sign-in (OAuth), choose that, sign in to Tailor Waves and allow it.",
      "If it insists on a Client ID and secret, paste its callback (redirect) address below, choose Create sign-in details and copy both into the app.",
      "If it asks for a key or header instead, create a token below and use the header Authorization: Bearer <token>.",
    ],
  },
];

/** The assistant's guide to connecting AI apps (static, so it stays in the cached prompt). */
export function aiAppsGuide(): string {
  const apps = AI_APPS.filter((a) => a.id !== "other")
    .map((a) => `  - ${a.name} (id ${a.id}${a.auth === "token" ? ", needs a personal token made on that page" : a.auth === "client" ? ", sign in with Tailor Waves using a Client ID and secret made on that page" : ", sign in with Tailor Waves"}): ${a.steps.join(" ")}${a.phone ? ` Phone: ${a.phone}` : ""}${a.note ? ` ${a.note}` : ""}`)
    .join("\n");
  return `- Connecting an AI app (ChatGPT, Claude, Muse, Gemini, Copilot, Perplexity, Claude Code, Cursor… — any AI assistant or chatbot) means letting it use this business: it gets the same tools as you, and risky actions wait under Approvals. "Connect X", "link X to the app", "use the app from X" where X is an AI app — or a name you don't recognise — is this, NOT an API key or a function. Answer straight away: a link to the "Connect AI apps" page for that app (the setup's AI apps line gives it; add ?app=<id>, e.g. [Connect ChatGPT](<link>?app=chatgpt)) and its steps in a short numbered list, plus how to use it on their phone. Never ask for an API key for this and never build anything. Only when X is clearly an outside service whose data should come in or go out (YouTube, Shopify, a supplier's site) is it an API-key connection. If X might be either, ask one short question whose first option is the AI app.
  Client ID and Client secret: ChatGPT and Claude register themselves, so those boxes stay empty. An app that insists on them (Muse) gets them from "Create sign-in details" on its tab of that page — made there, shown once, and they only work with the address on that same page. When a connection that worked before fails, or signs in to the wrong account, the fix is to delete the connector in the AI app and add it fresh with the page's address (editing an old one keeps its old sign-in); the page's "Test the connection" checks the Tailor Waves side. When an AI app tells the owner to set something up in Clerk, a developer dashboard or an OAuth application, that is this button: owners never use Clerk (it's behind Tailor Waves' sign-in) — never repeat such instructions. Only point to things these steps or the page really show; if the owner says a step doesn't match what they see, believe them, say so plainly, and suggest the token method or telling the Tailor Waves team — don't send them back to look again.
  Steps per app (the page shows the address to paste; for an app not listed, use id other: look in its settings for connectors / MCP, paste the address, sign in or use a token):
${apps}`;
}
