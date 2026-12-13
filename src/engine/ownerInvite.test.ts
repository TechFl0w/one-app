import { describe, expect, it } from "vitest";
import { acceptErrorText, hashInviteToken, inviteEmail, inviteState, inviteUrl, isInviteToken, newInviteToken, parseInviteInput } from "./ownerInvite";

const BIZ = "11111111-1111-4111-8111-111111111111";
const domains = { send: "mail.tailorwaves.com", inbound: "in.tailorwaves.com" };

describe("owner invites", () => {
  it("tokens are long, URL-safe and stored only as a hash", () => {
    const t = newInviteToken();
    expect(isInviteToken(t)).toBe(true);
    expect(newInviteToken()).not.toBe(t);
    expect(hashInviteToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(isInviteToken("short")).toBe(false);
    expect(isInviteToken(`${t}/../x`)).toBe(false);
  });

  it("checks what the admin typed", () => {
    expect(parseInviteInput({ businessId: BIZ, email: "  Owner@Shop.COM " })).toEqual({ ok: true, value: { businessId: BIZ, email: "owner@shop.com", ownerName: undefined, keepInviterAs: "admin", freeDays: 30 } });
    expect(parseInviteInput({ businessId: BIZ, email: "a@b.co", ownerName: "Mia Lee", keepInviterAs: "none", freeDays: "14" })).toMatchObject({ ok: true, value: { ownerName: "Mia Lee", keepInviterAs: "none", freeDays: 14 } });
    expect(parseInviteInput({ businessId: "nope", email: "a@b.co" }).ok).toBe(false);
    expect(parseInviteInput({ businessId: BIZ, email: "not an email" }).ok).toBe(false);
    expect(parseInviteInput({ businessId: BIZ, email: "a@b.co", freeDays: "120" }).ok).toBe(false);
    expect(parseInviteInput({ businessId: BIZ, email: "a@b.co", freeDays: "2.5" }).ok).toBe(false);
  });

  it("knows where an invite stands", () => {
    const now = new Date("2026-12-14T10:00:00Z");
    const base = { accepted_at: null, revoked_at: null, sent_at: null, expires_at: "2026-12-28T10:00:00Z" };
    expect(inviteState(base, now)).toBe("not_sent");
    expect(inviteState({ ...base, sent_at: "2026-12-14T09:00:00Z" }, now)).toBe("sent");
    expect(inviteState({ ...base, expires_at: "2026-12-14T09:00:00Z" }, now)).toBe("expired");
    expect(inviteState({ ...base, revoked_at: "2026-12-14T09:00:00Z" }, now)).toBe("revoked");
    expect(inviteState({ ...base, accepted_at: "2026-12-14T09:00:00Z", revoked_at: "x" }, now)).toBe("accepted");
  });

  it("explains a refused invite in words", () => {
    expect(acceptErrorText("invite: wrong email")).toMatch(/different email/);
    expect(acceptErrorText("invite: expired")).toMatch(/expired/);
    expect(acceptErrorText("whatever")).toMatch(/doesn’t work/);
  });

  it("writes the email from Tailor Waves with the link and the free month", () => {
    const link = inviteUrl("https://app.tailorwaves.com/", "tok");
    expect(link).toBe("https://app.tailorwaves.com/invite/tok");
    const m = inviteEmail({ to: "owner@shop.com", businessName: "Clear Sight\r\nBcc: x", ownerName: "Mia Lee", inviterName: "Daan", replyTo: "daan@example.com", link, freeDays: 30, domains });
    expect(m.from).toBe('"Tailor Waves" <hello@mail.tailorwaves.com>');
    expect(m.subject).not.toMatch(/[\r\n]/);
    expect(m.replyTo).toBe("daan@example.com");
    expect(m.text).toContain("Hi Mia,");
    expect(m.text).toContain("Daan set up");
    expect(m.text).toContain(link);
    expect(m.text).toContain("free for the first month");
    expect(inviteEmail({ to: "o@s.com", businessName: "S", link, freeDays: 0, domains }).text).not.toContain("free");
  });
});
