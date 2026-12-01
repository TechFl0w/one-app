import { googleBusy } from "./googleCalendar";
import "server-only";
import { approvedLearnings } from "./control";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OwnerBackend } from "@/agent/types";
import { ChangeSetError, previewChangeSet } from "@/engine/changeSet";
import { errorResult, okResult } from "@/engine/commit";
import { riskyOps } from "@/engine/editing";
import { commitChangeSet, getCurrentBlueprint } from "./blueprints";
import { createCheckout, cancelSubscription, refundPayment, stripeConfigured } from "./payments";
import { createAdminClient } from "@/lib/supabase/admin";
import { createRecord, deleteRecord, getRecord, listRecords, updateRecord } from "./records";
import { functionsAvailable, runFunction } from "./functions";
import { getClaims } from "@/lib/auth";

async function requireManager(supabase: SupabaseClient, businessId: string) {
  const { data: claims } = await getClaims();
  const uid = (claims?.claims.sub as string | undefined) ?? "";
  const { data } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", uid).maybeSingle();
  if (!data || !["owner", "admin"].includes(data.role)) throw new Error("Only owners and admins can do this");
}

/**
 * OwnerBackend for a real business, acting as the signed-in user (RLS applies to every call).
 * With a service-role client (customer agent, MCP), every call is still scoped by businessId and
 * `verifiedManager` says the caller's owner/admin role was already checked.
 */
export function supabaseOwnerBackend(supabase: SupabaseClient, businessId: string, opts: { verifiedManager?: boolean } = {}): OwnerBackend {
  const manager = () => (opts.verifiedManager ? Promise.resolve() : requireManager(supabase, businessId));
  return {
    blueprint: () => getCurrentBlueprint(supabase, businessId),
    // Calendar connections are server-only data: read with the service role, for this business only.
    externalBusy: (people, from, to) => googleBusy(createAdminClient(), businessId)(people, from, to),
    learnings: async () => (await approvedLearnings((await getCurrentBlueprint(supabase, businessId)).business.type)).advice,
    bookingPage: async () => {
      const bp = await getCurrentBlueprint(supabase, businessId);
      if (!bp.scheduling) return null;
      // Imported here: bookingPage.ts imports this file.
      const { ensureBookingPage, bookingPageUrl } = await import("./bookingPage");
      const page = await ensureBookingPage(supabase, businessId, bp.business.name).catch(() => null);
      return page ? { url: bookingPageUrl(page.slug), enabled: page.enabled } : null;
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
            return createCheckout(createAdminClient(), {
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
            await refundPayment(createAdminClient(), businessId, paymentId);
          },
          async cancelRecurring(paymentId) {
            await manager();
            await cancelSubscription(createAdminClient(), businessId, paymentId);
          },
        }
      : undefined,
    functions: functionsAvailable()
      ? {
          async apiKeys() {
            await manager();
            const { data } = await createAdminClient().from("business_secrets").select("name, host, header").eq("business_id", businessId).order("name");
            return data ?? [];
          },
          async test(functionId, input) {
            await manager();
            const out = await runFunction(createAdminClient(), businessId, functionId, { trigger: "test", input });
            return out.ok ? { ok: true, value: out.value, logs: out.logs } : { ok: false, error: out.error, logs: out.logs };
          },
        }
      : undefined,
    social: {
      async accounts() {
        const { listAccounts } = await import("./social");
        return (await listAccounts(createAdminClient(), businessId)).map((a) => ({ id: a.id, network: a.provider, name: a.name, handle: a.handle, ok: a.ok, error: a.error }));
      },
      async stats() {
        const { listAccounts, statsFor } = await import("./social");
        const admin = createAdminClient();
        const [accounts, stats] = await Promise.all([listAccounts(admin, businessId), statsFor(admin, businessId)]);
        return accounts.map((a) => {
          const s = stats.find((x) => x.accountId === a.id);
          return { account: a.name, network: a.provider, followers: s?.followers ?? null, followersFourWeeksAgo: s?.followersBefore ?? null, last28Days: (s?.metrics ?? []).map((m) => ({ label: m.label, value: m.value })), note: s?.note ?? null, updated: s?.fetchedAt ?? null };
        });
      },
      async post(input) {
        await manager();
        const { createPost } = await import("./social");
        const { data: claims } = await getClaims();
        const r = await createPost(createAdminClient(), businessId, (claims?.claims.sub as string | undefined) ?? null, { ...input, media: input.media });
        if (r.problems) return { problems: r.problems };
        const p = r.post!;
        return { status: p.status, results: Object.fromEntries(Object.entries(p.results).map(([id, x]) => [id, { status: x.status, url: x.url, error: x.error, note: x.note }])) };
      },
      async recentPosts(limit) {
        const { listPosts } = await import("./social");
        return (await listPosts(createAdminClient(), businessId, limit)).map((p) => ({ id: p.id, text: p.text.slice(0, 300), status: p.status, createdAt: p.createdAt, scheduledAt: p.scheduledAt, results: Object.fromEntries(Object.entries(p.results).map(([id, x]) => [id, { status: x.status, url: x.url, error: x.error }])) }));
      },
    },
    async commitChangeSet(cs, confirmed) {
      try {
        const current = await getCurrentBlueprint(supabase, businessId);
        const p = previewChangeSet(current, cs);
        if (p.ok && p.requiresConfirmation && !confirmed) {
          return errorResult(new ChangeSetError("needs_confirmation", "Needs confirmation"), riskyOps(p));
        }
        const r = await commitChangeSet(supabase, businessId, cs, { confirmed });
        return okResult(r, { historyId: r.historyId });
      } catch (e) {
        return errorResult(e);
      }
    },
  };
}
