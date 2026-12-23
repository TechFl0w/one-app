import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
import { humanCheck } from "./humanCheck";

const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("human check (Turnstile)", () => {
  it("is off without a secret key", async () => {
    expect(await humanCheck(undefined, "contact", { secret: "" })).toBe("ok");
  });

  it("needs a token once it's on", async () => {
    const f = reply({ success: true });
    expect(await humanCheck("", "contact", { secret: "s", fetchImpl: f })).toBe("failed");
    expect(f).not.toHaveBeenCalled();
  });

  it("passes a good token for the same form and sends the visitor's address", async () => {
    const f = reply({ success: true, action: "contact" });
    expect(await humanCheck("tok", "contact", { secret: "s", ip: "1.2.3.4", fetchImpl: f })).toBe("ok");
    const body = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0][1].body as URLSearchParams;
    expect(body.get("response")).toBe("tok");
    expect(body.get("remoteip")).toBe("1.2.3.4");
  });

  it("refuses a bad token, or one made for another form", async () => {
    expect(await humanCheck("tok", "contact", { secret: "s", ip: null, fetchImpl: reply({ success: false, "error-codes": ["invalid-input-response"] }) })).toBe("failed");
    expect(await humanCheck("tok", "contact", { secret: "s", ip: null, fetchImpl: reply({ success: false, "error-codes": ["timeout-or-duplicate"] }) })).toBe("failed");
    expect(await humanCheck("tok", "booking", { secret: "s", ip: null, fetchImpl: reply({ success: true, action: "contact" }) })).toBe("failed");
  });

  it("lets people through when Cloudflare is down or our secret is wrong", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await humanCheck("tok", "contact", { secret: "s", ip: null, fetchImpl: reply({}, 503) })).toBe("ok");
    expect(await humanCheck("tok", "contact", { secret: "s", ip: null, fetchImpl: vi.fn(async () => { throw new Error("network"); }) as unknown as typeof fetch })).toBe("ok");
    expect(await humanCheck("tok", "contact", { secret: "s", ip: null, fetchImpl: reply({ success: false, "error-codes": ["invalid-input-secret"] }) })).toBe("ok");
  });
});
