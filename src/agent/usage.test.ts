import { describe, expect, it, vi } from "vitest";
import { addRequest, pricesFor, requestCost, tokenCost, type TurnUsage } from "./usage";

const M = 1_000_000;

describe("AI usage cost", () => {
  it("prices the models a business can pick", () => {
    expect(tokenCost("claude-opus-5-5", { inputTokens: M, outputTokens: M, cacheReadTokens: M, cacheWriteTokens: M })).toBeCloseTo(4 + 20 + 0.2 + 5, 8);
    expect(tokenCost("claude-sonnet-5-5", { inputTokens: M, outputTokens: M, cacheReadTokens: M, cacheWriteTokens: M })).toBeCloseTo(2 + 10 + 0.1 + 2.5, 8);
  });

  it("prices fallback models at their own prices, and a dated id like its base", () => {
    expect(pricesFor("claude-opus-5")).toEqual([5, 25, 0.5, 6.25]);
    expect(pricesFor("claude-opus-4-8-20260401")).toEqual([5, 25, 0.5, 6.25]);
    expect(pricesFor("claude-sonnet-5")).toEqual([2, 10, 0.2, 2.5]);
  });

  it("counts an unknown model at Opus prices rather than cheaper", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(pricesFor("claude-new-9")).toEqual([5, 25, 0.5, 6.25]);
    warn.mockRestore();
  });

  it("uses Haiku's long-prompt prices once one request's prompt passes 100K tokens", () => {
    const short = { inputTokens: 10_000, outputTokens: 1000, cacheReadTokens: 90_000, cacheWriteTokens: 0 };
    expect(tokenCost("claude-haiku-5-5", short)).toBeCloseTo((10_000 * 0.1 + 1000 * 0.5 + 90_000 * 0.01) / M, 10);
    const long = { ...short, cacheWriteTokens: 1 };
    expect(tokenCost("claude-haiku-5-5", long)).toBeCloseTo((10_000 * 0.5 + 1000 * 2.5 + 90_000 * 0.05 + 1 * 0.625) / M, 10);
  });

  it("without iterations, prices the top-level usage at the asked model", () => {
    const c = requestCost("claude-opus-5-5", { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 5000, cache_creation_input_tokens: 300 });
    expect(c).toMatchObject({ inputTokens: 1000, outputTokens: 200, cacheReadTokens: 5000, cacheWriteTokens: 300, fallback: false });
    expect(c.costUsd).toBeCloseTo((1000 * 4 + 200 * 20 + 5000 * 0.2 + 300 * 5) / M, 10);
  });

  it("with a fallback, adds every attempt at its own model's prices", () => {
    // Opus 5.5 declined after some output; Opus 4.8 served the reply. Top-level usage is only the served attempt.
    const usage = {
      input_tokens: 2000,
      output_tokens: 400,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
      iterations: [
        { type: "message", model: "claude-opus-5-5", input_tokens: 2000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        { type: "fallback_message", model: "claude-opus-4-8", input_tokens: 2000, output_tokens: 400, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      ],
    };
    const c = requestCost("claude-opus-5-5", usage);
    expect(c).toMatchObject({ inputTokens: 4000, outputTokens: 500, fallback: true });
    expect(c.costUsd).toBeCloseTo((2000 * 4 + 100 * 20 + 2000 * 5 + 400 * 25) / M, 10);
  });

  it("an iteration with no model is the asked model", () => {
    const c = requestCost("claude-sonnet-5-5", { iterations: [{ type: "message", model: null, input_tokens: M, output_tokens: 0 }] });
    expect(c.costUsd).toBeCloseTo(2, 8);
  });

  it("adds requests to a turn and counts fallbacks", () => {
    const turn: TurnUsage = { model: "claude-opus-5-5", requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 };
    const first = addRequest(turn, { input_tokens: 1000, output_tokens: 100 });
    addRequest(turn, { iterations: [{ type: "fallback_message", model: "claude-opus-5", input_tokens: 1000, output_tokens: 100 }] });
    expect(addRequest(turn, null)).toBe(0);
    expect(first).toBeCloseTo((1000 * 4 + 100 * 20) / M, 10);
    expect(turn).toMatchObject({ requests: 2, inputTokens: 2000, outputTokens: 200, fallbackRequests: 1 });
    expect(turn.costUsd).toBeCloseTo((1000 * 4 + 100 * 20 + 1000 * 5 + 100 * 25) / M, 10);
  });
});

describe("web search cost", () => {
  it("adds $10 per 1,000 searches to the tokens", () => {
    const c = requestCost("claude-sonnet-5-5", { input_tokens: 1_000_000, output_tokens: 0, server_tool_use: { web_search_requests: 3 } });
    expect(c.costUsd).toBeCloseTo(2 + 0.03, 6);
  });
  it("counts searches per attempt when the API lists attempts", () => {
    const c = requestCost("claude-opus-5-5", {
      server_tool_use: { web_search_requests: 1 },
      iterations: [
        { type: "message", input_tokens: 0, output_tokens: 0, server_tool_use: { web_search_requests: 2 } },
        { type: "fallback_message", model: "claude-opus-5", input_tokens: 0, output_tokens: 0, server_tool_use: { web_search_requests: 1 } },
      ],
    });
    expect(c.costUsd).toBeCloseTo(0.03, 6);
  });
});
