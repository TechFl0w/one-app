import { describe, expect, it } from "vitest";
import { frontDoorHosts, frontDoorOrigin, frontDoorRoute } from "./frontDoor";

const app = "https://app.tailorwaves.com";

describe("front door", () => {
  it("is the bare domain and www when the app is on a subdomain", () => {
    expect(frontDoorHosts(app)).toEqual(["tailorwaves.com", "www.tailorwaves.com"]);
    expect(frontDoorHosts("https://app.example.co.uk/")).toEqual(["example.co.uk", "www.example.co.uk"]);
  });

  it("doesn't exist when the app is on the bare domain, local or unset", () => {
    for (const u of ["https://tailorwaves.com", "https://www.tailorwaves.com", "http://localhost:3000", "http://127.0.0.1:3000", undefined, "not a url"]) expect(frontDoorHosts(u)).toEqual([]);
  });

  it("shows the landing page at the home page", () => {
    expect(frontDoorRoute("tailorwaves.com", "/", "", app)).toEqual({ rewrite: "/welcome" });
  });

  it("moves www to the bare domain for good, path and query kept", () => {
    expect(frontDoorRoute("www.tailorwaves.com", "/", "?ref=card", app)).toEqual({ redirect: "https://tailorwaves.com/?ref=card", permanent: true });
    expect(frontDoorRoute("www.tailorwaves.com", "/login", "", app)).toEqual({ redirect: "https://tailorwaves.com/login", permanent: true });
    expect(frontDoorRoute("www.tailorwaves.com", "", "", app)).toEqual({ redirect: "https://tailorwaves.com/", permanent: true });
  });

  it("serves its own robots.txt and sitemap.xml", () => {
    expect(frontDoorRoute("tailorwaves.com", "/robots.txt", "", app)).toEqual({ rewrite: "/welcome/robots.txt" });
    expect(frontDoorRoute("tailorwaves.com", "/sitemap.xml", "", app)).toEqual({ rewrite: "/welcome/sitemap.xml" });
  });

  it("is known to search engines by the bare domain", () => {
    expect(frontDoorOrigin(app)).toBe("https://tailorwaves.com");
    expect(frontDoorOrigin("https://tailorwaves.com")).toBeUndefined();
    expect(frontDoorOrigin(undefined)).toBeUndefined();
  });

  it("loads assets and legal pages in place", () => {
    for (const p of ["/_next/static/x.js", "/legal", "/legal/terms", "/welcome", "/.well-known/security.txt"]) expect(frontDoorRoute("tailorwaves.com", p, "", app)).toEqual({ pass: true });
  });

  it("sends everything else to the app's address, query and all", () => {
    expect(frontDoorRoute("tailorwaves.com", "/start", "?a=1", app)).toEqual({ redirect: "https://app.tailorwaves.com/start?a=1" });
    expect(frontDoorRoute("tailorwaves.com", "/login", "", app)).toEqual({ redirect: "https://app.tailorwaves.com/login" });
  });

  it("leaves the app's own address and other hosts alone", () => {
    for (const h of ["app.tailorwaves.com", "mila.tailorwaves.site", "tailorwaves.com.evil.com", "localhost"]) expect(frontDoorRoute(h, "/", "", app)).toBeNull();
  });
});
