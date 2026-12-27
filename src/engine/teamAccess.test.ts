import { describe, expect, it } from "vitest";
import { parseTeamInvite, teamChangeAllowed, teamInviteEmail } from "./teamAccess";

describe("parseTeamInvite", () => {
  it("cleans the email and keeps the role", () => {
    expect(parseTeamInvite({ email: "  Sam@Shop.COM ", role: "staff", name: "Sam Lee" })).toEqual({ ok: true, value: { email: "sam@shop.com", role: "staff", name: "Sam Lee" } });
  });
  it("refuses a bad email or a role that isn't admin or staff", () => {
    expect(parseTeamInvite({ email: "nope", role: "staff" }).ok).toBe(false);
    expect(parseTeamInvite({ email: "a@b.co", role: "owner" }).ok).toBe(false);
  });
});

describe("teamChangeAllowed", () => {
  it("lets the owner change an admin or staff member", () => {
    expect(teamChangeAllowed({ actorRole: "owner", targetRole: "staff", targetIsSelf: false }).ok).toBe(true);
    expect(teamChangeAllowed({ actorRole: "owner", targetRole: "admin", targetIsSelf: false }).ok).toBe(true);
  });
  it("stops admins, staff and outsiders", () => {
    for (const actorRole of ["admin", "staff", null] as const) expect(teamChangeAllowed({ actorRole, targetRole: "staff", targetIsSelf: false }).ok).toBe(false);
  });
  it("never changes the owner or yourself", () => {
    expect(teamChangeAllowed({ actorRole: "owner", targetRole: "owner", targetIsSelf: false }).ok).toBe(false);
    expect(teamChangeAllowed({ actorRole: "owner", targetRole: "staff", targetIsSelf: true }).ok).toBe(false);
  });

  it("keeps whoever created the shop an admin", () => {
    const creator = { actorRole: "owner", targetRole: "admin", targetIsSelf: false, targetIsCreator: true } as const;
    expect(teamChangeAllowed({ ...creator, change: "remove" }).ok).toBe(false);
    expect(teamChangeAllowed({ ...creator, change: "staff" }).ok).toBe(false);
    expect(teamChangeAllowed({ ...creator, change: "admin" }).ok).toBe(true);
    expect(teamChangeAllowed({ ...creator, targetIsCreator: false, change: "remove" }).ok).toBe(true);
  });
});

describe("teamInviteEmail", () => {
  it("says the shop and the role, and carries the link", () => {
    const m = teamInviteEmail({ to: "sam@shop.com", businessName: "Rumi Optical", role: "staff", link: "https://app.test/invite/x", domains: { send: "mail.test", inbound: "in.test" } as never });
    expect(m.subject).toContain("Rumi Optical");
    expect(m.text).toContain("as staff");
    expect(m.text).toContain("https://app.test/invite/x");
  });
});
