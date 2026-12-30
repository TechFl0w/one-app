import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * Budget for AI used by people who aren't signed in (the demo assistant, onboarding's template
 * picking): each visitor gets a little per day, and everyone together a fixed amount per day, so
 * nobody can run up the bill. Visitors are known by a hash of their address, never the address.
 * Usage is kept in public_ai_usage (server only); without a database (local dev) it's kept in
 * memory.
 */
export type PublicAiKind = "demo" | "pick";

const usd = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return process.env[name]?.trim() && Number.isFinite(v) && v >= 0 ? v : fallback;
};
/** Per visitor per day, by use. */
export const visitorLimit = (kind: PublicAiKind) => (kind === "demo" ? usd("ONE_DEMO_AI_USD_PER_VISITOR", 0.5) : usd("ONE_PICK_AI_USD_PER_VISITOR", 0.3));
/** A signed-in person reading their own website while setting up, per day (they're known, not a passer-by). */
export const signedInReadLimit = () => usd("ONE_SIGNED_IN_READ_USD_PER_DAY", 1);
/** Everyone together, per day, all uses. */
export const dailyLimit = () => usd("ONE_PUBLIC_AI_USD_PER_DAY", 10);

export const today = (now = new Date()) => now.toISOString().slice(0, 10);

/** A visitor's key: a salted hash of their address (first hop of x-forwarded-for). */
export async function visitorKey(): Promise<string> {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
  const salt = process.env.ONE_VISITOR_SALT ?? process.env.SUPABASE_SECRET_KEY ?? "one-app-dev"; // production requires ONE_VISITOR_SALT (src/lib/env.ts)
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 32);
}

/** A signed-in person's key: a salted hash of their account id, so their allowance follows them, not their address. */
export function accountKey(userId: string): string {
  const salt = process.env.ONE_VISITOR_SALT ?? process.env.SUPABASE_SECRET_KEY ?? "one-app-dev";
  return `u_${createHash("sha256").update(`${salt}:user:${userId}`).digest("hex").slice(0, 30)}`;
}

type Row = { visitor: string; kind: string; cost_usd: number | string };
interface UsageStore {
  rows(day: string): Promise<Row[]>;
  add(day: string, visitor: string, kind: PublicAiKind, cost: number): Promise<void>;
}

const memory = new Map<string, number>();
const memoryStore: UsageStore = {
  async rows(day) {
    return [...memory].filter(([k]) => k.startsWith(`${day}|`)).map(([k, cost]) => ({ visitor: k.split("|")[1], kind: k.split("|")[2], cost_usd: cost }));
  },
  async add(day, visitor, kind, cost) {
    const k = `${day}|${visitor}|${kind}`;
    memory.set(k, (memory.get(k) ?? 0) + Math.max(0, cost));
  },
};
function dbStore(): UsageStore {
  const admin = createAdminClient("public");
  return {
    async rows(day) {
      const { data, error } = await admin.from("public_ai_usage").select("visitor, kind, cost_usd").eq("day", day).limit(50000);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    async add(day, visitor, kind, cost) {
      const { error } = await admin.rpc("add_public_ai_usage", { p_day: day, p_visitor: visitor, p_kind: kind, p_cost: Number(Math.max(0, cost).toFixed(6)) });
      if (error) throw new Error(error.message);
    },
  };
}
const store = (): UsageStore => (isSupabaseConfigured() && process.env.SUPABASE_SECRET_KEY ? dbStore() : memoryStore);

/** What this visitor may still spend today on this use (USD), within everyone's daily budget. `limit`: their own daily limit, when not the usual one. */
export async function publicAiLeft(kind: PublicAiKind, visitor: string, s: UsageStore = store(), now = new Date(), limit = visitorLimit(kind)): Promise<number> {
  let rows: Row[];
  try {
    rows = await s.rows(today(now));
  } catch (e) {
    // Can't tell what was spent: don't spend.
    console.error("public ai usage unreadable", e);
    return 0;
  }
  // Website setup's AI step has a budget of its own (server/siteFill), so it never eats into this one.
  const all = rows.filter((r) => r.kind !== "setup").reduce((a, r) => a + Number(r.cost_usd), 0);
  const mine = rows.filter((r) => r.visitor === visitor && r.kind === kind).reduce((a, r) => a + Number(r.cost_usd), 0);
  return Math.max(0, Math.min(limit - mine, dailyLimit() - all));
}

/** Records what a call cost. Never fails the caller. */
export async function recordPublicAi(kind: PublicAiKind, visitor: string, cost: number, s: UsageStore = store(), now = new Date()): Promise<void> {
  if (!(cost > 0)) return;
  await s.add(today(now), visitor, kind, cost).catch((e) => console.error("public ai usage not recorded", e));
}

/**
 * Website setup's AI step (server/siteFill): free setup paid by Tailor Waves, kept per business
 * (visitor "b_<business id>", kind "setup") apart from the public budget. What this business's
 * setup spent in all, and what every setup spent today; null when it can't tell (then: don't spend).
 */
export async function setupAiSpent(businessId: string, now = new Date()): Promise<{ mine: number; today: number } | null> {
  if (!(isSupabaseConfigured() && process.env.SUPABASE_SECRET_KEY)) return { mine: 0, today: 0 };
  const admin = createAdminClient("public");
  const [mine, all] = await Promise.all([
    admin.from("public_ai_usage").select("cost_usd").eq("kind", "setup").eq("visitor", `b_${businessId}`).limit(5000),
    admin.from("public_ai_usage").select("cost_usd").eq("kind", "setup").eq("day", today(now)).limit(50000),
  ]);
  if (mine.error || all.error) {
    console.error("setup ai usage unreadable", mine.error?.message ?? all.error?.message);
    return null;
  }
  const sum = (rows: { cost_usd: number | string }[] | null) => (rows ?? []).reduce((a, r) => a + Number(r.cost_usd ?? 0), 0);
  return { mine: sum(mine.data), today: sum(all.data) };
}

/** Records what a setup AI call cost. Never fails the caller. */
export async function recordSetupAi(businessId: string, cost: number, now = new Date()): Promise<void> {
  if (!(cost > 0) || !(isSupabaseConfigured() && process.env.SUPABASE_SECRET_KEY)) return;
  const { error } = await createAdminClient("public").rpc("add_public_ai_usage", { p_day: today(now), p_visitor: `b_${businessId}`, p_kind: "setup", p_cost: Number(cost.toFixed(6)) });
  if (error) console.error("setup ai usage not recorded", error.message);
}

export const testing = { memoryStore, memory };
