"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { cleanImages, imageExtension, runConfirmedAction, runOwnerTurn, withoutImages, type ChatImage, type SavedImage } from "@/agent/ownerAgent";
import { FILES_BUCKET, filePathFor } from "@/lib/files";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasModelCredentials, markResolved, MISSING_KEY_TEXT, newItem, withNote } from "@/agent/chatFlow";
import type { ChatItem } from "@/agent/transcript";
import { supabaseOwnerBackend } from "@/server/ownerBackend";
import { requestOrigin } from "@/server/requestOrigin";
import { ALLOWANCE_USED_TEXT, modelForTurn } from "@/agent/models";
import { aiAllowanceLeft, warnIfAllowanceLow, historyForNextTurn, notesForFreshChat, loadConversation, logUsage, loadPending, resolvePending, savePending, saveConversation, listConversations, deleteConversation, renameConversation, type ChatSummary } from "@/server/ownerChat";
import { undoBlueprintChange } from "./actions";
import { getClaims } from "@/lib/auth";
import { tenantDb } from "@/lib/supabase/tenant";
import { messageForOwner } from "@/agent/aiErrors";
import { alertPlatformAdmins } from "@/server/platformAlerts";
import { readSiteSetup } from "@/engine/siteSetupState";
import { carriedHistory, carriedText, continuedTitle, isLongChat } from "@/agent/longChat";
import { chatTitle } from "@/agent/transcript";

/** Chat panel server actions for a real business. The caller is the signed-in user (RLS). */

/** `chatId`: the chat this happened in (a new chat gets its id with its first message). */
/** On failure, `retry`: sending the same message again can work (it wasn't saved, so nothing repeats). */
/** `title`: the chat's saved name, where the transcript alone can't give it (an opened or carried-over chat). */
export type ChatResult = { ok: true; chatId: string | null; transcript: ChatItem[]; changed: boolean; title?: string | null } | { ok: false; error: string; retry?: boolean };

async function session(businessId: string) {
  const supabase = await createClient({ source: "ai" });
  const { data } = await getClaims();
  const userId = data?.claims.sub as string | undefined;
  if (!userId) throw new Error("Please sign in again.");
  // The assistant has the owner's full tool set: owners and admins only (staff can't save its
  // chats either — RLS on owner_conversations).
  const { data: m } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId).maybeSingle();
  if (!m || !["owner", "admin"].includes(m.role as string)) throw new Error("Only owners and admins can use the assistant.");
  return { supabase, userId, backend: supabaseOwnerBackend(supabase, businessId, { origin: await requestOrigin() }) };
}

/**
 * A failed action: the owner sees a plain message, never the AI provider's raw error. Problems on
 * Tailor Waves' side (our provider account out of credit, or its key refused) alert the platform
 * admins, and read as ours to fix, not the shop's.
 */
const fail = async (e: unknown): Promise<{ ok: false; error: string; retry?: boolean }> => {
  console.error(e);
  const { text, problem } = messageForOwner(e);
  await alertPlatformAdmins(problem, "owner chat");
  return { ok: false, error: text, ...(problem?.retry ? { retry: true } : {}) };
};

/**
 * Saves the images attached to a chat message in the business's storage folder, so the assistant
 * can put them on the website or a record. Storage policies check membership; a failed save is null.
 */
async function saveChatImages(supabase: SupabaseClient, businessId: string, images: ChatImage[]): Promise<(SavedImage | null)[]> {
  return Promise.all(
    images.map(async (im, i) => {
      const name = `photo-${i + 1}.${imageExtension(im.mediaType)}`;
      const path = filePathFor(businessId, "chat", name);
      const bytes = Buffer.from(im.data, "base64");
      const { error } = await supabase.storage.from(FILES_BUCKET).upload(path, bytes, { contentType: im.mediaType });
      if (error) {
        console.error("chat image upload:", error.message);
        return null;
      }
      return { path, name, mime: im.mediaType, size: bytes.length };
    }),
  );
}

/**
 * `rawSetup`: the website setup the owner has open (Website › Make your website), so the assistant
 * works on it; checked here, and left out when it doesn't fit.
 */
export async function sendOwnerMessage(businessId: string, chatId: string | null, pageId: string | undefined, text: string, rawImages?: unknown, shown?: string, rawSetup?: unknown): Promise<ChatResult> {
  const images = cleanImages(rawImages);
  const siteSetup = readSiteSetup(rawSetup);
  const message = text.trim().slice(0, 20_000) || (images.length ? "Here’s a design — make the app look like this." : "");
  if (!message) return { ok: false, error: "Type a message first." };
  try {
    const { supabase, userId, backend } = await session(businessId);
    const convo = chatId ? await loadConversation(supabase, businessId, userId, chatId) : { id: null, title: null, history: [], transcript: [] as ChatItem[] };
    // `shown`: what the chat displays for this message (e.g. "Checking how it looks…" for the self-check).
    const display = shown ? shown.slice(0, 200) : images.length ? `${message}\n[${images.length} image${images.length > 1 ? "s" : ""} attached]` : message;
    const transcript = [...convo.transcript, newItem("owner", display)];
    if (!hasModelCredentials()) {
      transcript.push(newItem("assistant", MISSING_KEY_TEXT));
      const id = await saveConversation(supabase, businessId, userId, convo.id, convo.history, transcript);
      return { ok: true, chatId: id, transcript, changed: false };
    }
    // Each business gets a free AI allowance (enough to build its app); past it, the assistant stops.
    const allowance = await aiAllowanceLeft(supabase, businessId);
    if (allowance.left < 0.05) {
      transcript.push(newItem("assistant", ALLOWANCE_USED_TEXT, { response: { text: ALLOWANCE_USED_TEXT, changed: false, allowanceUsed: true, allowance: { used: allowance.shown.used, total: allowance.shown.total } } }));
      const id = await saveConversation(supabase, businessId, userId, convo.id, convo.history, transcript);
      return { ok: true, chatId: id, transcript, changed: false };
    }
    const { data: biz } = await supabase.from("businesses").select("ai_model, created_at").eq("id", businessId).maybeSingle();
    const imageFiles = images.length ? await saveChatImages(supabase, businessId, images) : undefined;
    // A chat past the hard limit carries on from short notes of itself (agent/longChat.ts).
    const title = convo.title || chatTitle(convo.transcript);
    const history = await historyForNextTurn(supabase, businessId, convo.history, title, allowance.left);
    const turn = await runOwnerTurn({ backend, history, message, pageId, images, imageFiles, ...(siteSetup ? { siteSetup } : {}), modelId: modelForTurn(biz?.ai_model, biz?.created_at), spendLimitUsd: allowance.left });
    await logUsage(supabase, businessId, turn.usage);
    // Stopped partway on a problem on our side: the admins hear about it (never fails the turn).
    await alertPlatformAdmins(turn.problem ?? null, "owner chat");
    // Web search refused by our provider account: the turn went on without it, and the admins hear why.
    await alertPlatformAdmins(turn.webSearchOff ?? null, "owner chat web search");
    if (turn.response.allowanceUsed) turn.response.allowance = { used: Math.round((allowance.shown.used + turn.usage.costUsd * allowance.markup) * 100) / 100, total: allowance.shown.total };
    // Notifications are written by the server only (service role).
    await Promise.resolve()
      .then(() => warnIfAllowanceLow(tenantDb(businessId), businessId, { total: allowance.total, left: allowance.left - turn.usage.costUsd, markup: allowance.markup }))
      .catch((e) => console.error("low AI credit warning:", e));
    await savePending(supabase, businessId, turn.pending);
    const saved = withoutImages(turn.history);
    // Long enough that a fresh chat would be cheaper and clearer: the chat offers one.
    if (isLongChat(saved)) turn.response.longChat = true;
    transcript.push(newItem("assistant", turn.response.text, { response: turn.response }));
    const id = await saveConversation(supabase, businessId, userId, convo.id, saved, transcript);
    if (turn.response.changed) revalidatePath(`/b/${businessId}`, "layout");
    return { ok: true, chatId: id, transcript, changed: turn.response.changed };
  } catch (e) {
    return await fail(e);
  }
}

/** Confirm or cancel the risky actions attached to a chat message. Runs them in code, not via the model. */
export async function resolveConfirmation(businessId: string, chatId: string, itemId: string, decision: "confirm" | "cancel"): Promise<ChatResult> {
  try {
    const { supabase, userId, backend } = await session(businessId);
    const convo = await loadConversation(supabase, businessId, userId, chatId);
    const item = convo.transcript.find((i) => i.id === itemId);
    const ids = item?.response?.confirm?.actionIds ?? [];
    if (!item || item.resolved || !ids.length) return { ok: false, error: "This was already handled." };

    const actions = await loadPending(supabase, businessId, ids);
    let history = convo.history;
    let changed = false;
    let failed = false;
    const reports: string[] = [];
    if (decision === "cancel") {
      await resolvePending(supabase, ids, "cancelled");
      history = withNote(history, `[The owner cancelled: ${item.response!.confirm!.items.join("; ")}]`);
    } else {
      const notes: string[] = [];
      for (const a of actions) {
        const r = await runConfirmedAction(backend, a);
        changed ||= !!r.effects.changed;
        failed ||= !r.ok;
        notes.push(r.note);
        if (r.report) reports.push(r.report);
        await resolvePending(supabase, [a.id], r.note.includes("failed") ? "failed" : "confirmed");
      }
      history = withNote(history, notes.join("\n"));
    }
    const resolved = decision === "cancel" ? "cancelled" : failed ? "failed" : "confirmed";
    // Results worth showing (e.g. a test run's output) appear as an assistant message.
    const transcript = [
      ...markResolved(convo.transcript, itemId, resolved),
      ...reports.map((text) => ({ id: crypto.randomUUID(), role: "assistant" as const, text, at: new Date().toISOString() })),
    ];
    await saveConversation(supabase, businessId, userId, chatId, history, transcript);
    if (changed) revalidatePath(`/b/${businessId}`, "layout");
    return { ok: true, chatId, transcript, changed };
  } catch (e) {
    return await fail(e);
  }
}

/** Keep or Undo a setup change the assistant made. */
export async function resolvePreview(businessId: string, chatId: string, itemId: string, decision: "keep" | "undo"): Promise<ChatResult> {
  try {
    const { supabase, userId } = await session(businessId);
    const convo = await loadConversation(supabase, businessId, userId, chatId);
    const item = convo.transcript.find((i) => i.id === itemId);
    const undo = item?.response?.preview?.undo;
    if (!item || item.resolved || !undo) return { ok: false, error: "This was already handled." };
    let history = convo.history;
    if (decision === "undo") {
      if (!("historyId" in undo)) return { ok: false, error: "This change can’t be undone here." };
      const r = await undoBlueprintChange(businessId, undo.historyId, true);
      if (!r.ok) return { ok: false, error: r.error };
      history = withNote(history, `[The owner undid this change: ${item.response!.preview!.summary}]`);
    }
    const transcript = markResolved(convo.transcript, itemId, decision === "undo" ? "undone" : "kept");
    await saveConversation(supabase, businessId, userId, chatId, history, transcript);
    return { ok: true, chatId, transcript, changed: decision === "undo" };
  } catch (e) {
    return await fail(e);
  }
}

/**
 * Carries a long chat on in a fresh one: short notes of it (written by the cheapest model, about a
 * cent) start the new chat's history and are its first message. The old chat stays in the list.
 */
export async function continueInFreshChat(businessId: string, chatId: string): Promise<ChatResult> {
  try {
    const { supabase, userId } = await session(businessId);
    const convo = await loadConversation(supabase, businessId, userId, chatId);
    const from = convo.title || chatTitle(convo.transcript);
    const allowance = hasModelCredentials() ? (await aiAllowanceLeft(supabase, businessId)).left : 0;
    const notes = await notesForFreshChat(supabase, businessId, convo.history, from, allowance);
    const transcript = [newItem("assistant", carriedText(from, notes))];
    const id = await saveConversation(supabase, businessId, userId, null, notes ? carriedHistory(from, notes) : [], transcript, continuedTitle(from));
    return { ok: true, chatId: id, transcript, changed: false, title: continuedTitle(from) };
  } catch (e) {
    return await fail(e);
  }
}

/** The owner's chats, newest first. */
export async function listChats(businessId: string): Promise<{ ok: true; chats: ChatSummary[] } | { ok: false; error: string }> {
  try {
    const { supabase, userId } = await session(businessId);
    return { ok: true, chats: await listConversations(supabase, businessId, userId) };
  } catch (e) {
    return await fail(e);
  }
}

/** Opens one of the owner's chats. */
export async function openChat(businessId: string, chatId: string): Promise<ChatResult> {
  try {
    const { supabase, userId } = await session(businessId);
    const convo = await loadConversation(supabase, businessId, userId, chatId);
    return { ok: true, chatId: convo.id, transcript: convo.transcript, changed: false, title: convo.title };
  } catch (e) {
    return await fail(e);
  }
}

export async function renameChat(businessId: string, chatId: string, title: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { supabase, userId } = await session(businessId);
    await renameConversation(supabase, businessId, userId, chatId, title);
    return { ok: true };
  } catch (e) {
    return await fail(e);
  }
}

export async function deleteChat(businessId: string, chatId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { supabase, userId } = await session(businessId);
    await deleteConversation(supabase, businessId, userId, chatId);
    return { ok: true };
  } catch (e) {
    return await fail(e);
  }
}
