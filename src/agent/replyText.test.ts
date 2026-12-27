import { describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { replyText, webTools } from "./ownerAgent";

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
    expect(search).toMatchObject({ name: "web_search", max_uses: 8, user_location: { type: "approximate", timezone: "America/Winnipeg" } });
    expect(fetch).toMatchObject({ name: "web_fetch", max_uses: 8 });
  });
});
