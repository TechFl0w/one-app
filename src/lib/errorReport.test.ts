import { afterEach, describe, expect, it, vi } from "vitest";
import { buildEnvelope, parseDsn, reportError, scrubPath } from "./errorReport";
import { logLine } from "./log";

describe("error reporting", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("parses a DSN into the envelope endpoint", () => {
    expect(parseDsn("https://abc123@o1.ingest.sentry.io/456")).toEqual({ endpoint: "https://o1.ingest.sentry.io/api/456/envelope/", key: "abc123" });
    expect(parseDsn("https://k@host.example/sub/9")).toEqual({ endpoint: "https://host.example/sub/api/9/envelope/", key: "k" });
    expect(parseDsn("not a dsn")).toBeNull();
    expect(parseDsn("https://host.example/9")).toBeNull();
  });

  it("drops query strings and bearer-token path segments", () => {
    expect(scrubPath("/b/biz_1/r/tbl_1?q=secret#x")).toBe("/b/biz_1/r/tbl_1");
    expect(scrubPath("/book/salon/b/tok_abc")).toBe("/book/salon/b/[token]");
    expect(scrubPath("/d/tok_abc")).toBe("/d/[token]");
    expect(scrubPath("/api/cal/tok_abc.ics")).toBe("/api/cal/[token]");
  });

  it("sends only the error and scrubbed route — no headers or bodies", () => {
    const env = buildEnvelope(new Error("boom"), { path: "/d/secret-token?x=1", method: "GET", routePath: "/d/[token]", routeType: "render" });
    expect(env).not.toContain("secret-token");
    const event = JSON.parse(env.split("\n")[2]);
    expect(event.exception.values[0]).toMatchObject({ type: "Error", value: "boom" });
    expect(event.request).toEqual({ method: "GET", url: "/d/[token]" });
    expect(Object.keys(event)).not.toContain("user");
  });

  it("does nothing without SENTRY_DSN and never throws", async () => {
    const fetch = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", fetch);
    vi.stubEnv("SENTRY_DSN", "");
    await reportError(new Error("x"));
    expect(fetch).not.toHaveBeenCalled();
    vi.stubEnv("SENTRY_DSN", "https://k@host.example/9");
    await expect(reportError(new Error("x"))).resolves.toBeUndefined();
    expect(fetch).toHaveBeenCalledWith("https://host.example/api/9/envelope/", expect.objectContaining({ method: "POST" }));
  });
});

describe("structured logs", () => {
  it("writes one JSON line with business_id and the error", () => {
    const line = JSON.parse(logLine("error", "cron.failed", { businessId: "biz_1", count: 2 }, new Error("nope")));
    expect(line).toMatchObject({ level: "error", event: "cron.failed", business_id: "biz_1", count: 2, error: "nope", errorName: "Error" });
  });
});
