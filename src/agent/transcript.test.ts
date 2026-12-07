import { describe, expect, it } from "vitest";
import { chatTitle, type ChatItem } from "./transcript";

const owner = (text: string): ChatItem => ({ id: text, role: "owner", text, at: "2026-12-07T10:00:00Z" });

describe("chat titles", () => {
  it("names a chat after the owner's first message", () => {
    expect(chatTitle([owner("Content ideas for December"), owner("more")])).toBe("Content ideas for December");
    expect(chatTitle([{ ...owner("Hi"), role: "assistant" }, owner("Landing page for the spring offer")])).toBe("Landing page for the spring offer");
  });

  it("keeps it short: first line, whole words, no attachment note", () => {
    expect(chatTitle([owner("Website comments:\n1. Hero · heading — shorter")])).toBe("Website comments:");
    expect(chatTitle([owner("Make it look like this\n[2 images attached]")])).toBe("Make it look like this");
    const long = chatTitle([owner("Write five Instagram captions for the winter special with a friendly tone and a booking link")]);
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long).toMatch(/^Write five Instagram captions for the winter special with…$/);
  });

  it("is “New chat” before there's a message", () => {
    expect(chatTitle([])).toBe("New chat");
  });
});
