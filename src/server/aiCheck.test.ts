import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { checkAi, alertFor } = await import("./aiCheck");
const { platformAlertMail } = await import("./platformAlerts");

const err = (status: number, type: string, message = "nope") =>
  Anthropic.APIError.generate(status, { type: "error", error: { type, message }, request_id: "req_c" }, undefined, new Headers());
const ok = { id: "msg", content: [] } as unknown as Anthropic.Beta.BetaMessage;

describe("checkAi", () => {
  it("passes with one tiny request made like the assistant's", async () => {
    const model = vi.fn().mockResolvedValue(ok);
    const r = await checkAi({ model, retryDelayMs: 0 });
    expect(r).toMatchObject({ ok: true, problem: null });
    const req = model.mock.calls[0][0];
    expect(req.max_tokens).toBe(5);
    expect(req.fallbacks).toBe("default");
  });

  it("alerts the admins, with Anthropic's own answer, when the key is refused", async () => {
    const model = vi.fn().mockRejectedValue(err(401, "authentication_error", "invalid x-api-key"));
    const r = await checkAi({ model, retryDelayMs: 0 });
    expect(r.ok).toBe(false);
    expect(model).toHaveBeenCalledTimes(1);
    const mail = platformAlertMail(r.problem!, { admins: ["a@example.com"], sendDomain: "mail.example.com", where: "hourly AI check" })!;
    expect(mail.text).toMatch(/401 authentication_error: invalid x-api-key/);
    expect(mail.text).toMatch(/hourly AI check/);
  });

  it("alerts when the account is out of credit, or a model is gone", async () => {
    expect((await checkAi({ model: vi.fn().mockRejectedValue(err(400, "invalid_request_error", "Your credit balance is too low")), retryDelayMs: 0 })).problem?.kind).toBe("platform_credit");
    expect((await checkAi({ model: vi.fn().mockRejectedValue(err(404, "not_found_error", "model: x")), retryDelayMs: 0 })).problem).toMatchObject({ kind: "platform_setup", alertAdmins: true });
  });

  it("tries again once when busy, and stays quiet if it's still only busy", async () => {
    const flaky = vi.fn().mockRejectedValueOnce(err(529, "overloaded_error")).mockResolvedValueOnce(ok);
    expect((await checkAi({ model: flaky, retryDelayMs: 0 })).ok).toBe(true);
    const busy = vi.fn().mockRejectedValue(err(529, "overloaded_error"));
    const r = await checkAi({ model: busy, retryDelayMs: 0 });
    expect(busy).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ ok: false, problem: null });
  });

  it("treats a failure that isn't the provider's (no key set) as ours to fix", () => {
    expect(alertFor(new Error("no key configured"))).toMatchObject({ kind: "platform_setup", alertAdmins: true, provider: { message: "no key configured" } });
  });
});
