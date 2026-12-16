"use server";

import { Blueprint } from "@/schema/blueprint";
import { cleanImages, runConfirmedAction, runOwnerTurn, withoutImages, type Message } from "@/agent/ownerAgent";
import { memoryBackend } from "@/agent/memoryBackend";
import { hasModelCredentials, MISSING_KEY_TEXT } from "@/agent/chatFlow";
import type { AgentResponse, PendingAction } from "@/agent/types";
import { currentDemo } from "@/demo/current";
import { isAiModel } from "@/agent/models";
import { publicAiLeft, recordPublicAi, visitorKey } from "@/server/publicAi";
import { messageForOwner } from "@/agent/aiErrors";
import { alertPlatformAdmins } from "@/server/platformAlerts";

/**
 * Demo chat: the browser keeps the conversation, pending actions and blueprint (nothing is
 * stored). Each call rebuilds an in-memory business from the browser's blueprint + sample data.
 */

export type DemoChatResult =
  | { ok: true; response: AgentResponse; history: Message[]; pending: PendingAction[]; blueprint: Blueprint }
  | { ok: false; error: string; retry?: boolean };

const MAX_DEMO_HISTORY = 40;

const DEMO_LIMIT_TEXT =
  "That’s all the assistant can do in the demo for today. Create your own app to keep going — it’s built from your own words and comes with free AI building.";

/** The demo runs on the cheaper model unless ONE_DEMO_AI_MODEL names another. */
const demoModel = () => {
  const m = process.env.ONE_DEMO_AI_MODEL?.trim();
  return isAiModel(m) ? m : "claude-sonnet-5-5";
};

export async function sendDemoMessage(blueprint: unknown, history: Message[], text: string, pageId?: string, rawImages?: unknown): Promise<DemoChatResult> {
  const bp = Blueprint.safeParse(blueprint);
  if (!bp.success) return { ok: false, error: "The demo got out of sync. Reload the page." };
  const images = cleanImages(rawImages);
  const message = text.trim().slice(0, 2000) || (images.length ? "Here’s a design — make the app look like this." : "");
  if (!message) return { ok: false, error: "Type a message first." };
  if (!hasModelCredentials()) {
    return { ok: true, response: { text: MISSING_KEY_TEXT, changed: false }, history, pending: [], blueprint: bp.data };
  }
  try {
    // Anyone can use the demo without signing in: a small daily budget per visitor and for
    // everyone together, on the cheaper model.
    const visitor = await visitorKey();
    const left = await publicAiLeft("demo", visitor);
    if (left < 0.05) return { ok: true, response: { text: DEMO_LIMIT_TEXT, changed: false, allowanceUsed: true }, history, pending: [], blueprint: bp.data };
    const { backend, state } = memoryBackend({ blueprint: bp.data, records: (await currentDemo()).records });
    const turn = await runOwnerTurn({ backend, history: Array.isArray(history) && history.length <= MAX_DEMO_HISTORY ? history : [], message, pageId, images, modelId: demoModel(), spendLimitUsd: left });
    await recordPublicAi("demo", visitor, turn.usage.costUsd);
    await alertPlatformAdmins(turn.problem ?? null, "demo chat");
    if (turn.response.allowanceUsed) turn.response.text = DEMO_LIMIT_TEXT;
    return { ok: true, response: turn.response, history: withoutImages(turn.history), pending: turn.pending, blueprint: state.blueprint };
  } catch (e) {
    console.error(e);
    const { problem } = messageForOwner(e);
    await alertPlatformAdmins(problem, "demo chat");
    return { ok: false, error: problem?.text ?? "The assistant couldn’t answer just now.", ...(problem?.retry ? { retry: true } : {}) };
  }
}

export async function confirmDemoActions(blueprint: unknown, actions: PendingAction[]): Promise<{ ok: true; blueprint: Blueprint; notes: string[] } | { ok: false; error: string }> {
  const bp = Blueprint.safeParse(blueprint);
  if (!bp.success) return { ok: false, error: "The demo got out of sync. Reload the page." };
  const { backend, state } = memoryBackend({ blueprint: bp.data, records: (await currentDemo()).records });
  const notes: string[] = [];
  for (const a of actions.slice(0, 10)) notes.push((await runConfirmedAction(backend, a)).note);
  return { ok: true, blueprint: state.blueprint, notes };
}
