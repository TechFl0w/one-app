import { afterEach, describe, expect, it, vi } from "vitest";
import { company, SUBPROCESSORS } from "./company";
import { GET } from "@/app/.well-known/security.txt/route";

describe("company details", () => {
  it("shows visible placeholders until set", () => {
    const c = company({});
    expect(c.name).toBe("[Company legal name]");
    expect(c.securityEmail).toBe("[security email]");
    expect(c.statusUrl).toBeNull();
    expect(c.reviewed).toBe(false);
  });
  it("uses the env and falls back from privacy to support email", () => {
    const c = company({ LEGAL_ENTITY_NAME: " X Ltd ", SUPPORT_EMAIL: "s@x.co", LEGAL_REVIEWED: "on" });
    expect(c.name).toBe("X Ltd");
    expect(c.privacyEmail).toBe("s@x.co");
    expect(c.reviewed).toBe(true);
  });
  it("lists every sub-processor once", () => {
    expect(new Set(SUBPROCESSORS.map((s) => s.name)).size).toBe(SUBPROCESSORS.length);
  });
});

describe("security.txt", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("404s without a security contact", async () => {
    vi.stubEnv("SECURITY_EMAIL", "");
    expect(GET().status).toBe(404);
  });
  it("serves RFC 9116 fields", async () => {
    vi.stubEnv("SECURITY_EMAIL", "sec@x.co");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.x.co/");
    const body = await GET().text();
    expect(body).toMatch(/^Contact: mailto:sec@x\.co$/m);
    expect(body).toMatch(/^Expires: \d{4}-\d\d-\d\dT[\d:]+Z$/m);
    expect(body).toContain("Canonical: https://app.x.co/.well-known/security.txt");
    expect(body).toContain("Policy: https://app.x.co/legal/security");
  });
});
