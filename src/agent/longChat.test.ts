import { describe, expect, it, vi } from "vitest";
import type { Message, ModelCall } from "./ownerAgent";
import { carriedHistory, carriedText, CARRIED_NOTE_START, chatAsText, chatNotes, chatTokens, continuedTitle, isLongChat, LONG_CHAT_MESSAGES, LONG_CHAT_TOKENS, mustStartOver, NOTES_MODEL } from "./longChat";
import { MAX_HISTORY_MESSAGES } from "./transcript";

const turn = (owner: string, reply: string): Message[] => [
  { role: "user", content: [{ type: "text", text: owner }, { type: "text", text: "Current setup:\n- Tables: Parts" }] },
  { role: "assistant", content: [{ type: "text", text: reply }] },
];
const chat = (turns: number, words = 5): Message[] => Array.from({ length: turns }, (_, i) => turn(`Question ${i} ${"word ".repeat(words)}`, `Answer ${i} ${"word ".repeat(words)}`)).flat();

describe("long chats", () => {
  it("are long once they pass the message or token limit", () => {
    expect(isLongChat(chat(5))).toBe(false);
    expect(isLongChat(chat(LONG_CHAT_MESSAGES / 2))).toBe(true);
    // Few messages, but big ones (web search results, long designs).
    const big = chat(4, LONG_CHAT_TOKENS);
    expect(big.length).toBeLessThan(LONG_CHAT_MESSAGES);
    expect(chatTokens(big)).toBeGreaterThanOrEqual(LONG_CHAT_TOKENS);
    expect(isLongChat(big)).toBe(true);
  });

  it("are suggested well before the history has to start over", () => {
    expect(LONG_CHAT_MESSAGES).toBeLessThan(MAX_HISTORY_MESSAGES);
    expect(mustStartOver(chat(MAX_HISTORY_MESSAGES / 2))).toBe(false);
    expect(mustStartOver(chat(MAX_HISTORY_MESSAGES / 2 + 1))).toBe(true);
  });

  it("are summed up from what was said, without setup notes, tool calls or notes from Tailor Waves", () => {
    const history: Message[] = [
      { role: "user", content: [{ type: "text", text: "Find a Hellcat intercooler" }, { type: "text", text: "Current setup:\n- Tables: Parts" }, { type: "text", text: "Note from Tailor Waves: you can now search the web." }] },
      { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "query_records", input: {} }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "[secret rows]" }] },
      { role: "assistant", content: [{ type: "text", text: "Summit has one for $389." }] },
    ];
    const text = chatAsText(history);
    expect(text).toBe("Owner: Find a Hellcat intercooler\n\nAssistant: Summit has one for $389.");
  });

  it("keep the start and the latest part of a very long chat", () => {
    const text = chatAsText(chat(400, 60));
    expect(text.length).toBeLessThan(125_000);
    expect(text.startsWith("Owner: Question 0")).toBe(true);
    expect(text).toContain("[…earlier part of the chat left out…]");
    expect(text).toContain("Answer 399");
  });

  it("write notes with the cheapest model and count what they cost", async () => {
    const model = vi.fn<ModelCall>(async () => ({
      id: "m",
      type: "message",
      role: "assistant",
      model: NOTES_MODEL,
      content: [{ type: "text", text: "What we're working on\n- Hellcat swap parts list" }],
      stop_reason: "end_turn",
      usage: { input_tokens: 20_000, output_tokens: 150 },
    }) as never);
    const r = await chatNotes({ history: chat(3), title: "Parts", model });
    expect(r.notes).toBe("What we're working on\n- Hellcat swap parts list");
    expect(model.mock.calls[0][0].model).toBe(NOTES_MODEL);
    expect(r.usage.requests).toBe(1);
    expect(r.usage.costUsd).toBeGreaterThan(0);
    expect(r.usage.costUsd).toBeLessThan(0.01);
  });

  it("need no model call for an empty chat", async () => {
    const model = vi.fn<ModelCall>();
    expect((await chatNotes({ history: [], title: "Empty", model })).notes).toBeNull();
    expect(model).not.toHaveBeenCalled();
  });

  it("carry on in a chat that starts from the notes", () => {
    const h = carriedHistory("Parts", "- Hellcat swap");
    expect(h).toHaveLength(1);
    expect(h[0].role).toBe("user");
    expect(h[0].content as string).toMatch(new RegExp(`^${CARRIED_NOTE_START.replace(/[[\]]/g, "\\$&")} "Parts"`));
    expect(h[0].content as string).toContain("- Hellcat swap");
    expect(carriedText("Parts", "- Hellcat swap")).toContain("“Parts”");
    expect(carriedText("Parts", null)).toMatch(/couldn’t bring notes/);
  });

  it("name the fresh chat after the old one, once", () => {
    expect(continuedTitle("Hellcat parts")).toBe("Hellcat parts (continued)");
    expect(continuedTitle("Hellcat parts (continued)")).toBe("Hellcat parts (continued)");
    expect(continuedTitle("x".repeat(90)).length).toBeLessThanOrEqual(80);
  });
});
