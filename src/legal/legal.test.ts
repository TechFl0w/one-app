import { afterEach, describe, expect, it, vi } from "vitest";
import { company, companyGaps, SUBPROCESSORS } from "./company";
import { GET } from "@/app/.well-known/security.txt/route";

describe("company details", () => {
  it("defaults to Building Waves Tech Ltd trading as Tailor Waves, without an address", () => {
    const c = company({});
    expect(c.name).toBe("Building Waves Tech Ltd (trading as Tailor Waves)");
    expect(c.who).toBe("Tailor Waves is a trading name of Building Waves Tech Ltd");
    expect(c.address).toBeNull();
    expect(c.supportEmail).toBe("hello@buildingwaves.tech");
    expect(c.privacyEmail).toBe("hello@buildingwaves.tech");
    expect(c.securityEmail).toBe("hello@buildingwaves.tech");
    expect(c.jurisdiction).toMatch(/^\[/);
    expect(c.reviewed).toBe(false);
    expect(companyGaps({})).toEqual(["LEGAL_JURISDICTION", "LEGAL_ADDRESS", "LEGAL_COMPANY_NUMBER"]);
  });
  it("the env overrides; blanks don't", () => {
    const c = company({ LEGAL_ENTITY_NAME: " X Ltd ", LEGAL_TRADING_NAME: "", LEGAL_COMPANY_NUMBER: "123", LEGAL_ADDRESS: "1 St, London", SUPPORT_EMAIL: "s@x.co", SECURITY_EMAIL: "sec@x.co", LEGAL_REVIEWED: "on" });
    expect(c.name).toBe("X Ltd (trading as Tailor Waves)");
    expect(c.who).toBe("Tailor Waves is a trading name of X Ltd, company number 123, registered office 1 St, London");
    expect(c.privacyEmail).toBe("s@x.co");
    expect(c.securityEmail).toBe("sec@x.co");
    expect(c.reviewed).toBe(true);
  });
  it("lists every sub-processor once", () => {
    expect(new Set(SUBPROCESSORS.map((s) => s.name)).size).toBe(SUBPROCESSORS.length);
  });
});

describe("security.txt", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("serves RFC 9116 fields, falling back to the support address", async () => {
    vi.stubEnv("SECURITY_EMAIL", "");
    vi.stubEnv("SUPPORT_EMAIL", "");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.x.co/");
    const body = await GET().text();
    expect(body).toMatch(/^Contact: mailto:hello@buildingwaves\.tech$/m);
    expect(body).toMatch(/^Expires: \d{4}-\d\d-\d\dT[\d:]+Z$/m);
    expect(body).toContain("Canonical: https://app.x.co/.well-known/security.txt");
    expect(body).toContain("Policy: https://app.x.co/legal/security");
  });
});
