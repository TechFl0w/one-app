import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { eventRows, subscriptionProblem, verifySignature, verifySubscription } from "./metaWebhook";

describe("verifySubscription", () => {
  const q = (s: string) => new URLSearchParams(s);
  it("echoes the challenge when the token matches", () => {
    expect(verifySubscription(q("hub.mode=subscribe&hub.verify_token=abc&hub.challenge=123"), "abc")).toBe("123");
  });
  it("ignores a stray space or newline around the token set in the environment", () => {
    expect(verifySubscription(q("hub.mode=subscribe&hub.verify_token=abc&hub.challenge=123"), " abc\n")).toBe("123");
  });
  it("refuses a wrong token, a wrong mode or no token set", () => {
    expect(verifySubscription(q("hub.mode=subscribe&hub.verify_token=abd&hub.challenge=123"), "abc")).toBeNull();
    expect(verifySubscription(q("hub.mode=unsubscribe&hub.verify_token=abc&hub.challenge=123"), "abc")).toBeNull();
    expect(verifySubscription(q("hub.mode=subscribe&hub.verify_token=&hub.challenge=123"), undefined)).toBeNull();
    expect(verifySubscription(q("hub.mode=subscribe&hub.challenge=123"), "abc")).toBeNull();
  });
});

describe("verifySignature", () => {
  const body = '{"object":"page","entry":[]}';
  const sig = "sha256=" + createHmac("sha256", "secret").update(body).digest("hex");
  it("accepts Meta's signature", () => expect(verifySignature(body, sig, "secret")).toBe(true));
  it("refuses a changed body, another secret or no header", () => {
    expect(verifySignature(body + " ", sig, "secret")).toBe(false);
    expect(verifySignature(body, sig, "other")).toBe(false);
    expect(verifySignature(body, null, "secret")).toBe(false);
    expect(verifySignature(body, "sha1=abc", "secret")).toBe(false);
  });
});

describe("eventRows", () => {
  it("splits entries and names their fields", () => {
    const rows = eventRows({
      object: "instagram",
      entry: [
        { id: "1784", time: 1, messaging: [{ sender: { id: "9" }, message: { text: "hi" } }] },
        { id: 1785, time: 1, changes: [{ field: "comments", value: {} }, { field: "mentions", value: {} }] },
      ],
    });
    expect(rows).toEqual([
      { object: "instagram", account_id: "1784", fields: ["messages"], payload: expect.any(Object) },
      { object: "instagram", account_id: "1785", fields: ["comments", "mentions"], payload: expect.any(Object) },
    ]);
  });
  it("drops other objects and bad bodies", () => {
    expect(eventRows({ object: "whatsapp_business_account", entry: [{ id: "1" }] })).toEqual([]);
    expect(eventRows(null)).toEqual([]);
    expect(eventRows({ object: "page", entry: [{ time: 1 }] })).toEqual([]);
  });
});

describe("subscriptionProblem", () => {
  const q = (s: string) => new URLSearchParams(s);
  it("tells a missing variable from a mismatch, without the token", () => {
    expect(subscriptionProblem(q("hub.mode=subscribe&hub.verify_token=abc&hub.challenge=1"), undefined)).toMatch(/isn't set/);
    const m = subscriptionProblem(q("hub.mode=subscribe&hub.verify_token=abcd&hub.challenge=1"), "secret-token");
    expect(m).toMatch(/doesn't match.*4 characters/);
    expect(m).not.toContain("secret-token");
    expect(subscriptionProblem(q("hub.mode=subscribe&hub.challenge=1"), "abc")).toMatch(/verify_token is missing/);
    expect(subscriptionProblem(q("hub.mode=subscribe&hub.verify_token=abc&hub.challenge=1"), "abc")).toBeNull();
  });
});
