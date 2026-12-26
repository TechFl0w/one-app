import { describe, expect, it } from "vitest";
import { groupAppEmails, matchesAppSearch } from "./appEmails";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const now = new Date("2026-12-26T12:00:00Z");

describe("connected emails per app", () => {
  const people = new Map([
    ["user_owner", { email: "mia@clinic.ca", name: "Mia Lee" }],
    ["user_admin", { email: "daan@tailorwaves.com", name: "Daan" }],
    ["user_staff", { email: "front@clinic.ca", name: null }],
  ]);

  it("lists people who sign in, open invites and connected accounts, in that order", () => {
    const out = groupAppEmails(
      {
        members: [
          { business_id: A, user_id: "user_staff", role: "staff" },
          { business_id: A, user_id: "user_admin", role: "admin" },
          { business_id: A, user_id: "user_owner", role: "owner" },
        ],
        invites: [{ business_id: A, email: "New@Clinic.ca", owner_name: "Sam", role: "staff", expires_at: "2027-01-05T00:00:00Z" }],
        accounts: [
          { business_id: A, service: "YouTube", email: "channel@gmail.com", status: "ok" },
          { business_id: A, service: "Google Calendar", email: "mia@gmail.com", status: "error" },
        ],
        people,
      },
      now,
    );
    expect(out.get(A)).toEqual([
      { email: "mia@clinic.ca", kind: "member", label: "owner", name: "Mia Lee" },
      { email: "daan@tailorwaves.com", kind: "member", label: "admin", name: "Daan" },
      { email: "front@clinic.ca", kind: "member", label: "staff", name: null },
      { email: "new@clinic.ca", kind: "invite", label: "staff", name: "Sam", stale: false },
      { email: "mia@gmail.com", kind: "account", label: "Google Calendar", stale: true },
      { email: "channel@gmail.com", kind: "account", label: "YouTube", stale: false },
    ]);
    expect(out.has(B)).toBe(false);
  });

  it("drops invites for people already on the team, accounts without an email, and marks expired invites", () => {
    const out = groupAppEmails(
      {
        members: [{ business_id: B, user_id: "user_owner", role: "owner" }],
        invites: [
          { business_id: B, email: "MIA@clinic.ca", owner_name: null, role: "owner", expires_at: "2027-01-05T00:00:00Z" },
          { business_id: B, email: "late@clinic.ca", owner_name: null, role: null, expires_at: "2026-12-20T00:00:00Z" },
        ],
        accounts: [{ business_id: B, service: "Mailchimp", email: null }],
        people,
      },
      now,
    );
    expect(out.get(B)).toEqual([
      { email: "mia@clinic.ca", kind: "member", label: "owner", name: "Mia Lee" },
      { email: "late@clinic.ca", kind: "invite", label: "owner", name: null, stale: true },
    ]);
  });

  it("still shows a seat whose sign-in account is gone", () => {
    const out = groupAppEmails({ members: [{ business_id: A, user_id: "user_gone", role: "admin" }], invites: [], accounts: [], people }, now);
    expect(out.get(A)?.[0]).toMatchObject({ email: "(no email on file)", kind: "member", label: "admin" });
  });

  it("searches names, types and every connected email", () => {
    const app = { name: "Denman Chiro", type: "chiropractor", emails: [{ email: "mia@clinic.ca", kind: "member" as const, label: "owner", name: "Mia Lee" }] };
    expect(matchesAppSearch(app, "")).toBe(true);
    expect(matchesAppSearch(app, "denman")).toBe(true);
    expect(matchesAppSearch(app, "CLINIC.ca")).toBe(true);
    expect(matchesAppSearch(app, "mia lee")).toBe(true);
    expect(matchesAppSearch(app, "glasses")).toBe(false);
  });
});
