import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Message, TurnUsage } from "@/agent/ownerAgent";
import type { PendingAction } from "@/agent/types";
import { freeAiAllowanceUsd, lowAllowanceNotice } from "@/agent/models";
import { aiAllowance } from "@/billing/allowance";
import { costOf, shopPrice } from "@/billing/markup";
import { aiMarkup } from "./aiMarkup";
import { getEntitlements } from "./billing";
import { chatTitle, MAX_TRANSCRIPT_ITEMS, type ChatItem } from "@/agent/transcript";
import { anthropicModel, type ModelCall } from "@/agent/ownerAgent";
import { carriedHistory, chatNotes, mustStartOver } from "@/agent/longChat";

/** Storage for the owner's conversation and pending confirmations (RLS: own rows only). */

/**
 * Logs what a turn cost. Never fails the turn. Owner turns are logged as the signed-in user (the
 * column default); pass `userId: null` for turns no user made (customer agent, service role).
 */
export async function logUsage(supabase: SupabaseClient, businessId: string, u: TurnUsage, opts: { userId?: null } = {}) {
  if (!u.requests) return;
  const { error } = await supabase.from("ai_usage").insert({
    business_id: businessId,
    ...("userId" in opts ? { user_id: null } : {}),
    model: u.model,
    requests: u.requests,
    input_tokens: u.inputTokens,
    output_tokens: u.outputTokens,
    cache_read_tokens: u.cacheReadTokens,
    cache_write_tokens: u.cacheWriteTokens,
    cost_usd: Number(u.costUsd.toFixed(6)),
    fallback_requests: u.fallbackRequests ?? 0,
  });
  if (error) console.error("ai usage not logged:", error.message);
  console.info(`ai turn ${u.model}: ${u.requests} calls, input ${u.inputTokens}, cache read ${u.cacheReadTokens}, cache write ${u.cacheWriteTokens}, output ${u.outputTokens}${u.fallbackRequests ? `, ${u.fallbackRequests} answered by a fallback model` : ""}, about ${u.costUsd.toFixed(3)} USD`);
}

/**
 * Estimated assistant spend this calendar month (UTC), with the part spent answering customers
 * (rows with no user: the customer agent).
 */
export async function usageThisMonth(supabase: SupabaseClient, businessId: string) {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const { data } = await supabase.from("ai_usage").select("cost_usd, user_id").eq("business_id", businessId).gte("created_at", start.toISOString()).limit(10000);
  return (data ?? []).reduce(
    (a, r) => {
      const cost = Number(r.cost_usd);
      const customer = r.user_id === null;
      return { cost: a.cost + cost, turns: a.turns + 1, customerCost: a.customerCost + (customer ? cost : 0), customerTurns: a.customerTurns + (customer ? 1 : 0) };
    },
    { cost: 0, turns: 0, customerCost: 0, customerTurns: 0 },
  );
}

/**
 * Warns the owner (once per allowance total) when AI credit is running low. `admin` is a
 * service-role client: only the server writes notifications. Never fails the turn.
 */
export async function warnIfAllowanceLow(admin: SupabaseClient, businessId: string, allowance: { total: number; left: number; markup?: number }) {
  // The owner reads amounts at the shop's price (cost × markup).
  const m = allowance.markup ?? 1;
  const notice = lowAllowanceNotice({ total: shopPrice(allowance.total, m), left: shopPrice(allowance.left, m) });
  if (!notice) return;
  const { error } = await admin
    .from("notifications")
    .upsert({ business_id: businessId, key: notice.key, message: notice.message, link: { page: "settings" } }, { onConflict: "business_id,key", ignoreDuplicates: true });
  if (error) console.error("low AI credit warning not saved:", error.message);
}

/**
 * What the business may still spend on the assistant, in AI cost (USD): the plan's included amount
 * plus credits bought or granted, minus everything spent so far. Usage rows can't be deleted from
 * the app. The plan's amount is at the shop's price, so it buys amount ÷ markup of AI cost; `shown`
 * is the same allowance at the shop's price, for anything the owner reads.
 */
export async function aiAllowanceLeft(supabase: SupabaseClient, businessId: string) {
  const [spent, credits, plan, markup] = await Promise.all([
    supabase.from("ai_usage").select("cost_usd, created_at").eq("business_id", businessId).limit(100000),
    supabase.from("ai_credits").select("amount_usd").eq("business_id", businessId).limit(10000),
    getEntitlements(businessId),
    aiMarkup(businessId),
  ]);
  if (spent.error) throw new Error(`Couldn’t check AI usage: ${spent.error.message}`);
  const usage = (spent.data ?? []).map((r) => ({ at: r.created_at as string, cost: Number(r.cost_usd ?? 0) }));
  const credit = (credits.data ?? []).reduce((a, r) => a + Number(r.amount_usd ?? 0), 0);
  const a = aiAllowance({ usage, credits: credit, monthly: plan.aiMonthlyUsd === null ? null : costOf(plan.aiMonthlyUsd, markup), legacyFree: costOf(freeAiAllowanceUsd(), markup) });
  // The same sums at the shop's price, worked out in its dollars so nothing is off by a cent.
  const shown = aiAllowance({ usage: usage.map((u) => ({ ...u, cost: u.cost * markup })), credits: credit * markup, monthly: plan.aiMonthlyUsd, legacyFree: freeAiAllowanceUsd() });
  return { ...a, markup, shown };
}

/** A chat in the owner's list: newest first. */
export interface ChatSummary {
  id: string;
  title: string;
  updatedAt: string;
}

const MAX_CHATS_LISTED = 50;

export async function listConversations(supabase: SupabaseClient, businessId: string, userId: string): Promise<ChatSummary[]> {
  const { data, error } = await supabase
    .from("owner_conversations")
    .select("id, title, updated_at")
    .eq("business_id", businessId)
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(MAX_CHATS_LISTED);
  if (error) throw new Error(`Could not load chats: ${error.message}`);
  return (data ?? []).map((r) => ({ id: r.id as string, title: (r.title as string | null) || "Chat", updatedAt: r.updated_at as string }));
}

/** One chat (by id), or the most recent one when no id is given. `id` is null when there's none yet. */
export async function loadConversation(supabase: SupabaseClient, businessId: string, userId: string, id?: string | null) {
  let q = supabase.from("owner_conversations").select("id, title, history, transcript").eq("business_id", businessId).eq("user_id", userId);
  q = id ? q.eq("id", id) : q.order("updated_at", { ascending: false }).limit(1);
  const { data, error } = await q.maybeSingle();
  if (error) throw new Error(`Could not load chat: ${error.message}`);
  if (id && !data) throw new Error("That chat doesn’t exist anymore.");
  return {
    id: (data?.id as string | undefined) ?? null,
    title: (data?.title as string | null | undefined) ?? null,
    history: (data?.history ?? []) as Message[],
    transcript: (data?.transcript ?? []) as ChatItem[],
  };
}

/**
 * Saves a chat; a new one (id null) is created, titled after the owner's first message (or `title`).
 * Returns its id.
 */
export async function saveConversation(
  supabase: SupabaseClient,
  businessId: string,
  userId: string,
  id: string | null,
  history: Message[],
  transcript: ChatItem[],
  title?: string,
): Promise<string> {
  const row = { history, transcript: transcript.slice(-MAX_TRANSCRIPT_ITEMS), updated_at: new Date().toISOString() };
  if (id) {
    const { error } = await supabase.from("owner_conversations").update(row).eq("id", id).eq("business_id", businessId).eq("user_id", userId);
    if (error) throw new Error(`Could not save chat: ${error.message}`);
    return id;
  }
  const { data, error } = await supabase
    .from("owner_conversations")
    .insert({ business_id: businessId, user_id: userId, title: title || chatTitle(transcript), ...row })
    .select("id")
    .single();
  if (error) throw new Error(`Could not save chat: ${error.message}`);
  return data.id as string;
}

export async function renameConversation(supabase: SupabaseClient, businessId: string, userId: string, id: string, title: string) {
  const clean = title.replace(/\s+/g, " ").trim().slice(0, 80);
  if (!clean) throw new Error("Give the chat a name.");
  const { error } = await supabase.from("owner_conversations").update({ title: clean }).eq("id", id).eq("business_id", businessId).eq("user_id", userId);
  if (error) throw new Error(`Could not rename chat: ${error.message}`);
}

export async function deleteConversation(supabase: SupabaseClient, businessId: string, userId: string, id: string) {
  const { error } = await supabase.from("owner_conversations").delete().eq("id", id).eq("business_id", businessId).eq("user_id", userId);
  if (error) throw new Error(`Could not delete chat: ${error.message}`);
}

/** Least AI allowance (USD) left for writing a long chat's notes (they cost about a cent). */
const NOTES_MIN_ALLOWANCE = 0.05;

/**
 * Short notes of a chat for a fresh one to start from (agent/longChat.ts). What they cost is logged.
 * null when there's nothing to sum up, the allowance is too low, or the model failed (never throws:
 * the owner still gets the fresh chat).
 */
export async function notesForFreshChat(
  supabase: SupabaseClient,
  businessId: string,
  history: Message[],
  title: string,
  allowanceLeft: number,
  model: ModelCall = anthropicModel(),
): Promise<string | null> {
  if (allowanceLeft < NOTES_MIN_ALLOWANCE || !history.length) return null;
  try {
    const { notes, usage } = await chatNotes({ history, title, model });
    await logUsage(supabase, businessId, usage);
    return notes;
  } catch (e) {
    console.error("long chat notes not written:", e instanceof Error ? e.message.slice(0, 300) : e);
    return null;
  }
}

/**
 * History the next turn starts from. The model history is only ever appended to (edits would
 * break preserved thinking); when it gets too long, the next turn starts a fresh one from short
 * notes of the chat so far (from nothing when the notes can't be written).
 */
export async function historyForNextTurn(
  supabase: SupabaseClient,
  businessId: string,
  history: Message[],
  title: string,
  allowanceLeft: number,
  model?: ModelCall,
): Promise<Message[]> {
  if (!mustStartOver(history)) return history;
  const notes = await notesForFreshChat(supabase, businessId, history, title, allowanceLeft, model);
  return notes ? carriedHistory(title, notes) : [];
}

export async function savePending(supabase: SupabaseClient, businessId: string, actions: PendingAction[]) {
  if (!actions.length) return;
  const { error } = await supabase
    .from("agent_pending_actions")
    .insert(actions.map((a) => ({ id: a.id, business_id: businessId, tool: a.tool, input: a.input, items: a.items })));
  if (error) throw new Error(`Could not save confirmation: ${error.message}`);
}

export async function loadPending(supabase: SupabaseClient, businessId: string, ids: string[]): Promise<PendingAction[]> {
  const { data, error } = await supabase
    .from("agent_pending_actions")
    .select("id, tool, input, items")
    .eq("business_id", businessId)
    .eq("status", "pending")
    .in("id", ids);
  if (error) throw new Error(`Could not load confirmation: ${error.message}`);
  return (data ?? []) as PendingAction[];
}

export async function resolvePending(supabase: SupabaseClient, ids: string[], status: "confirmed" | "cancelled" | "failed") {
  if (!ids.length) return;
  const { error } = await supabase
    .from("agent_pending_actions")
    .update({ status, resolved_at: new Date().toISOString() })
    .in("id", ids)
    .eq("status", "pending");
  if (error) throw new Error(`Could not update confirmation: ${error.message}`);
}
