/**
 * The assistant models a business can choose (Settings → Assistant). Prices are $ per million
 * tokens: input, output, cache read, cache write (5 min). Keep in sync with the check constraint
 * on businesses.ai_model.
 */
export const AI_MODELS = [
  { id: "claude-haiku-5-5", label: "Fast", hint: "Quick answers and small changes. Cheapest; weaker at building screens.", prices: [0.1, 0.5, 0.01, 0.125] },
  { id: "claude-sonnet-5-5", label: "Balanced", hint: "Good at building and changing your app, at half the price of Best.", prices: [2, 10, 0.1, 2.5] },
  { id: "claude-opus-5-5", label: "Best", hint: "Most capable: closest recreations of designs and the most reliable builds.", prices: [4, 20, 0.2, 5] },
] as const satisfies readonly { id: string; label: string; hint: string; prices: readonly [number, number, number, number] }[];

export type AiModelId = (typeof AI_MODELS)[number]["id"];

export const isAiModel = (v: unknown): v is AiModelId => AI_MODELS.some((m) => m.id === v);

/** The app-wide default: ONE_AI_MODEL if it names a known model, else Best. */
export function defaultAiModel(): AiModelId {
  const env = process.env.ONE_AI_MODEL?.trim();
  return isAiModel(env) ? env : "claude-opus-5-5";
}

/** The business's choice when it made one, else the default. */
export const resolveAiModel = (choice: unknown): AiModelId => (isAiModel(choice) ? choice : defaultAiModel());

export const aiModelInfo = (id: string) => AI_MODELS.find((m) => m.id === id) ?? AI_MODELS[2];

/**
 * AI spend each business gets for free (USD): enough to build its app with the assistant.
 * ONE_FREE_AI_USD overrides it; more comes from ai_credits (bought or granted).
 */
export function freeAiAllowanceUsd(): number {
  const v = Number(process.env.ONE_FREE_AI_USD);
  return Number.isFinite(v) && v >= 0 && process.env.ONE_FREE_AI_USD?.trim() ? v : 5;
}

export const ALLOWANCE_USED_TEXT =
  "You’ve used the free AI building included with your app. Everything built so far stays and keeps working, and you can still change anything by hand in Edit mode. To keep building with the assistant you’ll need more AI credit — you can see what you’ve used in Settings → Assistant.";

/** Below this share of the allowance (and at least this many dollars), the owner is warned once. */
const LOW_SHARE = 0.2;
const LOW_MIN_USD = 0.5;

/**
 * A one-time warning when AI credit is running low, so customer replies don't stop by surprise.
 * Keyed on the allowance total: buying credit raises it, so the next low point warns again.
 */
export function lowAllowanceNotice(a: { total: number; left: number }): { key: string; message: string } | null {
  if (a.total <= 0 || a.left >= Math.max(a.total * LOW_SHARE, LOW_MIN_USD)) return null;
  return {
    key: `ai-low:${a.total.toFixed(2)}`,
    message: `AI credit is running low ($${Math.max(0, a.left).toFixed(2)} of $${a.total.toFixed(2)} left). When it runs out, the assistant stops answering customers and hands them to you. See Settings → Assistant.`,
  };
}
