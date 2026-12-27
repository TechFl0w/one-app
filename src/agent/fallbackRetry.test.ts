import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { anthropicModel, withoutFallback } from "./ownerAgent";

const err = (status: number, type: string) =>
  Anthropic.APIError.generate(status, { type: "error", error: { type, message: "nope" }, request_id: "req_t" }, undefined, new Headers());
const params = { model: "claude-opus-5-5", max_tokens: 10, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default", messages: [{ role: "user", content: "hi" }] } as unknown as Anthropic.Beta.MessageCreateParamsNonStreaming;
const ok = { id: "msg", content: [] } as unknown as Anthropic.Beta.BetaMessage;

describe("anthropicModel", () => {
  it("answers without the refusal fallback when the provider refuses it", async () => {
    const create = vi.fn().mockRejectedValueOnce(err(403, "permission_error")).mockResolvedValueOnce(ok);
    const call = anthropicModel({ beta: { messages: { create } } } as unknown as Anthropic);
    await expect(call(params)).resolves.toBe(ok);
    const second = create.mock.calls[1][0];
    expect(second).not.toHaveProperty("fallbacks");
    expect(second).not.toHaveProperty("betas");
    expect(second.model).toBe("claude-opus-5-5");
  });

  it("doesn't retry other failures, or requests without the fallback", async () => {
    const busy = vi.fn().mockRejectedValue(err(529, "overloaded_error"));
    await expect(anthropicModel({ beta: { messages: { create: busy } } } as unknown as Anthropic)(params)).rejects.toBeTruthy();
    expect(busy).toHaveBeenCalledTimes(1);
    const refused = vi.fn().mockRejectedValue(err(401, "authentication_error"));
    await expect(anthropicModel({ beta: { messages: { create: refused } } } as unknown as Anthropic)(withoutFallback(params))).rejects.toBeTruthy();
    expect(refused).toHaveBeenCalledTimes(1);
  });
});
