/**
 * The AI apps an owner can connect to their business (over our MCP server), with the steps for each.
 * One list for the "Connect AI apps" page and the assistant, so both say the same thing.
 */
export interface AiApp {
  id: string;
  name: string;
  /** Other names owners use for it (lowercase). */
  aliases: string[];
  /** "oauth": paste the address and sign in. "token": the app needs a personal token as well. */
  auth: "oauth" | "token";
  steps: string[];
  /** How to use it on a phone once connected. */
  phone?: string;
  note?: string;
}

export const AI_APPS: AiApp[] = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    aliases: ["chatgpt", "chat gpt", "openai"],
    auth: "oauth",
    steps: [
      "Open chatgpt.com in a browser on your computer (the iPhone app can't add it, but uses it once it's added).",
      "Go to Settings › Apps › Advanced settings and turn on Developer mode.",
      "Back in Settings › Apps, choose Create. Name it “Tailor Waves”, paste the address below, pick OAuth as authentication and tick “I trust this application”.",
      "Choose Create, then sign in to Tailor Waves and allow it.",
    ],
    phone: "On your iPhone, open the ChatGPT app with the same account. In a chat, tap + and pick Tailor Waves.",
    note: "Needs a paid ChatGPT plan. In a Business or Enterprise workspace, an admin turns on Developer mode first.",
  },
  {
    id: "claude",
    name: "Claude",
    aliases: ["claude", "claude.ai", "anthropic"],
    auth: "oauth",
    steps: [
      "Open claude.ai or the Claude desktop app.",
      "Go to Settings › Connectors and choose Add custom connector.",
      "Name it “Tailor Waves” and paste the address below. Leave Advanced settings empty.",
      "Choose Add, then Connect, and sign in to Tailor Waves and allow it.",
    ],
    phone: "On your iPhone, open the Claude app with the same account. In a chat, tap + and turn on Tailor Waves.",
  },
  {
    id: "muse",
    name: "Muse (Meta)",
    aliases: ["muse", "meta muse", "meta ai"],
    auth: "token",
    steps: [
      "Create a token below and keep this page open.",
      "In Muse, say: “Build a custom connector to my Tailor Waves MCP server at <the address below>.”",
      "When Muse asks for the credential, enter it in its secure form (not the chat): header Authorization, value Bearer followed by your token.",
    ],
    phone: "Once Muse has built it, the connector works wherever you use Muse, your phone included.",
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
      "Look in the app's settings for Connectors, Apps, Integrations or “MCP server”.",
      "Add a custom one and paste the address below. If it offers sign-in (OAuth), choose that and sign in to Tailor Waves.",
      "If it asks for a key or header instead, create a token below and use the header Authorization: Bearer <token>.",
    ],
  },
];

/** The assistant's guide to connecting AI apps (static, so it stays in the cached prompt). */
export function aiAppsGuide(): string {
  const apps = AI_APPS.filter((a) => a.id !== "other")
    .map((a) => `  - ${a.name} (id ${a.id}${a.auth === "token" ? ", needs a personal token made on that page" : ", sign in with Tailor Waves"}): ${a.steps.join(" ")}${a.phone ? ` Phone: ${a.phone}` : ""}${a.note ? ` ${a.note}` : ""}`)
    .join("\n");
  return `- Connecting an AI app (ChatGPT, Claude, Muse, Gemini, Copilot, Perplexity, Claude Code, Cursor… — any AI assistant or chatbot) means letting it use this business: it gets the same tools as you, and risky actions wait under Approvals. "Connect X", "link X to the app", "use the app from X" where X is an AI app — or a name you don't recognise — is this, NOT an API key or a function. Answer straight away: a link to the "Connect AI apps" page for that app (the setup's AI apps line gives it; add ?app=<id>, e.g. [Connect ChatGPT](<link>?app=chatgpt)) and its steps in a short numbered list, plus how to use it on their phone. Never ask for an API key for this and never build anything. Only when X is clearly an outside service whose data should come in or go out (YouTube, Shopify, a supplier's site) is it an API-key connection. If X might be either, ask one short question whose first option is the AI app.
  Steps per app (the page shows the address to paste; for an app not listed, use id other: look in its settings for connectors / MCP, paste the address, sign in or use a token):
${apps}`;
}
