import { describe, expect, it } from "vitest";
import { batchOfKey, confirmText, helpText, isConfirmReply, reminderConfirmedText, reminderConsentLabel, reminderText, staffTextIdeas, inviteText, MAX_STAFF_TEXT, parseStaffMessage, parseStaffPhones, shopLabel, staffKey, staffKeyword, staffRecipients, staffText } from "./staffTexts";

describe("staff texts", () => {
  it("reads pasted lines in any common shape, once per number", () => {
    const { people, problems } = parseStaffPhones(
      ["Sam Lee, 204 555 0101", "(204) 555-0102 Ana", "Jo: +1 204 555 0103", "", "Sam again 204-555-0101", "Kim\t2045550104"].join("\n"),
    );
    expect(people).toEqual([
      { name: "Sam Lee", phone: "+12045550101" },
      { name: "Ana", phone: "+12045550102" },
      { name: "Jo", phone: "+12045550103" },
      { name: "Kim", phone: "+12045550104" },
    ]);
    expect(problems).toEqual([]);
  });

  it("says what's wrong with a line it can't use", () => {
    const { people, problems } = parseStaffPhones("Sam Lee\n2045550101\nAna 555 01");
    expect(people).toEqual([]);
    expect(problems.map((p) => p.reason)).toEqual([
      "No mobile number found (use 10 digits, like 204 555 0101)",
      "Add their name before or after the number",
      "No mobile number found (use 10 digits, like 204 555 0101)",
    ]);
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

  it("puts the shop's name in front, and the invite says how to agree and stop", () => {
    expect(staffText("Riverbend Wellness", " Clinic closes at 3 today \r\n")).toBe("Riverbend Wellness: Clinic closes at 3 today");
    expect(staffText("x", "a".repeat(MAX_STAFF_TEXT + 50))).toHaveLength(3 + MAX_STAFF_TEXT);
    expect(inviteText("Riverbend Wellness")).toMatch(/^Riverbend Wellness .*Reply YES.*Reply STOP/);
    expect(confirmText("Dauphin Valley Farms")).toBe("Dauphin Valley Farms via Tailor Waves: You're now opted in to texts from Dauphin Valley Farms. For help, reply HELP. To opt out, reply STOP.");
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
    expect(helpText("hello@example.com")).toBe("You're receiving texts from your employer or provider through Tailor Waves. For assistance, reply HELP or email hello@example.com. To opt out, reply STOP.");
    expect(staffTextIdeas("tailorwaves/farm")[0]).toMatch(/Harvest/);
    expect(staffTextIdeas("tailorwaves/projects")).toContain("Team meeting tomorrow at 9.");
    expect(staffTextIdeas(undefined).length).toBeGreaterThan(0);
  });

  it("appointment reminders: consent box, reminder, confirm reply", () => {
    expect(reminderConsentLabel("Riverbend Wellness")).toBe("Text me reminders about my appointments with Riverbend Wellness. Msg & data rates may apply. Reply STOP to stop.");
    expect(reminderText("Riverbend Wellness", "tomorrow at 2:30 PM")).toBe("Riverbend Wellness: Reminder of your appointment tomorrow at 2:30 PM. Reply C to confirm. Reply STOP to opt out.");
    expect(reminderConfirmedText("Riverbend Wellness")).toContain("confirmed");
    expect(["C", "c", " confirm ", "Confirmed!", "yes"].every(isConfirmReply)).toBe(true);
    expect(isConfirmReply("can I come at 3 instead")).toBe(false);
  });
});
