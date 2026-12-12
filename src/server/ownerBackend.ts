import { googleBusy } from "./googleCalendar";
import "server-only";
import { approvedLearnings } from "./control";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OwnerBackend } from "@/agent/types";
import { ChangeSetError, previewChangeSet } from "@/engine/changeSet";
import { errorResult, okResult } from "@/engine/commit";
import { riskyOps } from "@/engine/editing";
import { commitChangeSet, conversionNotes, getCurrentBlueprint, loadFieldConversions } from "./blueprints";
import { createCheckout, cancelSubscription, getAccount, refundPayment, stripeConfigured } from "./payments";
import { connectionsFrom } from "@/agent/connections";
import { tenantDb } from "@/lib/supabase/tenant";
import { builtNewsFrom } from "@/engine/featureRequests";
import { createRecord, deleteRecord, getRecord, listRecords, updateRecord } from "./records";
import { functionsAvailable, runFunction } from "./functions";
import { getClaims } from "@/lib/auth";

async function requireManager(supabase: SupabaseClient, businessId: string) {
  const { data: claims } = await getClaims();
  const uid = (claims?.claims.sub as string | undefined) ?? "";
  const { data } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", uid).maybeSingle();
  if (!data || !["owner", "admin"].includes(data.role)) throw new Error("Only owners and admins can handle payments");
}

/**
 * OwnerBackend for a real business, acting as the signed-in user (RLS applies to every call).
 * With a service-role client (customer agent, MCP), every call is still scoped by businessId and
 * `verifiedManager` says the caller's owner/admin role was already checked.
 */
export function supabaseOwnerBackend(supabase: SupabaseClient, businessId: string, opts: { verifiedManager?: boolean; channel?: "chat" | "mcp" } = {}): OwnerBackend {
  const manager = () => (opts.verifiedManager ? Promise.resolve() : requireManager(supabase, businessId));
  return {
    blueprint: () => getCurrentBlueprint(supabase, businessId),
    // Calendar connections are server-only data: read with the service role, for this business only.
    externalBusy: (people, from, to) => googleBusy(tenantDb(businessId), businessId)(people, from, to),
    learnings: async () => (await approvedLearnings((await getCurrentBlueprint(supabase, businessId)).business.type)).advice,
    bookingPage: async () => {
      const bp = await getCurrentBlueprint(supabase, businessId);
      if (!bp.scheduling) return null;
      // Imported here: bookingPage.ts imports this file.
      const { ensureBookingPage, bookingPageUrl } = await import("./bookingPage");
      const page = await ensureBookingPage(supabase, businessId, bp.business.name).catch(() => null);
      return page ? { url: bookingPageUrl(page.slug), enabled: page.enabled } : null;
    },
    siteLinks: async () => {
      // Imported here: siteDomain.ts → site.ts imports this file.
      const { siteUrlsFor } = await import("./siteDomain");
      return siteUrlsFor(supabase, businessId);
    },
    siteActivity: async (days) => {
      await manager();
      const { siteClicks, siteStats } = await import("./siteStats");
      const [stats, clicks] = await Promise.all([siteStats(supabase, businessId, days), siteClicks(supabase, businessId, days)]);
      return { stats, clicks };
    },
    siteDomain: async () => {
      await manager();
      const { siteDomainState } = await import("./siteDomain");
      return siteDomainState(supabase, businessId);
    },
    connections: async () => {
      // Imported here: whatsapp.ts imports this file.
      const { getLine, whatsappConfigured } = await import("./whatsapp");
      const [account, line] = await Promise.all([getAccount(supabase, businessId).catch(() => null), getLine(supabase, businessId).catch(() => null)]);
      return connectionsFrom({ stripe: stripeConfigured(), twilio: whatsappConfigured() }, account, line);
    },
    query: (q) => listRecords(supabase, businessId, q),
    getRecord: (t, id) => getRecord(supabase, businessId, t, id),
    createRecord: (t, input) => createRecord(supabase, businessId, t, input),
    updateRecord: (t, id, input, opts) => updateRecord(supabase, businessId, t, id, input, opts),
    deleteRecord: (t, id) => deleteRecord(supabase, businessId, t, id, { confirmed: true }),
    payments: stripeConfigured()
      ? {
          // Payment rows and Stripe calls need the service role; only owners/admins get here.
          async createLink(input) {
            await manager();
            return createCheckout(tenantDb(businessId), {
              ...input,
              businessId,
              successUrl: `${(process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")}/paid`,
              cancelUrl: `${(process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")}/paid?cancelled=1`,
              customerEmail: input.email,
            });
          },
          async list(limit) {
            const { data } = await supabase.from("payments").select("id, kind, amount, currency, description, status, created_at, record_id, subscription_status, current_period_end").eq("business_id", businessId).order("created_at", { ascending: false }).limit(limit);
            return (data ?? []).map((p) => ({ ...p, amount: Number(p.amount) }));
          },
          async refund(paymentId) {
            await manager();
            await refundPayment(tenantDb(businessId), businessId, paymentId);
          },
          async cancelRecurring(paymentId) {
            await manager();
            await cancelSubscription(tenantDb(businessId), businessId, paymentId);
          },
        }
      : undefined,
    featureRequests: {
      async report(r) {
        await manager();
        const db = tenantDb(businessId);
        const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
        const { data: same } = await db.from("feature_requests").select("id").eq("business_id", businessId).ilike("topic", r.topic.replace(/[%_\\]/g, "\\$&")).in("status", ["new", "planned"]).gte("created_at", since).limit(1);
        if (same?.length) return { alreadyAsked: true };
        const { error } = await db.from("feature_requests").insert({ business_id: businessId, channel: opts.channel ?? "chat", source: r.source ?? "assistant", kind: r.kind, topic: r.topic, detail: r.detail, blocker: r.blocker ?? null });
        if (error) throw new Error(`Couldn’t pass it on: ${error.message}`);
        return { alreadyAsked: false };
      },
      async builtNews() {
        await manager();
        const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
        const { data } = await tenantDb(businessId).from("feature_requests").select("id, topic, resolution").eq("business_id", businessId).eq("status", "done").is("told_at", null).gte("decided_at", since).limit(20);
        return builtNewsFrom((data ?? []) as { id: string; topic: string; resolution: string | null }[]);
      },
      async markTold(ids) {
        if (!ids.length) return;
        await manager();
        await tenantDb(businessId).from("feature_requests").update({ told_at: new Date().toISOString() }).eq("business_id", businessId).in("id", ids).is("told_at", null);
      },
    },
    functions: functionsAvailable()
      ? {
          async apiKeys() {
            await manager();
            const { data } = await tenantDb(businessId).from("business_secrets").select("name, host, header").eq("business_id", businessId).order("name");
            return data ?? [];
          },
          async test(functionId, input) {
            await manager();
            const out = await runFunction(tenantDb(businessId), businessId, functionId, { trigger: "test", input });
            return out.ok ? { ok: true, value: out.value, logs: out.logs } : { ok: false, error: out.error, logs: out.logs };
          },
        }
      : undefined,
    async commitChangeSet(cs, confirmed) {
      try {
        const current = await getCurrentBlueprint(supabase, businessId);
        const p = previewChangeSet(current, cs);
        if (p.ok && p.requiresConfirmation && !confirmed) {
          const conv = await loadFieldConversions(supabase, businessId, current, p.blueprint);
          return errorResult(new ChangeSetError("needs_confirmation", "Needs confirmation"), [...riskyOps(p), ...conversionNotes(conv, p.blueprint)]);
        }
        const r = await commitChangeSet(supabase, businessId, cs, { confirmed });
        return okResult(r, { historyId: r.historyId });
      } catch (e) {
        return errorResult(e);
      }
    },
  };
}
