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
    auth: "oauth",
    steps: [
      "In Muse, open Add custom connector.",
      "Paste the address below as the website. Muse adds Tailor Waves' sign-in address (clerk.tailorwaves.com) by itself.",
      "Leave Client ID and Client secret empty: Tailor Waves doesn't use them.",
      "Tap Connect, then sign in to Tailor Waves and allow it.",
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
  Our connection never has a Client ID or Client secret, and the page never shows one: whenever an app asks for them (Muse, Claude's Advanced settings, ChatGPT), they stay empty. Only point to things these steps or the page really show; if the owner says a step doesn't match what they see, believe them, say so plainly, and suggest the token method or telling the Tailor Waves team — don't send them back to look again.
  Steps per app (the page shows the address to paste; for an app not listed, use id other: look in its settings for connectors / MCP, paste the address, sign in or use a token):
${apps}`;
}
