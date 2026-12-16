import { describe, expect, it } from "vitest";
import { calendarLinks } from "./calendarLinks";

describe("calendarLinks", () => {
  it("builds Google, Apple and Outlook subscribe links from one feed", () => {
    const l = calendarLinks("https://app.example.com/api/cal/abc.ics", "Spine & Co");
    expect(l.apple).toBe("webcal://app.example.com/api/cal/abc.ics");
    expect(l.google).toBe("https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2Fapp.example.com%2Fapi%2Fcal%2Fabc.ics");
    expect(l.outlook).toBe("https://outlook.live.com/calendar/0/addfromweb?url=https%3A%2F%2Fapp.example.com%2Fapi%2Fcal%2Fabc.ics&name=Spine%20%26%20Co");
  });
});
