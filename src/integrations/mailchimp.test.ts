import { describe, expect, it } from "vitest";
import { salonBlueprint } from "@/engine/__tests__/fixtures";
import { TEMPLATES } from "@/templates";
import type { Blueprint } from "@/schema/blueprint";
import {
  accountMetadata,
  authUrl,
  contactSource,
  mayMarketTo,
  memberFor,
  splitName,
  subscriberHash,
  upsertMember,
  upsertMembers,
  withdrewConsent,
  type ContactSource,
} from "./mailchimp";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** The salon fixture with an email (and optionally a marketing tick box) on Clients. */
function salon(consent = false): Blueprint {
  const bp = salonBlueprint();
  const clients = bp.tables.find((t) => t.id === "tbl_clients")!;
  clients.fields.push({ id: "fld_email", label: "Email", type: "email" });
  clients.fields.push({ id: "fld_photo_ok", label: "Photo consent", type: "checkbox" });
  if (consent) clients.fields.push({ id: "fld_marketing_ok", label: "OK to email offers", type: "checkbox" });
  return bp;
}

describe("mailchimp", () => {
  it("signs in at Mailchimp with our client id and the state", () => {
    process.env.MAILCHIMP_CLIENT_ID = "cid";
    const u = new URL(authUrl("https://app/api/integrations/mailchimp/callback", "st"));
    expect(`${u.origin}${u.pathname}`).toBe("https://login.mailchimp.com/oauth2/authorize");
    expect(u.searchParams.get("response_type")).toBe("code");
    expect(u.searchParams.get("client_id")).toBe("cid");
    expect(u.searchParams.get("state")).toBe("st");
  });

  it("the subscriber hash is the MD5 of the lowercase email", () => {
    // Mailchimp's documented example.
    expect(subscriberHash("Urist.McVankab@freddiesjokes.com")).toBe("62eeb292278cc15f5817cb78f7790b08");
    expect(subscriberHash("  urist.mcvankab@freddiesjokes.com ")).toBe("62eeb292278cc15f5817cb78f7790b08");
  });

  it("reads the account's data centre and only trusts Mailchimp API hosts", async () => {
    const ok = (async () => json(200, { dc: "us21", api_endpoint: "https://us21.api.mailchimp.com", accountname: "Polished", login: { login_email: "o@x.com" } })) as unknown as typeof fetch;
    expect(await accountMetadata("t", ok)).toEqual({ dc: "us21", apiEndpoint: "https://us21.api.mailchimp.com", accountName: "Polished", email: "o@x.com" });
    const evil = (async () => json(200, { dc: "us21", api_endpoint: "https://evil.example.com" })) as unknown as typeof fetch;
    await expect(accountMetadata("t", evil)).rejects.toThrow();
  });

  describe("which clients", () => {
    it("finds the booking clients table, its email and name, and a marketing tick box (not photo consent)", () => {
      expect(contactSource(salon())).toEqual({ table: "tbl_clients", label: "Clients", email: "fld_email", name: "fld_name" });
      expect(contactSource(salon(true))?.consent).toBe("fld_marketing_ok");
    });

    it("has nothing to send without an email field", () => {
      expect(contactSource(salonBlueprint())).toBeNull();
    });

    it("finds the customers in every template that has them (blank, projects and farm have none)", () => {
      const found = Object.fromEntries(TEMPLATES.map((t) => [t.id, contactSource(t.build({ name: "Co", timezone: "UTC" }, {}).blueprint)?.table ?? null]));
      for (const [id, table] of Object.entries(found)) if (id !== "blank" && id !== "projects" && id !== "farm") expect(table, id).toMatch(/^tbl_(clients|customers|renters)$/);
    });
  });

  describe("consent", () => {
    const withTick: ContactSource = { table: "tbl_clients", label: "Clients", email: "fld_email", name: "fld_name", consent: "fld_ok" };
    const noTick: ContactSource = { table: "tbl_clients", label: "Clients", email: "fld_email", name: "fld_name" };

    it("with a tick box, only ticked clients go in — whatever the mode", () => {
      expect(mayMarketTo(withTick, { fld_ok: true }, "consent")).toBe(true);
      expect(mayMarketTo(withTick, { fld_ok: false }, "consent")).toBe(false);
      expect(mayMarketTo(withTick, {}, "consent")).toBe(false);
      expect(mayMarketTo(withTick, { fld_ok: false }, "everyone")).toBe(false);
    });

    it("without a tick box, nobody goes in unless the owner chose everyone", () => {
      expect(mayMarketTo(noTick, {}, "consent")).toBe(false);
      expect(mayMarketTo(noTick, {}, "everyone")).toBe(true);
    });

    it("builds the member: subscribed only if new, first and last name", () => {
      expect(memberFor(withTick, { fld_email: " ana@example.com ", fld_name: "Ana María Lima", fld_ok: true }, "consent")).toEqual({
        member: { email_address: "ana@example.com", status_if_new: "subscribed", merge_fields: { FNAME: "Ana", LNAME: "María Lima" } },
      });
      expect(memberFor(withTick, { fld_email: "ana@example.com", fld_ok: false }, "consent")).toEqual({ skip: "no_consent" });
      expect(memberFor(noTick, { fld_email: "not an email" }, "everyone")).toEqual({ skip: "no_email" });
      expect(memberFor(noTick, { fld_name: "Ana" }, "everyone")).toEqual({ skip: "no_email" });
    });

    it("splits names", () => {
      expect(splitName("Cher")).toEqual({ FNAME: "Cher" });
      expect(splitName("  ")).toEqual({});
      expect(splitName(undefined)).toEqual({});
    });

    it("notices a client taking their yes back", () => {
      expect(withdrewConsent(withTick, { fld_ok: true }, { fld_ok: false })).toBe(true);
      expect(withdrewConsent(withTick, { fld_ok: true }, {})).toBe(true);
      expect(withdrewConsent(withTick, { fld_ok: false }, { fld_ok: false })).toBe(false);
      expect(withdrewConsent(withTick, null, { fld_ok: false })).toBe(false);
      expect(withdrewConsent(noTick, { fld_ok: true }, { fld_ok: false })).toBe(false);
    });
  });

  describe("sending", () => {
    const member = { email_address: "Ana@Example.com", status_if_new: "subscribed" as const, merge_fields: { FNAME: "Ana" } };

    it("PUTs the member at its hash, without forcing a status", async () => {
      const calls: { url: string; init?: RequestInit }[] = [];
      const fetcher = (async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        return json(200, {});
      }) as typeof fetch;
      await upsertMember("tok", "https://us21.api.mailchimp.com", "list1", member, fetcher);
      expect(calls[0].url).toBe(`https://us21.api.mailchimp.com/3.0/lists/list1/members/${subscriberHash("ana@example.com")}`);
      expect(calls[0].init?.method).toBe("PUT");
      const body = JSON.parse(String(calls[0].init?.body));
      expect(body.status).toBeUndefined();
      expect(body.status_if_new).toBe("subscribed");
    });

    it("leaves people Mailchimp won't take back alone, and reports other errors", async () => {
      const forgotten = (async () => json(400, { title: "Forgotten Email Not Subscribed", detail: "ana@example.com was permanently deleted and cannot be re-imported." })) as unknown as typeof fetch;
      await expect(upsertMember("t", "https://us21.api.mailchimp.com", "l", member, forgotten)).resolves.toBeUndefined();
      const bad = (async () => json(400, { title: "Invalid Resource", detail: "Your merge fields were invalid." })) as unknown as typeof fetch;
      await expect(upsertMember("t", "https://us21.api.mailchimp.com", "l", member, bad)).rejects.toThrow(/merge fields/);
    });

    it("sends many, counts them and collects distinct errors; removed access stops it", async () => {
      let n = 0;
      const some = (async () => (++n % 3 === 0 ? json(400, { detail: "Nope" }) : json(200, {}))) as unknown as typeof fetch;
      const members = Array.from({ length: 9 }, (_, i) => ({ ...member, email_address: `c${i}@example.com` }));
      const r = await upsertMembers("t", "https://us21.api.mailchimp.com", "l", members, { fetcher: some });
      expect(r.sent).toBe(6);
      expect(r.errors).toHaveLength(3);
      const revoked = (async () => json(401, {})) as unknown as typeof fetch;
      await expect(upsertMembers("t", "https://us21.api.mailchimp.com", "l", members, { fetcher: revoked })).rejects.toMatchObject({ revoked: true });
    });
  });
});
