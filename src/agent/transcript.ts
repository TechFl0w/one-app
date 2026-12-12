import type { AgentResponse } from "./types";

/** One message as the chat panel shows it (the model history is stored separately). */
export interface ChatItem {
  id: string;
  role: "owner" | "assistant";
  text: string;
  response?: AgentResponse;
  /** What the owner did with a preview / confirmation. */
  resolved?: "kept" | "undone" | "confirmed" | "cancelled" | "failed" | "saved";
  at: string;
}

/** Most messages the model history may hold before a fresh one starts (append-only otherwise). */
export const MAX_HISTORY_MESSAGES = 60;
export const MAX_TRANSCRIPT_ITEMS = 200;

/** A new chat's name: the owner's first message, shortened ("New chat" before there is one). */
export function chatTitle(transcript: ChatItem[]): string {
  const first = transcript.find((i) => i.role === "owner")?.text ?? "";
  const line = first.split("\n")[0].replace(/\[\d+ images? attached\]/g, "").replace(/\s+/g, " ").trim();
  if (!line) return "New chat";
  return line.length > 60 ? `${line.slice(0, 59).replace(/\s+\S*$/, "")}…` : line;
}
