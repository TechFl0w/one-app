import { describe, expect, it } from "vitest";
import { groupRequests, type FeatureRequestRow } from "./featureRequests";

const row = (id: string, businessId: string, topic: string, createdAt: string, extra: Partial<FeatureRequestRow> = {}): FeatureRequestRow => ({
  id, businessId, businessName: businessId, businessType: "salon", channel: "chat", kind: "integration", topic, detail: "d", blocker: null, status: "new", createdAt, ...extra,
});

describe("groupRequests", () => {
  it("groups by topic regardless of case and ranks by how many businesses asked", () => {
    const g = groupRequests([
      row("1", "a", "Instagram", "2026-12-01"),
      row("2", "b", "instagram ", "2026-12-03", { businessType: "garage" }),
      row("3", "b", "Instagram", "2026-12-04"),
      row("4", "c", "Recurring invoices", "2026-12-05", { kind: "feature" }),
    ]);
    expect(g.map((x) => [x.topic, x.businesses, x.requests.length])).toEqual([["Instagram", 2, 3], ["Recurring invoices", 1, 1]]);
    expect(g[0].types).toEqual(["garage", "salon"]);
    expect(g[0].latest).toBe("2026-12-04");
  });

  it("adds catalog votes and puts decided groups last", () => {
    const g = groupRequests(
      [row("1", "a", "Square", "2026-12-01", { status: "done" }), row("2", "a", "Google Calendar", "2026-12-01"), row("3", "b", "Mailchimp", "2026-12-02")],
      [{ integration: "google_calendar", votes: 4 }],
    );
    expect(g.map((x) => x.topic)).toEqual(["Google Calendar", "Mailchimp", "Square"]);
    expect(g[0].catalogVotes).toBe(4);
    const only = groupRequests([], [{ integration: "outlook_calendar", votes: 2 }]);
    expect(only).toMatchObject([{ topic: "Outlook calendar", businesses: 0, catalogVotes: 2, requests: [] }]);
  });
});
