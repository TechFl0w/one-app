import { describe, expect, it } from "vitest";
import { connectionAlert, turnedOff } from "./health";
import { notificationHref } from "@/engine/notifications";

describe("connection alerts", () => {
  it("says what broke and links to Integrations", () => {
    const a = connectionAlert("google_calendar", { day: "2026-12-01", who: "sam@example.com" });
    expect(a.message).toBe("Google Calendar (sam@example.com) stopped syncing because access was removed. Connect it again so bookings keep showing up in the calendar.");
    expect(notificationHref("/b/x", a.link)).toBe("/b/x/settings/integrations");
    expect(connectionAlert("stripe", { day: "2026-12-01" }).message).toMatch(/^Stripe has paused card payments/);
    expect(connectionAlert("youtube", { day: "2026-12-01", who: "History Bites" }).message).toMatch(/^YouTube \(History Bites\) stopped working/);
  });

  it("alerts once a day per connection", () => {
    const day1 = connectionAlert("mailchimp", { day: "2026-12-01" }).key;
    expect(connectionAlert("mailchimp", { day: "2026-12-01" }).key).toBe(day1);
    expect(connectionAlert("mailchimp", { day: "2026-12-02" }).key).not.toBe(day1);
    // Two staff calendars breaking the same day are two alerts.
    expect(connectionAlert("google_calendar", { day: "2026-12-01", who: "a" }).key).not.toBe(connectionAlert("google_calendar", { day: "2026-12-01", who: "b" }).key);
  });

  it("only counts on → off as turning off", () => {
    expect(turnedOff(true, false)).toBe(true);
    expect(turnedOff(false, false)).toBe(false);
    expect(turnedOff(null, false)).toBe(false);
    expect(turnedOff(true, true)).toBe(false);
  });
});
