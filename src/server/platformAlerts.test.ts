import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { platformAlertMail } = await import("./platformAlerts");
const { problemText } = await import("@/agent/aiErrors");

const problem = (kind: "platform_credit" | "platform_setup" | "busy") => ({ kind, text: problemText(kind), retry: true, alertAdmins: kind !== "busy", requestId: "req_1" });
const opts = { admins: ["admin@example.com"], sendDomain: "mail.example.com", appUrl: "https://app.example.com", now: new Date("2026-12-14T22:05:00Z") };

describe("platformAlertMail", () => {
  it("tells the admins our provider account is out of credit and how to fix it", () => {
    const m = platformAlertMail(problem("platform_credit"), { ...opts, where: "owner chat" })!;
    expect(m.to).toEqual(["admin@example.com"]);
    expect(m.from).toBe('"Tailor Waves" <hello@mail.example.com>');
    expect(m.subject).toMatch(/out of credit/);
    expect(m.text).toMatch(/Top up the credit/);
    expect(m.text).toMatch(/req_1/);
    expect(m.text).toMatch(/owner chat/);
  });

  it("says when the provider refused web search, and where to turn it on", () => {
    const m = platformAlertMail({ ...problem("platform_setup"), provider: { status: 400, message: "web_search is not enabled" } }, { ...opts, where: "owner chat web search" })!;
    expect(m.subject).toMatch(/refused web search/);
    expect(m.text).toMatch(/turn on web search/);
    expect(m.text).toMatch(/web_search is not enabled/);
  });

  it("sends at most one per problem per hour", () => {
    const a = platformAlertMail(problem("platform_credit"), opts)!;
    const b = platformAlertMail(problem("platform_credit"), { ...opts, now: new Date("2026-12-14T22:59:00Z") })!;
    const c = platformAlertMail(problem("platform_credit"), { ...opts, now: new Date("2026-12-14T23:01:00Z") })!;
    const d = platformAlertMail(problem("platform_setup"), opts)!;
    expect(a.key).toBe(b.key);
    expect(c.key).not.toBe(a.key);
    expect(d.key).not.toBe(a.key);
  });

  it("says what the provider answered, so the cause isn't a guess", () => {
    const p = { ...problem("platform_setup"), provider: { status: 401, type: "authentication_error", message: "invalid x-api-key" } };
    expect(platformAlertMail(p, opts)!.text).toMatch(/Provider's answer: 401 authentication_error: invalid x-api-key/);
    expect(platformAlertMail(problem("platform_setup"), opts)!.text).not.toMatch(/Provider's answer/);
  });

  it("stays quiet for problems that aren't ours, or with no admins", () => {
    expect(platformAlertMail(problem("busy"), opts)).toBeNull();
    expect(platformAlertMail(problem("platform_credit"), { ...opts, admins: [] })).toBeNull();
  });
});
