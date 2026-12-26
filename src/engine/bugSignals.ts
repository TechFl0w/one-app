/**
 * Where the bugs owners run into show up: in their chats with the assistant ("still not working",
 * "the thumbnails aren't showing"), in automations and server code that failed, and in problems
 * the assistant filed itself when it couldn't fix something. This turns those into candidate
 * reports for the control center; Claude Code then sorts them (real bug, feature request, …).
 * Pure: the caller reads the rows and stores the result.
 */

import { z } from "zod";

export const BUG_STATUSES = ["new", "bug", "feature", "template", "noise", "fixed", "duplicate"] as const;
export const FIX_STATUSES = ["none", "queued", "working", "pr", "failed", "skipped"] as const;

/** What Claude Code may change on a report. */
export const FixerUpdate = z.strictObject({
  /** A clearer title than the owner's words ("still not working" → what isn't working). */
  title: z.string().trim().min(3).max(200).optional(),
  status: z.enum(BUG_STATUSES).optional(),
  severity: z.enum(["high", "medium", "low"]).nullable().optional(),
  reason: z.string().trim().min(1).max(2000).optional(),
  duplicate_of: z.string().uuid().nullable().optional(),
  fix_status: z.enum(FIX_STATUSES).optional(),
  fix_note: z.string().trim().max(2000).nullable().optional(),
  pr_url: z
    .string()
    .regex(/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/[0-9]+$/)
    .nullable()
    .optional(),
});

export type SignalSource = "chat" | "assistant" | "automation" | "function";

export interface BugSignal {
  source: SignalSource;
  /** Stable: the same message or error is never filed twice. */
  sourceKey: string;
  businessId: string | null;
  businessName: string | null;
  title: string;
  detail: string;
  context: string | null;
  occurredAt: string;
}

export interface ChatTurn {
  id?: string;
  at?: string;
  role?: string;
  text?: string;
}

export interface ChatConversation {
  id: string;
  businessId: string;
  businessName: string;
  transcript: ChatTurn[];
}

/** Owner words that usually mean something didn't work (English; the AI decides what it really is). */
const COMPLAINT =
  /\b(not work|doesn'?t work|does not work|didn'?t work|did not work|isn'?t work|stopped work|broken|broke|error|bug|failed|fails|fail\b|crash|stuck|frozen|freez|missing|disappear|gone\b|lost\b|blank|not show|doesn'?t show|isn'?t show|not load|won'?t load|doesn'?t load|won'?t open|can'?t open|can'?t save|won'?t save|not sav|wrong|still (not|no|shows|showing|seeing|the same|broken|there|dark|a fail)|nothing happen|no images?|not updat)/i;

/** The assistant admitting it can't fix something: whatever the owner asked is worth a look. */
const ASSISTANT_STUCK = /\b(i can'?t fix|i cannot fix|can'?t fix this from here|i can'?t see why|i couldn'?t (fix|get)|isn'?t something i can|a limit of how|that's a bug|looks like a bug|on our side|our end)\b/i;

/** Automation outcomes that aren't failures: the record changed before the run (by design). */
const NOT_A_FAILURE = [/^conditions no longer match/i, /^skipped\b/i];

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const titleFrom = (s: string) => clip(oneLine(s).replace(/^website comments:\s*/i, ""), 120) || "Problem";

/** Owner messages in assistant chats that look like a problem, with what came before and after. */
export function chatSignals(conversations: ChatConversation[]): BugSignal[] {
  const out: BugSignal[] = [];
  for (const c of conversations) {
    const turns = Array.isArray(c.transcript) ? c.transcript : [];
    turns.forEach((t, i) => {
      if (t.role !== "owner" || typeof t.text !== "string" || !t.text.trim()) return;
      const next = turns.slice(i + 1).find((x) => x.role === "assistant" && typeof x.text === "string");
      const before = turns.slice(0, i).reverse().find((x) => x.role === "assistant" && typeof x.text === "string");
      if (!COMPLAINT.test(t.text) && !(next?.text && ASSISTANT_STUCK.test(next.text))) return;
      const key = `chat:${c.id}:${t.id ?? t.at ?? i}`;
      const context = [before?.text ? `Assistant before: ${clip(oneLine(before.text), 900)}` : "", next?.text ? `Assistant answered: ${clip(oneLine(next.text), 1500)}` : ""].filter(Boolean).join("\n\n");
      out.push({
        source: "chat",
        sourceKey: clip(key, 300),
        businessId: c.businessId,
        businessName: c.businessName,
        title: titleFrom(t.text),
        detail: clip(t.text.trim(), 4000),
        context: context ? clip(context, 4000) : null,
        occurredAt: t.at ?? new Date(0).toISOString(),
      });
    });
  }
  return out;
}

/** Errors are filed once per kind (same business, same automation or function, same error). */
const errorKind = (s: string) =>
  oneLine(s)
    .toLowerCase()
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/g, "#")
    .replace(/\d+/g, "#")
    .slice(0, 80);

export interface FailedRun {
  businessId: string;
  businessName: string;
  /** automation_id or function_id */
  what: string;
  /** The automation's or function's label, when known. */
  label?: string;
  error: string;
  at: string;
}

function runSignals(source: "automation" | "function", runs: FailedRun[]): BugSignal[] {
  const latest = new Map<string, FailedRun & { count: number }>();
  for (const r of runs) {
    if (!r.error?.trim() || (source === "automation" && NOT_A_FAILURE.some((re) => re.test(r.error.trim())))) continue;
    const key = `${source}:${r.businessId}:${r.what}:${errorKind(r.error)}`;
    const cur = latest.get(key);
    latest.set(key, { ...(cur && cur.at > r.at ? cur : r), count: (cur?.count ?? 0) + 1 });
  }
  return [...latest].map(([key, r]) => ({
    source,
    sourceKey: clip(key, 300),
    businessId: r.businessId,
    businessName: r.businessName,
    title: titleFrom(`${source === "automation" ? "Automation" : "Server code"} ${r.label ?? r.what} failed: ${r.error}`),
    detail: clip(r.error.trim(), 4000),
    context: `${r.count} failed run${r.count === 1 ? "" : "s"} of ${source === "automation" ? "the automation" : "the server function"} ${r.label ? `“${r.label}” (${r.what})` : r.what}; the latest on ${r.at}.`,
    occurredAt: r.at,
  }));
}

export const automationSignals = (runs: FailedRun[]) => runSignals("automation", runs);
export const functionSignals = (runs: FailedRun[]) => runSignals("function", runs);
