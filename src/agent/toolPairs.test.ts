import { describe, expect, it } from "vitest";
import { NOT_RUN, pairToolCalls } from "./toolPairs";
import type { Message } from "./ownerAgent";

const use = (id: string) => ({ type: "tool_use" as const, id, name: "write_component", input: {} });
const result = (id: string, content = "ok") => ({ type: "tool_result" as const, tool_use_id: id, content });
const text = (t: string) => ({ type: "text" as const, text: t });

describe("pairing tool calls with results", () => {
  it("leaves a sound history exactly as it is", () => {
    const h: Message[] = [
      { role: "user", content: "Build my site" },
      { role: "assistant", content: [text("On it"), use("a"), use("b")] },
      { role: "user", content: [result("a"), result("b"), text("setup")] },
      { role: "assistant", content: [text("Done")] },
    ];
    const out = pairToolCalls(h);
    expect(out).toEqual(h);
    out.forEach((m, i) => expect(m).toBe(h[i]));
  });

  it("answers calls a saved chat ended on, so the next message can follow", () => {
    // The shape of the broken chat: a reply cut off while making five calls.
    const h: Message[] = [
      { role: "user", content: [text("Here is the design")] },
      { role: "assistant", content: [text("Building"), use("a"), use("b"), use("c"), use("d"), use("e")] },
    ];
    const out = pairToolCalls(h);
    expect(out).toHaveLength(3);
    expect(out[2]).toEqual({ role: "user", content: ["a", "b", "c", "d", "e"].map((id) => ({ type: "tool_result", tool_use_id: id, content: NOT_RUN, is_error: true })) });
  });

  it("puts missing results first in the next message and keeps what the owner wrote", () => {
    const h: Message[] = [
      { role: "assistant", content: [use("a"), use("b")] },
      { role: "user", content: [text("new design"), result("b")] },
    ];
    const out = pairToolCalls(h);
    expect(out[1].content).toEqual([{ type: "tool_result", tool_use_id: "a", content: NOT_RUN, is_error: true }, result("b"), text("new design")]);
  });

  it("drops results whose call isn't in the message before", () => {
    const h: Message[] = [
      { role: "assistant", content: [text("Hi")] },
      { role: "user", content: [result("ghost"), text("hello")] },
    ];
    expect(pairToolCalls(h)[1].content).toEqual([text("hello")]);
  });

  it("answers calls followed straight by another reply", () => {
    const h: Message[] = [
      { role: "assistant", content: [use("a")] },
      { role: "assistant", content: [text("Done")] },
    ];
    const out = pairToolCalls(h);
    expect(out.map((m) => m.role)).toEqual(["assistant", "user", "assistant"]);
  });
});

describe("web searches in a saved chat", () => {
  const search = (id: string) => ({ type: "server_tool_use" as const, id, name: "web_search" as const, input: { query: "e-body fender" } });
  const found = (id: string) => ({ type: "web_search_tool_result" as const, tool_use_id: id, content: [] });

  it("keeps a search that has its result", () => {
    const h: Message[] = [
      { role: "user", content: "Find fenders" },
      { role: "assistant", content: [text("Looking"), search("s1"), found("s1"), text("AMD has them")] },
      { role: "user", content: "Thanks" },
    ];
    expect(pairToolCalls(h)).toEqual(h);
  });

  it("drops a search the turn stopped before it finished", () => {
    const h: Message[] = [
      { role: "user", content: "Find fenders" },
      { role: "assistant", content: [text("Looking"), search("s1")] },
      { role: "user", content: "Anything?" },
    ];
    expect(pairToolCalls(h)[1]).toEqual({ role: "assistant", content: [text("Looking")] });
  });
});

describe("a search that runs after our tools", () => {
  const search = (id: string) => ({ type: "server_tool_use" as const, id, name: "web_fetch" as const, input: { url: "https://example.com" } });
  const fetched = (id: string) => ({ type: "web_fetch_tool_result" as const, tool_use_id: id, content: { type: "web_fetch_tool_result_error" as const, error_code: "unavailable" as const } });

  it("keeps the call when its result comes in the next reply", () => {
    const h: Message[] = [
      { role: "user", content: "Find it and add it" },
      { role: "assistant", content: [search("s1"), use("a")] },
      { role: "user", content: [result("a")] },
      { role: "assistant", content: [fetched("s1"), text("Done")] },
    ];
    expect(pairToolCalls(h)).toEqual(h);
  });
});
