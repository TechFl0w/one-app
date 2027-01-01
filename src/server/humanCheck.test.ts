import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
import { humanCheck, humanCheckOnFor } from "./humanCheck";
import { turnstileCoversHost, turnstileHostnames } from "@/lib/humanCheckHosts";

const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const ENV = { TURNSTILE_SITE_KEY: "0x4AAAAAAAreal", TURNSTILE_SECRET_KEY: "0x4AAAAAAAsecret", NEXT_PUBLIC_APP_URL: "https://app.tailorwaves.com", SITE_DOMAIN: "tailorwaves.site" };
const on = { env: ENV, host: "mila.tailorwaves.site", ip: null };

describe("where the human check runs", () => {
  it("covers the app, every site on the site domain and extra hostnames, with the real keys", () => {
    const env = { siteKey: ENV.TURNSTILE_SITE_KEY, appUrl: ENV.NEXT_PUBLIC_APP_URL, siteDomain: ENV.SITE_DOMAIN, extra: "denmanchiro.com, *.rumioptical.ca" };
    expect(turnstileHostnames(env)).toEqual(["app.tailorwaves.com", "tailorwaves.site", "denmanchiro.com", "rumioptical.ca"]);
    expect(turnstileCoversHost("app.tailorwaves.com", env)).toBe(true);
    expect(turnstileCoversHost("mila.tailorwaves.site:443", env)).toBe(true);
    expect(turnstileCoversHost("www.denmanchiro.com", env)).toBe(true);
    expect(turnstileCoversHost("go.rumioptical.ca", env)).toBe(true);
    expect(turnstileCoversHost("someones-own-domain.com", env)).toBe(false);
    expect(turnstileCoversHost("eviltailorwaves.site", env)).toBe(false);
  });

  it("runs anywhere with Cloudflare's test keys, and nowhere without both keys", () => {
    expect(humanCheckOnFor("one-app-stg.vercel.app", { TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA" })).toBe(true);
    expect(humanCheckOnFor("app.tailorwaves.com", { ...ENV, TURNSTILE_SECRET_KEY: "" })).toBe(false);
    expect(humanCheckOnFor("app.tailorwaves.com", { ...ENV, TURNSTILE_SITE_KEY: "" })).toBe(false);
  });
});

describe("human check (Turnstile)", () => {
  it("is off without keys, and on an address the widget doesn't list", async () => {
    const f = reply({ success: true });
    expect(await humanCheck(undefined, "contact", { env: {}, host: "app.tailorwaves.com", fetchImpl: f })).toBe("ok");
    expect(await humanCheck(undefined, "contact", { env: ENV, host: "someones-own-domain.com", fetchImpl: f })).toBe("ok");
    expect(f).not.toHaveBeenCalled();
  });

  it("needs a token once it's on", async () => {
    const f = reply({ success: true });
    expect(await humanCheck("", "contact", { ...on, fetchImpl: f })).toBe("failed");
    expect(await humanCheck(undefined, "booking", { ...on, fetchImpl: f })).toBe("failed");
    expect(f).not.toHaveBeenCalled();
  });

  it("passes a good token for the same form and sends the visitor's address", async () => {
    const f = reply({ success: true, action: "contact" });
    expect(await humanCheck("tok", "contact", { ...on, ip: "1.2.3.4", fetchImpl: f })).toBe("ok");
    const body = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0][1].body as URLSearchParams;
    expect(body.get("response")).toBe("tok");
    expect(body.get("secret")).toBe(ENV.TURNSTILE_SECRET_KEY);
    expect(body.get("remoteip")).toBe("1.2.3.4");
  });

  it("refuses a bad or reused token, or one made for another form", async () => {
    expect(await humanCheck("tok", "contact", { ...on, fetchImpl: reply({ success: false, "error-codes": ["invalid-input-response"] }) })).toBe("failed");
    expect(await humanCheck("tok", "contact", { ...on, fetchImpl: reply({ success: false, "error-codes": ["timeout-or-duplicate"] }) })).toBe("failed");
    expect(await humanCheck("tok", "booking", { ...on, fetchImpl: reply({ success: true, action: "contact" }) })).toBe("failed");
    expect(await humanCheck("tok", "staff_signup", { ...on, fetchImpl: reply({ success: true, action: "staff_signup" }) })).toBe("ok");
  });

  it("lets people through when Cloudflare is down or our secret is wrong", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await humanCheck("tok", "contact", { ...on, fetchImpl: reply({}, 503) })).toBe("ok");
    expect(await humanCheck("tok", "contact", { ...on, fetchImpl: vi.fn(async () => { throw new Error("network"); }) as unknown as typeof fetch })).toBe("ok");
    expect(await humanCheck("tok", "contact", { ...on, fetchImpl: reply({ success: false, "error-codes": ["invalid-input-secret"] }) })).toBe("ok");
  });
});
