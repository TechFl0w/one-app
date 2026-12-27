import { describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { replyText, saidCantBrowse, webTools } from "./ownerAgent";

type Block = Anthropic.Beta.BetaContentBlock;
const t = (text: string) => ({ type: "text", text, citations: null }) as Block;

describe("reply text", () => {
  it("shows the answer after the last search, joined without breaking sentences", () => {
    const content = [t("Let me check Summit's page."), { type: "server_tool_use", id: "s1", name: "web_search", input: {} } as Block, { type: "web_search_tool_result", tool_use_id: "s1", content: [] } as unknown as Block, t("AMD sells it for "), t("US$529.99"), t(" at [AMD: Fender](https://example.com/f).")];
    expect(replyText(content)).toBe("AMD sells it for US$529.99 at [AMD: Fender](https://example.com/f).");
  });

  it("keeps every line of a reply without searches", () => {
    expect(replyText([t("Added it.\n\nAnything else?")])).toBe("Added it.\n\nAnything else?");
  });
});

describe("web tools", () => {
  it("searches near the business and caps each request", () => {
    const [search, fetch] = webTools("America/Winnipeg") as unknown as Array<Record<string, unknown>>;
    expect(search).toMatchObject({ name: "web_search", allowed_callers: ["direct"], max_uses: 8, user_location: { type: "approximate", timezone: "America/Winnipeg" } });
    expect(fetch).toMatchObject({ name: "web_fetch", max_uses: 8 });
  });
});

describe("a refused chat, reduced to its words", () => {
  it("keeps what the owner and the assistant said, without tools, searches or old setup notes", async () => {
    const { plainHistory } = await import("./ownerAgent");
    const h = [
      { role: "user", content: [{ type: "text", text: "Find fenders" }, { type: "text", text: "Current setup:\nlots" }] },
      { role: "assistant", content: [{ type: "thinking", thinking: "", signature: "x" }, { type: "server_tool_use", id: "s1", name: "web_search", input: {} }, { type: "text", text: "AMD has " }, { type: "text", text: "[them](https://example.com)." }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: "ok" }] },
      { role: "assistant", content: [{ type: "text", text: "Anything else?" }] },
    ] as unknown as Parameters<typeof plainHistory>[0];
    expect(plainHistory(h)).toEqual([
      { role: "user", content: "Find fenders" },
      { role: "assistant", content: "AMD has [them](https://example.com).\n\nAnything else?" },
    ]);
  });
});

describe("saidCantBrowse", () => {
  it("spots an old reply that said it can't browse", () => {
    expect(saidCantBrowse([{ role: "user", content: "Find a radiator" }, { role: "assistant", content: [{ type: "text", text: "I can't browse live listings, so I can't check prices." }] }])).toBe(true);
    expect(saidCantBrowse([{ role: "assistant", content: "I can't search the web, so I can't pull up listings." }])).toBe(true);
  });
  it("leaves a normal chat alone", () => {
    expect(saidCantBrowse([{ role: "user", content: "I can't browse on my phone" }, { role: "assistant", content: "Added it." }])).toBe(false);
    expect(saidCantBrowse(undefined)).toBe(false);
  });
});
