import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SiteTracking } from "@/schema/blueprint";
import { tenantDb } from "@/lib/supabase/tenant";
import {
  AD_TOKENS,
  hasAdSource,
  mayShare,
  metaEventsUrl,
  metaPayload,
  planSends,
  readVisit,
  sourceFromRow,
  sourceRow,
  TIKTOK_EVENTS_URL,
  tiktokPayload,
  type AdKind,
  type AdPlatform,
  type AdSource,
} from "@/engine/adEvents";

/**
 * Ad sources and server-side conversion events (engine/adEvents.ts). Saving never blocks or breaks
 * a lead or booking: every failure is logged and swallowed.
 */

const SEND_TIMEOUT_MS = 5_000;

/** The source a form sent (visitTags in the browser), checked. */
export const visitFrom = (get: (key: string) => unknown): AdSource => readVisit(get, Date.now(), randomUUID);

type Token = { header: string; value: string };

/** The owner's server tokens for Meta and TikTok, from Vault (only those two names, on their hosts). */
async function tokens(db: SupabaseClient, businessId: string): Promise<Partial<Record<AdPlatform, Token>>> {
  const hosts = Object.values(AD_TOKENS).map((t) => t.host);
  const { data, error } = await db.rpc("business_secret_values", { bid: businessId, p_hosts: hosts });
  if (error) throw new Error(`ad tokens: ${error.message}`);
  const out: Partial<Record<AdPlatform, Token>> = {};
  for (const [platform, t] of Object.entries(AD_TOKENS) as [AdPlatform, (typeof AD_TOKENS)[AdPlatform]][]) {
    const row = ((data ?? []) as { name: string; host: string; header: string; prefix: string; value: string }[]).find((r) => r.name === t.name && r.host === t.host);
    if (row?.value) out[platform] = { header: row.header || t.header, value: `${row.prefix ?? ""}${row.value}` };
  }
  return out;
}

async function post(url: string, token: Token, body: unknown): Promise<{ ok: boolean; status: number; error?: string }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", [token.header]: token.value },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    const text = await res.text().catch(() => "");
    let platformError: string | undefined;
    try {
      const j = JSON.parse(text) as { error?: { message?: string }; code?: number; message?: string };
      // TikTok answers 200 with a non-zero code when it refuses an event.
      if (j.error?.message) platformError = j.error.message;
      else if (typeof j.code === "number" && j.code !== 0) platformError = j.message ?? `code ${j.code}`;
    } catch {
      // Not JSON.
    }
    const ok = res.ok && !platformError;
    return { ok, status: res.status, ...(ok ? {} : { error: (platformError ?? text).slice(0, 300) }) };
  } catch (e) {
    return { ok: false, status: 0, error: e instanceof Error ? e.message.slice(0, 300) : "failed" };
  }
}

/**
 * Sends one lead or booking to Meta and TikTok (where the owner set it up and the visitor said
 * yes) and records the outcome on its ad_sources row. Platforms already sent are skipped, so a
 * repeat (a replayed Stripe webhook) sends nothing twice.
 */
export async function sendAdEvent(
  db: SupabaseClient,
  businessId: string,
  tracking: SiteTracking | undefined,
  row: { id: string; sent?: Record<string, unknown> | null },
  source: AdSource,
  kind: AdKind,
  opts: { userAgent?: string; value?: { amount: number; currency: string } } = {},
): Promise<void> {
  const sent = { ...(row.sent ?? {}) } as Record<string, unknown>;
  const done = (p: AdPlatform) => (sent[p] as { ok?: boolean } | undefined)?.ok === true;
  const now = Date.now();
  const keys = mayShare(tracking, source) && (tracking?.metaPixel || tracking?.tiktokPixel) ? await tokens(db, businessId) : {};
  const plan = planSends(tracking, source, { meta: !!keys.meta, tiktok: !!keys.tiktok }, now);
  const event = { eventTime: Math.floor(now / 1000), userAgent: opts.userAgent, value: opts.value };
  for (const p of ["meta", "tiktok"] as const) {
    if (done(p)) continue;
    const step = plan[p];
    if (!step.send) {
      sent[p] = { skipped: step.why };
      continue;
    }
    const r =
      p === "meta"
        ? await post(metaEventsUrl(tracking!.metaPixel!), keys.meta!, metaPayload(source, kind, event))
        : await post(TIKTOK_EVENTS_URL, keys.tiktok!, tiktokPayload(tracking!.tiktokPixel!, source, kind, event));
    sent[p] = { ...r, at: new Date().toISOString() };
    if (!r.ok) console.error(`ad event to ${p} (${businessId}):`, r.status, r.error);
  }
  const { error } = await db.from("ad_sources").update({ sent }).eq("id", row.id);
  if (error) console.error("ad event outcome:", error.message);
}

/**
 * Saves where a website lead or booking came from, and sends its event to the ad platforms now
 * (`send`), or later when its deposit is paid (sendPaidBookingEvent). Nothing is saved for a
 * visitor who came from no tagged link or ad.
 */
export async function recordAdSource(
  businessId: string,
  tracking: SiteTracking | undefined,
  source: AdSource,
  at: { tableId: string; recordId: string; kind: AdKind; pageId?: string },
  opts: { userAgent?: string; send: boolean; value?: { amount: number; currency: string } },
): Promise<void> {
  try {
    if (!hasAdSource(source)) return;
    const db = tenantDb(businessId, "public");
    const userAgent = mayShare(tracking, source) ? opts.userAgent : undefined;
    const { data, error } = await db
      .from("ad_sources")
      .upsert({ business_id: businessId, ...sourceRow(source, at, userAgent) }, { onConflict: "business_id,event_id", ignoreDuplicates: true })
      .select("id, sent")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data || !opts.send) return;
    await sendAdEvent(db, businessId, tracking, data, source, at.kind, { userAgent, value: opts.value });
  } catch (e) {
    console.error("ad source:", e instanceof Error ? e.message : e);
  }
}

/** A booking's deposit was paid on Stripe: its Schedule event goes to the ad platforms now, with the deposit as its value. */
export async function sendPaidBookingEvent(businessId: string, recordId: string, tracking: SiteTracking | undefined, value: { amount: number; currency: string }): Promise<void> {
  try {
    const db = tenantDb(businessId, "public");
    const { data } = await db.from("ad_sources").select("*").eq("business_id", businessId).eq("record_id", recordId).eq("kind", "booking").order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!data) return;
    await sendAdEvent(db, businessId, tracking, data, sourceFromRow(data), "booking", { userAgent: (data.user_agent as string | null) ?? undefined, value });
  } catch (e) {
    console.error("paid booking ad event:", e instanceof Error ? e.message : e);
  }
}
