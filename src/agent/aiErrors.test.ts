import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { aiProblem, isAiProviderError, messageForOwner } from "./aiErrors";

const apiError = (status: number, type: string, message: string) =>
  Anthropic.APIError.generate(status, { type: "error", error: { type, message }, request_id: "req_test" }, undefined, new Headers({ "request-id": "req_test" }));

const CREDIT = "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.";

describe("aiProblem", () => {
  it("reads the platform's provider account running out of credit as ours, not the shop's", () => {
    const p = aiProblem(apiError(400, "invalid_request_error", CREDIT));
    expect(p).toMatchObject({ kind: "platform_credit", retry: true, alertAdmins: true, requestId: "req_test" });
    expect(p!.text).toMatch(/isn’t anything you did/);
    expect(p!.text).toMatch(/none of your AI credit was used/);
  });

  it("reads our provider account passing its spend limit as ours, so the admins hear about it", () => {
    const p = aiProblem(apiError(400, "invalid_request_error", "You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC."));
    expect(p).toMatchObject({ kind: "platform_credit", alertAdmins: true });
  });

  it("keeps what the provider answered for the admins, with any key masked", () => {
    const p = aiProblem(apiError(401, "authentication_error", "invalid x-api-key sk-ant-api03-abcdefghijkl"))!;
    expect(p).toMatchObject({ kind: "platform_setup", provider: { status: 401, type: "authentication_error" } });
    expect(p.provider!.message).toMatch(/^invalid x-api-key sk-…$/);
    expect(p.text).not.toMatch(/x-api-key|401/);
  });

  it("never shows the provider's wording", () => {
    const p = aiProblem(apiError(400, "invalid_request_error", CREDIT))!;
    for (const raw of ["400", "{", "Anthropic", "Plans & Billing", "invalid_request_error", "req_test"]) expect(p.text).not.toContain(raw);
  });

  it("reads a copied error that only kept the message string", () => {
    const copy = new Error(`400 {"type":"error","error":{"type":"invalid_request_error","message":"${CREDIT}"},"request_id":"req_copy"}`);
    expect(aiProblem(copy)).toMatchObject({ kind: "platform_credit", requestId: "req_copy" });
  });

  it("treats a refused key as a platform problem", () => {
    expect(aiProblem(apiError(401, "authentication_error", "invalid x-api-key"))).toMatchObject({ kind: "platform_setup", alertAdmins: true });
  });

  it("tells the owner to wait and resend when the provider is busy", () => {
    expect(aiProblem(apiError(429, "rate_limit_error", "Number of request tokens has exceeded your per-minute rate limit"))).toMatchObject({ kind: "busy", retry: true, alertAdmins: false });
    expect(aiProblem(apiError(529, "overloaded_error", "Overloaded"))).toMatchObject({ kind: "busy" });
  });

  it("handles timeouts and lost connections", () => {
    expect(aiProblem(new Anthropic.APIConnectionTimeoutError())).toMatchObject({ kind: "timeout", retry: true });
    expect(aiProblem(new Anthropic.APIConnectionError({ message: "Connection error." }))).toMatchObject({ kind: "timeout" });
  });

  it("tells the owner when a message is too big, without offering the same resend", () => {
    expect(aiProblem(apiError(400, "invalid_request_error", "prompt is too long: 250000 tokens > 200000 maximum"))).toMatchObject({ kind: "too_large", retry: false });
    expect(aiProblem(apiError(413, "request_too_large", "Request exceeds the maximum allowed number of bytes."))).toMatchObject({ kind: "too_large" });
  });

  it("covers any other provider failure", () => {
    expect(aiProblem(apiError(500, "api_error", "Internal server error"))).toMatchObject({ kind: "other", retry: true, alertAdmins: false });
  });

  it("leaves our own errors alone", () => {
    expect(isAiProviderError(new Error("Please sign in again."))).toBe(false);
    expect(aiProblem(new Error("Could not save chat: permission denied"))).toBeNull();
    expect(aiProblem("nope")).toBeNull();
  });
});

describe("messageForOwner", () => {
  it("keeps our own plain messages", () => {
    expect(messageForOwner(new Error("Only owners and admins can use the assistant."))).toEqual({ text: "Only owners and admins can use the assistant.", problem: null });
  });

  it("never passes on anything that looks like a raw error", () => {
    expect(messageForOwner(new Error('500 {"error":"boom"}')).text).toBe("Something went wrong. Try again in a moment.");
    expect(messageForOwner(new Error("x".repeat(400))).text).toBe("Something went wrong. Try again in a moment.");
    expect(messageForOwner("thrown string").text).toBe("Something went wrong. Try again in a moment.");
  });

  it("turns a provider failure into the plain message", () => {
    const r = messageForOwner(apiError(400, "invalid_request_error", CREDIT));
    expect(r.problem?.kind).toBe("platform_credit");
    expect(r.text).not.toMatch(/credit balance/);
  });
});
