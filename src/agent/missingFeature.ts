import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { FeatureRequest } from "./types";

/**
 * The safety net behind report_missing_feature: owners never have to file a feature request. When a
 * turn ends in a "can't" and the assistant didn't pass it on itself, one small model call decides
 * whether the owner hit a platform limit, and if so what to record (docs/control-center.md).
 */

/** Replies that say something isn't possible (English and Dutch). Cheap pre-filter: only these get the check. */
const LIMIT =
  /\b(can(?:no|['’])t|cannot|unable to|not (?:possible|supported|available|able to)|isn['’]t (?:possible|supported|available)|doesn['’]t (?:support|offer|have|let)|don['’]t (?:support|offer|have)|no way to|not yet|(?:no|any) (?:api|integration))\b|\b(kan (?:ik )?(?:dat |dit |het )?niet|niet mogelijk|wordt niet ondersteund|nog niet|geen (?:koppeling|integratie|api))\b/i;

export const looksLikeLimit = (reply: string) => LIMIT.test(reply);

const Verdict = z.object({
  missing: z.boolean(),
  kind: z.enum(["integration", "feature"]).optional(),
  topic: z.string().min(2).max(80).optional(),
  detail: z.string().min(1).max(600).optional(),
  blocker: z.string().max(300).optional(),
});

const SYSTEM = `You review one exchange in Tailor Waves, a no-code business app with an AI assistant that builds and runs the owner's app.
Decide whether the owner tried to do something the PLATFORM can't do yet: an outside service that can't be connected, a missing feature, building block, field type, view, automation trigger, or a platform limit.
Answer missing=false when the reply only asks a question, the assistant did it (or another way that fully works), it's a missing permission, missing data or a setting the owner can change, the request is unsafe or against the rules, or it's outside what a business app is for.
When missing=true: topic is short and generic so requests from many businesses group (the service name for integrations, e.g. "Instagram"; otherwise a 2-4 word feature name, e.g. "Recurring invoices"); detail says what the owner wanted to do; blocker says what's missing. Write in English, with no names, contact details or other personal data.`;

const TOOL: Anthropic.Beta.BetaTool = {
  name: "verdict",
  description: "Your decision.",
  input_schema: {
    type: "object",
    properties: {
      missing: { type: "boolean" },
      kind: { type: "string", enum: ["integration", "feature"] },
      topic: { type: "string" },
      detail: { type: "string" },
      blocker: { type: "string" },
    },
    required: ["missing"],
  },
};

/** Asks the model whether this exchange hit a platform limit; null when it didn't (or the answer was unusable). */
export async function detectMissingFeature(
  model: (params: Anthropic.Beta.MessageCreateParamsNonStreaming) => Promise<Anthropic.Beta.BetaMessage>,
  modelId: string,
  ownerMessage: string,
  reply: string,
): Promise<{ request: FeatureRequest | null; usage?: Anthropic.Beta.BetaUsage }> {
  const r = await model({
    model: modelId,
    max_tokens: 400,
    system: SYSTEM,
    tools: [TOOL],
    tool_choice: { type: "tool", name: "verdict" },
    messages: [{ role: "user", content: `Owner:\n${ownerMessage.slice(0, 3000)}\n\nAssistant's reply:\n${reply.slice(0, 3000)}` }],
  });
  const call = r.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
  const v = Verdict.safeParse(call?.input);
  if (!v.success || !v.data.missing || !v.data.kind || !v.data.topic || !v.data.detail) return { request: null, usage: r.usage };
  return {
    request: { kind: v.data.kind, topic: v.data.topic.trim(), detail: v.data.detail.trim(), ...(v.data.blocker?.trim() ? { blocker: v.data.blocker.trim() } : {}), source: "detected" },
    usage: r.usage,
  };
}

/** Said under the reply when the check passed something on, so the owner knows they'll hear back. */
export const NOTED_TEXT = "I’ve passed this on to the Tailor Waves team — I’ll let you know here when it’s possible.";
