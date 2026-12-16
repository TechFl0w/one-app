import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { isPrivateIp, publicUrl } = await import("./seoFetch");

describe("isPrivateIp", () => {
  it("refuses addresses inside a network", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "not-an-ip"]) expect(isPrivateIp(ip)).toBe(true);
  });
  it("lets public ones through", () => {
    for (const ip of ["8.8.8.8", "76.76.21.21", "2606:4700::1111"]) expect(isPrivateIp(ip)).toBe(false);
  });
});

describe("publicUrl", () => {
  it("adds https and drops the fragment", () => {
    expect(publicUrl("www.example.com/#top").toString()).toBe("https://www.example.com/");
  });
  it("refuses what isn't a public web address", () => {
    for (const u of ["ftp://example.com", "http://localhost/", "http://127.0.0.1/", "http://[::1]/", "https://user:pw@example.com", "https://example.com:8080", "http://intranet", "http://printer.local"]) expect(() => publicUrl(u)).toThrow();
  });
});
