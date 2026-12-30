/**
 * App-layer permission test (launch plan item 10). RLS protects what runs as the signed-in person;
 * it can't protect service-role work (tenantDb) or calls to Stripe, Twilio, Resend, Mailchimp or the
 * owner agent. Every owner server action is run here as the owner, as staff and as someone from
 * another business: the guarded step must run for the allowed roles and never for the others.
 *
 * The database is a fake that answers like RLS would (an outsider sees nothing), so this checks the
 * order of things in our code; the database's own rules are covered by src/db/*.dbtest.ts.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const S = vi.hoisted(() => ({ role: null as null | "owner" | "admin" | "staff", tenantDb: [] as string[], superAdmin: false }));
const BIZ = "11111111-1111-4111-8111-111111111111";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(() => { throw Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT" }); }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "app.test" }) }));
vi.mock("@/lib/auth", () => ({
  getClaims: async () => ({ data: { claims: { sub: "user_1", email: "person@example.com" } } }),
  verifiedEmail: async () => "person@example.com",
}));

/** A query builder that answers like RLS: members see a row, others see nothing. */
function fakeDb() {
  const row = () => ({
    id: "row_1",
    role: S.role,
    customer_phone: "+16045551234",
    last_inbound_at: new Date().toISOString(),
    data: {},
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  const query = (table: string) => {
    const visible = S.role !== null;
    const one = () => ({ data: visible ? row() : null, error: null, count: 0 });
    const many = () => ({ data: visible ? [row()] : [], error: null, count: 0 });
    const q: Record<string, unknown> = new Proxy(
      {},
      {
        get(_t, k) {
          if (k === "then") return (res: (v: unknown) => void) => res(table === "memberships" ? one() : many());
          if (k === "maybeSingle" || k === "single") return async () => one();
          return () => q;
        },
      },
    );
    return q;
  };
  const files = { createSignedUploadUrl: async () => ({ data: { signedUrl: "u" }, error: null }), createSignedUrl: async () => ({ data: { signedUrl: "u" }, error: null }), upload: async () => ({ data: {}, error: null }) };
  return { from: query, rpc: () => query("rpc"), storage: { from: () => files } };
}

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => fakeDb() }));
vi.mock("@/lib/supabase/tenant", () => ({
  tenantDb: (businessId: string) => {
    S.tenantDb.push(businessId);
    return fakeDb();
  },
}));
// Super admins (Tailor Waves' own people): platform-level actions also need this.
vi.mock("@/server/superAdmin", () => ({
  isSuperAdmin: async () => S.superAdmin,
  superAdmin: async () => (S.superAdmin ? { userId: "user_1", email: "person@example.com" } : null),
  requireSuperAdmin: async () => {
    if (!S.superAdmin) throw new Error("NEXT_NOT_FOUND");
    return { userId: "user_1", email: "person@example.com" };
  },
  platformAdmins: () => [],
  assertSuperAdmin: async () => {
    if (!S.superAdmin) throw new Error("Only Tailor Waves super admins can change this.");
  },
}));
vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: async () => ({ users: { getUserList: async () => ({ data: [] }) } }),
  currentUser: async () => null,
  auth: async () => ({ userId: "user_1", getToken: async () => null }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    throw new Error("owner actions must not use the raw service-role client");
  },
}));

// Everything with an outside effect or service-role access is a spy.
vi.mock("@/server/payments");
vi.mock("@/server/whatsapp");
vi.mock("@/server/mailchimp");
vi.mock("@/server/emailDomain");
vi.mock("@/server/mcp");
vi.mock("@/server/oauthClients");
vi.mock("@/server/aiCredit");
vi.mock("@/server/billingStripe");
vi.mock("@/server/documents");
vi.mock("@/server/ownerChat");
vi.mock("@/agent/ownerAgent", async (orig) => ({ ...(await orig<object>()), runOwnerTurn: vi.fn(), runConfirmedAction: vi.fn() }));
vi.mock("@/server/email", async (orig) => ({
  ...(await orig<object>()),
  ensureEmailSettings: vi.fn(async () => ({ businessId: BIZ, fromName: "Biz", ownerEmail: "person@example.com", slug: "biz" })),
  sendEmail: vi.fn(async () => ({ sent: true })),
  saveEmailSettings: vi.fn(),
}));
vi.mock("@/server/records", async (orig) => ({
  ...(await orig<object>()),
  getRecord: vi.fn(async () => {
    if (!S.role) throw new Error("not found");
    return { id: "row_1", data: {}, createdAt: "", updatedAt: "" };
  }),
}));

import { templateById } from "@/templates";
import { documentFor } from "@/engine/documents";
import type { Blueprint } from "@/schema/blueprint";
const BP: Blueprint = templateById("contractor")!.build({ name: "Biz", timezone: "America/Vancouver" }, {}).blueprint;
vi.mock("@/server/blueprints", async (orig) => ({
  ...(await orig<object>()),
  getCurrentBlueprint: vi.fn(async () => {
    if (!S.role) throw new Error("Business not found");
    return BP;
  }),
  commitChangeSet: vi.fn(),
}));

import * as payments from "@/server/payments";
import * as whatsapp from "@/server/whatsapp";
import * as mailchimp from "@/server/mailchimp";
import * as emailDomain from "@/server/emailDomain";
import * as mcp from "@/server/mcp";
import * as oauthClients from "@/server/oauthClients";
import * as aiCredit from "@/server/aiCredit";
import * as billingStripe from "@/server/billingStripe";
import * as ownerChat from "@/server/ownerChat";
import * as code from "@/app/b/[businessId]/code-actions";
import * as emailActions from "@/app/b/[businessId]/email-actions";
import * as marketing from "@/app/b/[businessId]/marketing-actions";
import * as mcpActions from "@/app/b/[businessId]/mcp-actions";
import * as payment from "@/app/b/[businessId]/payment-actions";
import * as settings from "@/app/b/[businessId]/settings-actions";
import * as wa from "@/app/b/[businessId]/whatsapp-actions";
import * as chat from "@/app/b/[businessId]/chat-actions";
import * as sandbox from "@/app/b/[businessId]/sandbox-actions";
import * as appearance from "@/app/b/[businessId]/appearance-actions";
import * as documentActions from "@/app/b/[businessId]/document-actions";
import * as importActions from "@/app/b/[businessId]/import-actions";
import * as notification from "@/app/b/[businessId]/notification-actions";
import * as billing from "@/app/b/[businessId]/billing-actions";
import * as teamActions from "@/app/b/[businessId]/team-actions";
import * as staffTexts from "@/app/b/[businessId]/staff-text-actions";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const MANAGERS = ["owner", "admin"] as const;
const MEMBERS = ["owner", "admin", "staff"] as const;
type Guarded = { run: () => Promise<unknown>; allowed: readonly ("owner" | "admin" | "staff")[]; reached: () => boolean };
const viaTenant = (run: () => Promise<unknown>, allowed: Guarded["allowed"] = MANAGERS): Guarded => ({ run, allowed, reached: () => S.tenantDb.length > 0 });
const viaSpy = (spy: unknown, run: () => Promise<unknown>, allowed: Guarded["allowed"] = MANAGERS): Guarded => ({ run, allowed, reached: () => vi.mocked(spy as () => unknown).mock.calls.length > 0 });

const docTable = BP.tables.find((t) => documentFor(BP, t.id))!.id;

/** Actions that do service-role work or reach an outside service, keyed "module.export". */
const GUARDED: Record<string, Guarded> = {
  // API keys are the business's own: its owners and admins (no super admin needed).
  "code.saveApiKey": viaTenant(() => code.saveApiKey(BIZ, {}, form({ name: "SHIPPO", host: "api.goshippo.com", value: "k" }))),
  // Team invites: the owner only (admins and staff see the team, they don't change it).
  "team.inviteToTeam": viaTenant(() => teamActions.inviteToTeam(BIZ, { email: "sam@shop.com", role: "staff" }), ["owner"]),
  "team.cancelTeamInviteAction": viaTenant(() => teamActions.cancelTeamInviteAction(BIZ, "inv_1"), ["owner"]),
  // Staff texts: owners and admins (staff never see colleagues' phone numbers or text the team).
  "staffTexts.newStaffSignupLinkAction": viaTenant(() => staffTexts.newStaffSignupLinkAction(BIZ)),
  "staffTexts.removeStaffPhoneAction": viaTenant(() => staffTexts.removeStaffPhoneAction(BIZ, "row_1")),
  "staffTexts.sendStaffTextAction": viaTenant(() => staffTexts.sendStaffTextAction(BIZ, { to: "all", body: "Clinic opens at 10 tomorrow" })),
  "code.removeApiKey": viaTenant(() => code.removeApiKey(BIZ, "SHIPPO")),
  "email.sendTestEmailAction": viaTenant(() => emailActions.sendTestEmailAction(BIZ)),
  "email.addDomainAction": viaSpy(emailDomain.addDomain, () => emailActions.addDomainAction(BIZ, "example.com", "hello")),
  "email.checkDomainAction": viaSpy(emailDomain.checkDomain, () => emailActions.checkDomainAction(BIZ)),
  "email.removeDomainAction": viaSpy(emailDomain.removeDomain, () => emailActions.removeDomainAction(BIZ)),
  "marketing.chooseMailchimpAudience": viaTenant(() => marketing.chooseMailchimpAudience(BIZ, form({ listId: "abc" })), MANAGERS),
  "marketing.setMailchimpMode": viaTenant(() => marketing.setMailchimpMode(BIZ, form({ mode: "all" }))),
  "marketing.syncMailchimpNow": viaSpy(mailchimp.syncAll, () => marketing.syncMailchimpNow(BIZ)),
  "marketing.disconnectMailchimp": viaTenant(() => marketing.disconnectMailchimp(BIZ)),
  "marketing.disconnectInstagramAccount": viaTenant(() => marketing.disconnectInstagramAccount(BIZ)),
  "marketing.syncInstagramNow": viaTenant(() => marketing.syncInstagramNow(BIZ)),
  "marketing.disconnectFacebookPageAccount": viaTenant(() => marketing.disconnectFacebookPageAccount(BIZ)),
  "marketing.syncFacebookPageNow": viaTenant(() => marketing.syncFacebookPageNow(BIZ)),
  "marketing.publishPost": viaTenant(() => marketing.publishPost(BIZ, { text: "Hi", targets: ["facebook"] })),
  "mcp.createTokenAction": viaSpy(mcp.createToken, () => mcpActions.createTokenAction(BIZ, "Claude")),
  "mcp.revokeTokenAction": viaSpy(mcp.revokeToken, () => mcpActions.revokeTokenAction(BIZ, "tok_1")),
  "mcp.createZapierKeyAction": viaSpy(mcp.createToken, () => mcpActions.createZapierKeyAction(BIZ)),
  "mcp.createOAuthClientAction": viaSpy(oauthClients.createOAuthClient, () => mcpActions.createOAuthClientAction(BIZ, "Muse", "https://agent.meta.ai/api/hatch/oauth/callback")),
  "mcp.removeOAuthClientAction": viaSpy(oauthClients.removeOAuthClient, () => mcpActions.removeOAuthClientAction(BIZ, "oa_1")),
  "payment.paymentsOnboardingSecret": viaTenant(() => payment.paymentsOnboardingSecret(BIZ)),
  "payment.refreshPaymentsStatus": viaTenant(() => payment.refreshPaymentsStatus(BIZ)),
  "payment.createPaymentLink": viaSpy(payments.createCheckout, () => payment.createPaymentLink(BIZ, { amount: 10, description: "Deposit", repeat: "once" })),
  "payment.refundPaymentAction": viaSpy(payments.refundPayment, () => payment.refundPaymentAction(BIZ, "pay_1")),
  "payment.stopRecurringAction": viaSpy(payments.cancelSubscription, () => payment.stopRecurringAction(BIZ, "pay_1")),
  "settings.deleteBusiness": viaTenant(() => settings.deleteBusiness(BIZ, {}, form({ confirm: "Biz" })), ["owner"]),
  // Money for Tailor Waves itself: the owner only.
  "billing.choosePlan": viaSpy(billingStripe.planCheckout, () => billing.choosePlan(BIZ, form({ plan: "pro" })), ["owner"]),
  "billing.openBillingPortal": viaSpy(billingStripe.portalSession, () => billing.openBillingPortal(BIZ), ["owner"]),
  "billing.toggleAddon": viaSpy(billingStripe.setAddon, () => billing.toggleAddon(BIZ, form({ addon: "ai_apps", on: "1" })), ["owner"]),
  "settings.buyAiCredit": viaSpy(aiCredit.creditCheckout, () => settings.buyAiCredit(BIZ, form({ credit: "10" }))),
  "whatsapp.findNumbers": viaSpy(whatsapp.searchNumbers, () => wa.findNumbers(BIZ, "CA")),
  "whatsapp.buyNumberAction": viaSpy(whatsapp.buyNumber, () => wa.buyNumberAction(BIZ, "+16045551234")),
  "whatsapp.connectSenderAction": viaSpy(whatsapp.registerSender, () => wa.connectSenderAction(BIZ, "123456789", "Biz")),
  "whatsapp.refreshLineAction": viaSpy(whatsapp.refreshLine, () => wa.refreshLineAction(BIZ)),
  "whatsapp.replyAction": viaSpy(whatsapp.sendWhatsApp, () => wa.replyAction(BIZ, "conv_1", "Hello")),
  "whatsapp.latestCodeAction": viaTenant(() => wa.latestCodeAction(BIZ)),
  // The assistant has the owner's whole tool set: owners and admins only.
  "chat.sendOwnerMessage": viaSpy(ownerChat.saveConversation, () => chat.sendOwnerMessage(BIZ, null, undefined, "Hi")),
  "chat.resolveConfirmation": viaSpy(ownerChat.loadConversation, () => chat.resolveConfirmation(BIZ, "c1", "i1", "confirm")),
  "chat.resolvePreview": viaSpy(ownerChat.loadConversation, () => chat.resolvePreview(BIZ, "c1", "i1", "keep")),
  "chat.listChats": viaSpy(ownerChat.listConversations, () => chat.listChats(BIZ)),
  "chat.openChat": viaSpy(ownerChat.loadConversation, () => chat.openChat(BIZ, "c1")),
  "chat.renameChat": viaSpy(ownerChat.renameConversation, () => chat.renameChat(BIZ, "c1", "New name")),
  "chat.deleteChat": viaSpy(ownerChat.deleteConversation, () => chat.deleteChat(BIZ, "c1")),
  "chat.continueInFreshChat": viaSpy(ownerChat.loadConversation, () => chat.continueInFreshChat(BIZ, "c1")),
  // Staff may share a quote or invoice they can see; the record is read as them first.
  "sandbox.sandboxDocumentLink": viaTenant(() => sandbox.sandboxDocumentLink(BIZ, docTable, "row_1"), MEMBERS),
};

/** Actions that only use the signed-in person's own client: RLS decides (src/db tests). */
const USER_CLIENT_ONLY = new Set([
  "email.markInboxRead",
  "email.saveEmailSettingsAction",
  "marketing.addMarketingConsentField",
  "marketing.setListingDone",
  "marketing.saveReviewLink",
  // Signed upload into the business folder with the person's own client (storage RLS).
  "marketing.socialPhotoTarget",
  "mcp.resolveApproval",
  "payment.saveDepositRule",
  "settings.saveBusiness",
  "settings.saveBookingLinks",
  "settings.saveAiModel",
  // A module feature (check-in, time clock): a setup change after the owner/admin check, then RLS on blueprints.
  "settings.addModuleFeature",
  // Memberships: the owner's own client (RLS "owners manage memberships") after the owner check.
  "team.changeRoleAction",
  "team.removeMemberAction",
  // What staff can see: a setup change (owner/admin check, then RLS "owners and admins write blueprints").
  "team.saveStaffAccessAction",
  "whatsapp.setConversationMode",
  "whatsapp.markConversationRead",
  "whatsapp.conversationMessages",
  "appearance.saveAppearance",
  "documents.saveDocumentSettings",
  "import.importSpreadsheet",
  "notification.markNotificationsRead",
  ...Object.keys(sandbox).filter((k) => k !== "sandboxDocumentLink").map((k) => `sandbox.${k}`),
]);

const MODULES = { team: teamActions, staffTexts, billing, code, email: emailActions, marketing, mcp: mcpActions, payment, settings, whatsapp: wa, chat, sandbox, appearance, documents: documentActions, import: importActions, notification };

describe("owner server actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    S.tenantDb = [];
    S.role = null;
    S.superAdmin = false;
  });

  it("the shop's owner (its creator) saves API keys without being a super admin", async () => {
    S.role = "owner";
    await code.saveApiKey(BIZ, {}, form({ name: "SHIPPO", host: "api.goshippo.com", value: "k" }));
    expect(S.tenantDb).toEqual([BIZ]);
  });

  it("the assistant's model: owners and admins change it without being super admins, staff can't", async () => {
    for (const role of ["owner", "admin"] as const) {
      S.role = role;
      const r = await settings.saveAiModel(BIZ, {} as never, form({ model: "claude-sonnet-5-5" }));
      expect(r).toMatchObject({ ok: true });
    }
    for (const role of ["staff", null] as const) {
      S.role = role;
      const r = await settings.saveAiModel(BIZ, {} as never, form({ model: "claude-sonnet-5-5" }));
      expect(r).toMatchObject({ ok: false });
    }
  });

  it("are all classified (a new action must say how it is guarded)", () => {
    const all = Object.entries(MODULES).flatMap(([m, mod]) => Object.entries(mod).filter(([, v]) => typeof v === "function").map(([k]) => `${m}.${k}`));
    const unclassified = all.filter((k) => !(k in GUARDED) && !USER_CLIENT_ONLY.has(k));
    expect(unclassified).toEqual([]);
    expect(Object.keys(GUARDED).filter((k) => !all.includes(k))).toEqual([]);
  });

  for (const [name, g] of Object.entries(GUARDED)) {
    for (const role of ["owner", "admin", "staff", null] as const) {
      const allowed = role !== null && g.allowed.includes(role);
      it(`${name}: ${role ?? "another business's member"} ${allowed ? "gets through" : "is stopped first"}`, async () => {
        S.role = role;
        await g.run().catch(() => undefined);
        expect(g.reached()).toBe(allowed);
        if (!allowed) expect(S.tenantDb).toEqual([]);
        expect(S.tenantDb.every((b) => b === BIZ)).toBe(true);
      });
    }
  }

});
