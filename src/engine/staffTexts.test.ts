import { describe, expect, it } from "vitest";
import { batchOfKey, confirmText, helpText, isConfirmReply, reminderConfirmedText, reminderConsentLabel, reminderOptInText, reminderText, staffTextIdeas, MAX_STAFF_TEXT, parseStaffMessage, parseStaffSignup, shopLabel, signupConsentText, staffKey, staffKeyword, staffRecipients, staffText } from "./staffTexts";

describe("staff texts", () => {
  it("checks the sign-up form: own name, own mobile number, box ticked", () => {
    expect(parseStaffSignup({ name: "  Sam   Lee ", phone: "(204) 555-0101", agreed: true })).toEqual({ ok: true, value: { name: "Sam Lee", phone: "+12045550101" } });
    expect(parseStaffSignup({ name: "", phone: "2045550101", agreed: true })).toEqual({ ok: false, error: "Add your name." });
    expect(parseStaffSignup({ name: "Sam", phone: "555 01", agreed: true }).ok).toBe(false);
    // The box must be ticked by the person (a string or a missing value is not consent).
    expect(parseStaffSignup({ name: "Sam", phone: "2045550101", agreed: "true" }).ok).toBe(false);
    expect(parseStaffSignup({ name: "Sam", phone: "2045550101" }).ok).toBe(false);
  });

  it("the consent words name the business, the texts, frequency, rates, HELP and STOP", () => {
    const c = signupConsentText("Riverbend Wellness");
    for (const part of ["from Riverbend Wellness", "shift and schedule changes", "Message frequency varies", "Message and data rates may apply", "Reply HELP", "Reply STOP"]) expect(c).toContain(part);
  });

  it("knows the reply keywords and nothing else", () => {
    expect(staffKeyword("yes")).toBe("yes");
    expect(staffKeyword(" Yes! ")).toBe("yes");
    expect(staffKeyword("STOP")).toBe("stop");
    expect(staffKeyword("unsubscribe")).toBe("stop");
    expect(staffKeyword("start")).toBe("start");
    expect(staffKeyword("HELP")).toBe("help");
    expect(staffKeyword("yes I can take the 3pm shift")).toBeNull();
    expect(staffKeyword("stop by later?")).toBeNull();
  });

  it("puts the shop's name in front, and the confirmation has what carriers ask for", () => {
    expect(staffText("Riverbend Wellness", " Clinic closes at 3 today \r\n")).toBe("Riverbend Wellness: Clinic closes at 3 today");
    expect(staffText("x", "a".repeat(MAX_STAFF_TEXT + 50))).toHaveLength(3 + MAX_STAFF_TEXT);
    expect(confirmText("Dauphin Valley Farms")).toBe(
      "Dauphin Valley Farms via Tailor Waves: You're signed up for work texts from Dauphin Valley Farms. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out.",
    );
    expect(shopLabel("  A\nvery   long shop name that goes on and on forever ")).toBe("A very long shop name that goes on and o");
    expect(shopLabel("")).toBe("Your workplace");
  });

  it("checks the message", () => {
    expect(parseStaffMessage("  ")).toEqual({ ok: false, error: "Write a message first." });
    expect(parseStaffMessage("a".repeat(MAX_STAFF_TEXT + 1)).ok).toBe(false);
    expect(parseStaffMessage(" Hi team ")).toEqual({ ok: true, body: "Hi team" });
  });

  it("only texts people who agreed, and counts the rest", () => {
    const phones = [
      { id: "a", status: "active" as const },
      { id: "b", status: "invited" as const },
      { id: "c", status: "opted_out" as const },
      { id: "d", status: "active" as const },
    ];
    expect(staffRecipients(phones, "all")).toEqual({ send: [phones[0], phones[3]], waiting: 1, stopped: 1 });
    expect(staffRecipients(phones, ["a", "b"])).toEqual({ send: [phones[0]], waiting: 1, stopped: 0 });
  });

  it("keys group a send", () => {
    expect(batchOfKey(staffKey("b1", "p1"))).toBe("b1");
    expect(batchOfKey("sms:1")).toBeNull();
  });

  it("answers HELP and offers ideas that fit the business", () => {
    expect(helpText("hello@example.com")).toBe(
      "Tailor Waves: You get work texts or appointment reminders from a business that uses Tailor Waves. For help, email hello@example.com. Msg & data rates may apply. Reply STOP to opt out.",
    );
    expect(staffTextIdeas("tailorwaves/farm")[0]).toMatch(/Harvest/);
    expect(staffTextIdeas("tailorwaves/projects")).toContain("Team meeting tomorrow at 9.");
    expect(staffTextIdeas(undefined).length).toBeGreaterThan(0);
  });

  it("appointment reminders: consent box, reminder, confirm reply", () => {
    expect(reminderConsentLabel("Riverbend Wellness")).toBe(
      "Text me appointment reminders from Riverbend Wellness at this number (one before each appointment). Message and data rates may apply. Reply HELP for help, STOP to opt out.",
    );
    expect(reminderOptInText("Riverbend Wellness")).toMatch(/^Riverbend Wellness via Tailor Waves: You're signed up .*Msg & data rates may apply\. Reply HELP for help, STOP to opt out\.$/);
    expect(reminderText("Riverbend Wellness", "tomorrow at 2:30 PM")).toBe("Riverbend Wellness: Reminder of your appointment tomorrow at 2:30 PM. Reply C to confirm. Reply STOP to opt out.");
    expect(reminderConfirmedText("Riverbend Wellness")).toContain("confirmed");
    expect(["C", "c", " confirm ", "Confirmed!", "yes"].every(isConfirmReply)).toBe(true);
    expect(isConfirmReply("can I come at 3 instead")).toBe(false);
  });
});
