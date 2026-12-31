import { googleBusy } from "./googleCalendar";
import { toolGroupsFor } from "@/modules/registry";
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
import { createRecord, deleteRecord, getRecord, listRecords, updateRecord } from "./records";
import { functionsAvailable, runFunction } from "./functions";
import { getClaims } from "@/lib/auth";
import { youtubeConfigured } from "@/integrations/youtube";
import { cancelPost, checkVideoLink, getComment, hideComment, listComments, listPosts, markCommentsDone, queueVideo, queueVideoLink, replyComment, youtubeStats, youtubeStatus } from "./youtube";

const youtubeStatsOrNull = (db: SupabaseClient, businessId: string, days: number) => youtubeStats(db, businessId, days).catch(() => null);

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
export function supabaseOwnerBackend(supabase: SupabaseClient, businessId: string, opts: { verifiedManager?: boolean; origin?: string } = {}): OwnerBackend {
  const manager = () => (opts.verifiedManager ? Promise.resolve() : requireManager(supabase, businessId));
  return {
    blueprint: () => getCurrentBlueprint(supabase, businessId),
    // The module's tool groups, plus YouTube's for any business with a channel connected.
    toolGroups: async () => {
      const bp = await getCurrentBlueprint(supabase, businessId);
      const { count } = youtubeConfigured()
        ? await tenantDb(businessId).from("social_connections").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("platform", "youtube")
        : { count: 0 };
      return toolGroupsFor(bp, { youtube: (count ?? 0) > 0 });
    },
    // Calendar connections are server-only data: read with the service role, for this business only.
    externalBusy: (people, from, to) => googleBusy(tenantDb(businessId), businessId)(people, from, to),
    reportProblem: async (problem) => {
      const { fileAssistantReport } = await import("./bugReports");
      const bp = await getCurrentBlueprint(supabase, businessId);
      await fileAssistantReport({ id: businessId, name: bp.business.name }, problem);
    },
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
      // `origin` keeps links on the address in use (staging, live); the editor link opens the page in Tailor Waves.
      const urls = await siteUrlsFor(supabase, businessId, opts.origin);
      const app = (opts.origin ?? process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
      return urls ? { ...urls, ...(app ? { edit: (pageId: string) => `${app}/b/${businessId}/website?page=${encodeURIComponent(pageId)}` } : {}) } : null;
    },
    siteActivity: async (days) => {
      await manager();
      const { siteClicks, siteStats } = await import("./siteStats");
      const [stats, clicks] = await Promise.all([siteStats(supabase, businessId, days), siteClicks(supabase, businessId, days)]);
      return { stats, clicks };
    },
    oldWebsite: {
      read: async (page) => {
        await manager();
        const bp = await getCurrentBlueprint(supabase, businessId);
        const { loadImport } = await import("./websiteImport");
        const site = bp.business.website || (await loadImport(supabase, businessId).catch(() => null))?.imported.url;
        if (!site) return { error: "No website address is saved for the business (Settings › Business, or the website setup)." };
        const { readOldSitePage } = await import("./siteImport");
        return readOldSitePage(site, page);
      },
      copyPictures: async (urls) => {
        await manager();
        const { copySitePhotos } = await import("./siteImport");
        const list = [...new Set(urls.filter((u) => /^https?:\/\//i.test(u)))].slice(0, 12);
        const copied = await copySitePhotos(supabase, businessId, list);
        return list.map((url, i) => ({ url, file: copied[i] ? { path: copied[i]!.path, name: copied[i]!.name } : null }));
      },
    },
    files: {
      uploadPictures: async (items) => {
        await manager();
        const { storePictures } = await import("./pictureUploads");
        return storePictures(supabase, businessId, items);
      },
      uploadLink: async (input) => {
        await manager();
        const { createUploadLink } = await import("./uploadLinks");
        return createUploadLink(supabase, businessId, input);
      },
      uploaded: async (path) => {
        await manager();
        const { readUploaded } = await import("./uploadLinks");
        return readUploaded(supabase, businessId, path);
      },
      discard: async (path) => {
        await manager();
        const { discardUploaded } = await import("./uploadLinks");
        return discardUploaded(supabase, businessId, path);
      },
      toWebsite: async (paths) => {
        await manager();
        const { FILES_BUCKET, filePathFor, isBusinessFilePath, isImageFile } = await import("@/lib/files");
        const out: ({ path: string; name: string } | null)[] = [];
        for (const from of paths.slice(0, 40)) {
          if (!isBusinessFilePath(businessId, from) || !isImageFile({ name: from })) {
            out.push(null);
            continue;
          }
          const name = from.split("/").pop() ?? "photo";
          if (from.split("/")[1] === "site") {
            out.push({ path: from, name });
            continue;
          }
          const to = filePathFor(businessId, "site", name);
          const { error } = await supabase.storage.from(FILES_BUCKET).copy(from, to);
          out.push(error ? null : { path: to, name });
        }
        return out;
      },
    },
    readPlate: async (tableId, path) => {
      await manager();
      const { FILES_BUCKET, isBusinessFilePath } = await import("@/lib/files");
      if (!isBusinessFilePath(businessId, path)) throw new Error("That picture isn't one of this business's files.");
      const { data, error } = await supabase.storage.from(FILES_BUCKET).download(path);
      if (error || !data) throw new Error("That picture couldn't be read.");
      const bytes = new Uint8Array(await data.arrayBuffer());
      const { pictureType } = await import("@/lib/pictures");
      const mime = pictureType(bytes);
      if (!mime || !["image/jpeg", "image/png", "image/webp"].includes(mime)) throw new Error("Only a JPEG, PNG or WebP photo can be read as a plate.");
      if (bytes.length > 3_500_000) throw new Error("That photo is too large to read as a plate (over 3.5 MB). Send a smaller one, or type the number.");
      const { scanPlate } = await import("./plateScan");
      return scanPlate(supabase, businessId, await getCurrentBlueprint(supabase, businessId), tableId, { data: Buffer.from(bytes).toString("base64"), mime });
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
      const app = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
      return connectionsFrom({ stripe: stripeConfigured(), twilio: whatsappConfigured() }, account, line, app ? `${app}/b/${businessId}/settings/connections` : undefined);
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
    documents: {
      // Imported here: documents.ts imports this file. `origin` keeps links on the address in use (staging, live).
      links: async (t, id) => (await import("./documents")).documentLinks(supabase, businessId, t, id, opts.origin),
      emailPreview: async (t, id) => (await import("./documents")).documentEmailPreview(supabase, businessId, t, id, opts.origin),
      send: async (t, id) => {
        await manager();
        return (await import("./documents")).sendDocument(supabase, businessId, t, id, { base: opts.origin });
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
    youtube: youtubeConfigured()
      ? {
          // Channel data is server-only: owners and admins, through the service role for this business.
          async overview(days) {
            await manager();
            const db = tenantDb(businessId);
            const [status, stats, posts] = await Promise.all([youtubeStatus(db, businessId), youtubeStatsOrNull(db, businessId, days), listPosts(db, businessId, 10)]);
            if (!status) return { connected: false, note: "YouTube isn’t connected. The owner connects the channel in Settings › Integrations › YouTube." };
            return { connected: true, status, stats, uploads: posts };
          },
          async comments(q) {
            await manager();
            return listComments(tenantDb(businessId), businessId, q);
          },
          async comment(id) {
            await manager();
            return getComment(tenantDb(businessId), businessId, id);
          },
          async reply(commentId, text) {
            await manager();
            return replyComment(tenantDb(businessId), businessId, commentId, text);
          },
          async hide(commentId) {
            await manager();
            await hideComment(tenantDb(businessId), businessId, commentId);
          },
          async markDone(ids) {
            await manager();
            return markCommentsDone(tenantDb(businessId), businessId, ids);
          },
          async queueVideo(input) {
            await manager();
            const { data: claims } = await getClaims();
            return queueVideo(tenantDb(businessId), businessId, { ...input, userId: (claims?.claims.sub as string | undefined) ?? null });
          },
          async queueVideoLink(input) {
            await manager();
            const { data: claims } = await getClaims();
            return queueVideoLink(tenantDb(businessId), businessId, { ...input, userId: (claims?.claims.sub as string | undefined) ?? null });
          },
          async checkVideoLink(url) {
            await manager();
            const v = await checkVideoLink(url);
            return { name: v.name, size: v.size, sizeText: v.sizeText };
          },
          async cancelUpload(postId) {
            await manager();
            return cancelPost(tenantDb(businessId), postId);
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
