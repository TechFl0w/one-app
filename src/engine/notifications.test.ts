import { describe, expect, it } from "vitest";
import { notificationHref } from "./notifications";

const base = "/b/biz";
const uuid = "00000000-0000-4000-8000-000000000001";

describe("notification links", () => {
  it("leads to the conversation, the record, or settings", () => {
    expect(notificationHref(base, { conversationId: uuid })).toBe(`/b/biz/inbox?tab=whatsapp&c=${uuid}`);
    expect(notificationHref(base, { tableId: "tbl_jobs", recordId: uuid })).toBe(`/b/biz/r/tbl_jobs/${uuid}`);
    expect(notificationHref(base, { page: "settings" })).toBe("/b/biz/settings");
    expect(notificationHref(base, { page: "enquiries" })).toBe("/b/biz/enquiries");
    expect(notificationHref(base, { page: "team" })).toBe("/b/biz/settings/team");
  });

  it("ignores missing or odd links", () => {
    expect(notificationHref(base, null)).toBeNull();
    expect(notificationHref(base, {})).toBeNull();
    expect(notificationHref(base, { tableId: "tbl_jobs" })).toBeNull();
    expect(notificationHref(base, { conversationId: "../../admin" })).toBeNull();
    expect(notificationHref(base, { page: "https://evil.example" })).toBeNull();
  });
});
