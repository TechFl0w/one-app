import type { Message, ModelCall } from "./ownerAgent";
import { plainHistory } from "./ownerAgent";
import { addRequest, type TurnUsage } from "./usage";
import { MAX_HISTORY_MESSAGES } from "./transcript";

/**
 * Long chats. Every request sends the whole chat again on top of the assistant's instructions,
 * tools and the setup note (about 100K tokens on their own, read from cache). The chat part grows
 * with every message, and after a pause of more than 5 minutes it is written to the cache again at
 * the full write price: an 80K-token chat adds about $0.40 to the next message on Best ($5 per
 * million cache-write tokens), on top of the same again for each step of that turn read from cache.
 * Long chats also mix up older answers with newer ones (the Cuda parts chat, Dec 27, was about
 * 68K tokens and 42 messages when it started repeating itself).
 *
 * So once a chat passes either limit, the assistant suggests carrying on in a fresh chat, with
 * short notes of this one brought along. At MAX_HISTORY_MESSAGES the model history starts over
 * anyway; the same notes are then carried over by themselves instead of nothing.
 */

/** Messages in the model history (each turn adds 2 or more: tool calls and results count). */
export const LONG_CHAT_MESSAGES = 40;
/**
 * Rough tokens of the chat itself (not the instructions or the setup). Web searches make chats big
 * fast (a 3-question paint search on staging was about 50K), so this is set where a chat is big by
 * any measure, not after a few searches.
 */
export const LONG_CHAT_TOKENS = 80_000;

/** About how many tokens the saved chat takes (4 characters a token; images are already stripped). */
export function chatTokens(history: readonly Message[]): number {
  return Math.round(JSON.stringify(history).length / 4);
}

/** The chat is long enough that a fresh one would be cheaper and clearer. */
export function isLongChat(history: readonly Message[]): boolean {
  return history.length >= LONG_CHAT_MESSAGES || chatTokens(history) >= LONG_CHAT_TOKENS;
}

/** The model history is too long to carry on: the next turn starts from notes. */
export const mustStartOver = (history: readonly Message[]) => history.length > MAX_HISTORY_MESSAGES;

/** The model that writes the notes: the cheapest one (a long chat costs about a cent to sum up). */
export const NOTES_MODEL = "claude-haiku-5-5";

/** Most characters of the chat the notes are written from: the start (the ask) and the latest part. */
const MAX_NOTES_INPUT = 120_000;
const KEEP_START = 10_000;

const NOTES_SYSTEM = `You write hand-over notes when a business owner moves a long conversation with their Tailor Waves assistant into a fresh chat. The assistant reads your notes at the start of the new chat, and the owner sees them too.

Write at most 200 words, as short bullet points under these headings, leaving out a heading with nothing under it:
What we're working on
Decided
Done
Still open

Keep names, numbers, part numbers, prices, dates, links and ids exactly as written. Where the chat changed its mind, keep only the latest. Leave out greetings, what the app's setup looks like (the assistant sees the current setup separately) and anything settled that won't matter again. Plain text with "- " bullets, no preamble and no closing line.`;

/** The chat as plain lines ("Owner: …" / "Assistant: …"), without tool calls, notes from Tailor Waves or setup. */
export function chatAsText(history: Message[]): string {
  const lines = plainHistory(history)
    .map((m) => {
      const text = (m.content as string)
        .split("\n\n")
        .filter((p) => !p.startsWith("Note from Tailor Waves:") && !/^\[The owner is looking at /.test(p))
        .join("\n\n")
        .trim();
      return text ? `${m.role === "user" ? "Owner" : "Assistant"}: ${text}` : "";
    })
    .filter(Boolean);
  const all = lines.join("\n\n");
  if (all.length <= MAX_NOTES_INPUT) return all;
  return `${all.slice(0, KEEP_START)}\n\n[…earlier part of the chat left out…]\n\n${all.slice(all.length - (MAX_NOTES_INPUT - KEEP_START))}`;
}

/**
 * Short notes of a chat, for a fresh one to start from. null when there's nothing to sum up or the
 * model gave nothing back. Throws when the model call fails (the caller decides what to do).
 */
export async function chatNotes(input: { history: Message[]; title: string; model: ModelCall }): Promise<{ notes: string | null; usage: TurnUsage }> {
  const usage: TurnUsage = { model: NOTES_MODEL, requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 };
  const text = chatAsText(input.history);
  if (!text) return { notes: null, usage };
  const response = await input.model({
    model: NOTES_MODEL,
    max_tokens: 1200,
    system: NOTES_SYSTEM,
    messages: [{ role: "user", content: `The chat "${input.title}":\n\n${text}\n\nWrite the hand-over notes now.` }],
  });
  addRequest(usage, response.usage);
  const notes = response.content
    .filter((b) => b.type === "text")
    .map((b) => (b as { text: string }).text)
    .join("")
    .trim();
  return { notes: notes || null, usage };
}

/** Start of the note the model reads in a chat carried over from another. */
export const CARRIED_NOTE_START = "[Notes carried over from the owner's earlier chat";

/** The model history a carried-over chat starts from (the next message joins this user message). */
export function carriedHistory(title: string, notes: string): Message[] {
  return [
    {
      role: "user",
      content: `${CARRIED_NOTE_START} "${title}". The chat had grown long, so it carries on here. Use them as background; the current setup in each message is up to date, and the owner can ask about anything not in them.]\n\n${notes}`,
    },
  ];
}

/** A fresh chat's name: the old one with "(continued)", never twice. */
export function continuedTitle(title: string): string {
  const base = title.replace(/\s*\(continued\)\s*$/i, "").trim() || "Chat";
  const out = `${base} (continued)`;
  return out.length <= 80 ? out : `${base.slice(0, 80 - " (continued)".length - 1).trimEnd()}… (continued)`;
}

/** What the owner sees first in the fresh chat. */
export function carriedText(title: string, notes: string | null): string {
  return notes
    ? `I started this fresh chat and brought notes from “${title}”:\n\n${notes}\n\nCarry on from here.`
    : `I started this fresh chat from “${title}”. I couldn’t bring notes this time, so mention anything from that chat I should keep in mind.`;
}
