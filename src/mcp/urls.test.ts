import { describe, expect, it } from "vitest";
import { wrongAudience } from "./urls";

describe("wrongAudience", () => {
  const origin = "https://staging.example.com";
  it("lets tokens without an MCP audience through", () => {
    expect(wrongAudience(undefined, origin)).toBe(false);
    expect(wrongAudience(["client_123"], origin)).toBe(false);
  });
  it("accepts this server's MCP address", () => {
    expect(wrongAudience([`${origin}/api/mcp`], origin)).toBe(false);
    expect(wrongAudience([`${origin}/api/mcp/0e2f0f9c-1111-4222-8333-444455556666`], origin)).toBe(false);
  });
  it("rejects a token made for another copy", () => {
    expect(wrongAudience(["https://app.example.com/api/mcp"], origin)).toBe(true);
  });
});
