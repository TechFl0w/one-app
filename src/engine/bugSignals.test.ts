import { describe, expect, it } from "vitest";
import { automationSignals, chatSignals, functionSignals } from "./bugSignals";

const conv = (turns: { role: string; text: string }[]) => ({
  id: "c1",
  businessId: "b1",
  businessName: "History of Anything",
  transcript: turns.map((t, i) => ({ id: `m${i}`, at: `2026-12-12T10:0${i}:00Z`, ...t })),
});

describe("chatSignals", () => {
  it("files owner messages that say something doesn't work, with the assistant's answer", () => {
    const s = chatSignals([
      conv([
        { role: "owner", text: "Show my YouTube views per video" },
        { role: "assistant", text: "Done: views per video are on Home." },
        { role: "owner", text: "the thumbnails are not showing yet" },
        { role: "assistant", text: "I've let the screen load YouTube's pictures." },
      ]),
    ]);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ source: "chat", sourceKey: "chat:c1:m2", businessName: "History of Anything", detail: "the thumbnails are not showing yet" });
    expect(s[0].context).toContain("Assistant answered: I've let the screen load");
    expect(s[0].context).toContain("Assistant before: Done: views per video");
  });

  it("files a message when the assistant says it can't fix it, even without complaint words", () => {
    const s = chatSignals([conv([{ role: "owner", text: "the tab shows an N" }, { role: "assistant", text: "I can't fix this from here, it's how these pages are hosted." }])]);
    expect(s.map((x) => x.detail)).toEqual(["the tab shows an N"]);
  });

  it("leaves ordinary requests alone and survives odd transcripts", () => {
    expect(chatSignals([conv([{ role: "owner", text: "Make the header pink" }, { role: "assistant", text: "Done." }])])).toEqual([]);
    expect(chatSignals([{ id: "x", businessId: "b", businessName: "B", transcript: null as never }])).toEqual([]);
  });
});

describe("run failures", () => {
  it("files one report per kind of error, keeping the latest and the count", () => {
    const runs = [
      { businessId: "b1", businessName: "Build Lab", what: "aut_1", label: "Welcome email", error: "Email failed: Invalid `to` field 1", at: "2026-11-27T01:00:00Z" },
      { businessId: "b1", businessName: "Build Lab", what: "aut_1", label: "Welcome email", error: "Email failed: Invalid `to` field 2", at: "2026-11-27T03:00:00Z" },
    ];
    const s = automationSignals(runs);
    expect(s).toHaveLength(1);
    expect(s[0].occurredAt).toBe("2026-11-27T03:00:00Z");
    expect(s[0].context).toContain("2 failed runs");
    expect(s[0].title).toContain("Welcome email");
  });

  it("doesn't count automations skipped because the record changed", () => {
    expect(automationSignals([{ businessId: "b", businessName: "B", what: "aut_x", error: "Conditions no longer match", at: "2026-12-01T00:00:00Z" }])).toEqual([]);
  });

  it("files failed server code", () => {
    const s = functionSignals([{ businessId: "b", businessName: "B", what: "fn_stats", error: "YouTube request failed (400)", at: "2026-12-12T00:00:00Z" }]);
    expect(s[0]).toMatchObject({ source: "function", sourceKey: "function:b:fn_stats:youtube request failed (#)" });
  });
});

describe("what the fixer may record", () => {
  it("takes a clearer title, and refuses links that aren't GitHub pull requests", async () => {
    const { FixerUpdate } = await import("./bugSignals");
    expect(FixerUpdate.parse({ title: "Practitioner pages show two empty sections", status: "bug" }).title).toBe("Practitioner pages show two empty sections");
    expect(() => FixerUpdate.parse({ pr_url: "https://evil.example/pull/1" })).toThrow();
    expect(() => FixerUpdate.parse({ decided_by: "x" })).toThrow();
  });
});
