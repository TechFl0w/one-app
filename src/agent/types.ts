import type { PageClicks } from "@/engine/siteClicks";
import type { DomainSnapshot } from "@/engine/siteAddress";
import type { ExternalBusy } from "@/booking/service";
import type { Blueprint } from "@/schema/blueprint";
import type { ChangeSet } from "@/schema/changeSet";
import type { RecordQuery, RecordRow } from "@/schema/records";
import type { CommitResult, UndoToken } from "@/engine/commit";
import type { OpPreview } from "@/engine/changeSet";

/**
 * What the owner agent can do to a business. The same surface will back the business's MCP
 * server (CLAUDE.md rule 5). Implementations enforce permissions themselves (Supabase RLS, or
 * the in-memory demo), so a tool can never reach further than the signed-in owner can.
 */
export interface OwnerBackend {
  blueprint(): Promise<Blueprint>;
  /** Busy times from staff members' own calendars (Google), for finding free times. */
  externalBusy?: ExternalBusy;
  /** What other businesses of this type changed after setup (approved in the control center). */
  learnings?(): Promise<string>;
  /** The public booking page (full URL, on/off); null when bookings aren't set up or the caller can't see it. */
  bookingPage?(): Promise<{ url: string; enabled: boolean } | null>;
  /** The live addresses of the website and its landing pages (the owner's domain once connected); null when unknown. */
  siteLinks?(): Promise<{ home: string; landing: (pageSlug: string) => string } | null>;
  /** Visits, leads and clicks per website page ("home" or a landing page id) over the last `days` days. */
  siteActivity?(days: number): Promise<{ stats: Record<string, { views: number; leads: number }>; clicks: PageClicks }>;
  /** The owner's connected domain as Website › Domain sees it (fresh from the hosting); null when none. */
  siteDomain?(): Promise<DomainSnapshot | null>;
  /** Which outside services are connected, so the assistant asks for one exactly when it's needed. */
  connections?(): Promise<Connections>;
  query(q: RecordQuery): Promise<{ records: RecordRow[]; total: number }>;
  getRecord(tableId: string, id: string): Promise<RecordRow>;
  createRecord(tableId: string, input: Record<string, unknown>): Promise<RecordRow>;
  /** `confirmed` is required for risky updates (price changes, see engine/risk.ts). */
  updateRecord(tableId: string, id: string, input: Record<string, unknown>, opts?: { confirmed?: boolean }): Promise<RecordRow>;
  /** Only called after the owner confirmed. */
  deleteRecord(tableId: string, id: string): Promise<void>;
  commitChangeSet(changeSet: ChangeSet, confirmed: boolean): Promise<CommitResult>;
  /** Stripe payments; missing when payments aren't available (demo, not configured). */
  payments?: PaymentsBackend;
  /** Generated server code; missing where it can't run (demo, not configured). */
  functions?: FunctionsBackend;
  /** Passes on what the owner wanted that the app can't do yet (for the Tailor Waves team). */
  featureRequests?: FeatureRequestsBackend;
}

export interface FeatureRequest {
  kind: "integration" | "feature";
  /** Short and generic, so requests from different businesses group ("Instagram", "Recurring invoices"). */
  topic: string;
  /** What they wanted to do, without names or other personal details. */
  detail: string;
  /** Why it couldn't be done. */
  blocker?: string;
  /** "detected": caught by the check after a turn that ended in a "can't" (the assistant didn't report it). */
  source?: "assistant" | "detected";
}

/** Something this business wanted that the team has since built, not yet mentioned in a chat. */
export interface BuiltNews {
  ids: string[];
  topic: string;
  /** The team's message to owners ("Ask the assistant to connect Instagram"). */
  resolution: string | null;
}

export interface FeatureRequestsBackend {
  /** Records the request; `alreadyAsked` when this business asked for the same topic recently (nothing is added). */
  report(request: FeatureRequest): Promise<{ alreadyAsked: boolean }>;
  /** Requests of this business the team marked built and nobody told the owner about in a chat yet. */
  builtNews?(): Promise<BuiltNews[]>;
  markTold?(ids: string[]): Promise<void>;
}

/** Connection status the assistant sees in its setup note ("unavailable": not offered on this server). */
export interface Connections {
  stripe: "connected" | "unfinished" | "not_connected" | "unavailable";
  /** The business number: WhatsApp live, texts only (WhatsApp not approved yet), or none. */
  messaging: "whatsapp" | "sms_only" | "not_connected" | "unavailable";
}

export interface FunctionsBackend {
  /** Names and hosts of the business's saved API keys (never the values). */
  apiKeys(): Promise<{ name: string; host: string; header: string }[]>;
  /** Only called after the owner confirmed (it can call outside services and change data). */
  test(functionId: string, input: unknown): Promise<{ ok: boolean; value?: unknown; error?: string; logs: string[] }>;
}

export interface PaymentsBackend {
  createLink(input: { kind: "payment" | "subscription"; amount: number; currency: string; description: string; interval?: "week" | "month"; tableId?: string; recordId?: string; email?: string }): Promise<{ paymentId: string; url: string }>;
  list(limit: number): Promise<{ id: string; kind: string; amount: number; currency: string; description: string; status: string; created_at: string; record_id: string | null }[]>;
  /** Only called after the owner confirmed. */
  refund(paymentId: string): Promise<void>;
  /** Stops a recurring charge. Only called after the owner confirmed. */
  cancelRecurring(paymentId: string): Promise<void>;
}

export interface BuildPlan {
  goal: string;
  /** images: 1-based numbers of the owner's screenshots this step reproduces (only those are sent again). */
  steps: { id: string; title: string; done: boolean; images?: number[] }[];
}

/** A risky tool call held back until the owner confirms it (executed by code, not the model). */
export interface PendingAction {
  id: string;
  tool: string;
  input: unknown;
  /** Plain-language lines shown in the confirmation. */
  items: string[];
}

/**
 * Structured reply, so the in-app chat renders UI and WhatsApp/Telegram can later render
 * text + buttons (CLAUDE.md rule 6).
 */
export interface AgentResponse {
  text: string;
  /** A blueprint change the agent applied this turn; owner can Keep or Undo. */
  preview?: { summary: string; ops: OpPreview[]; undo: UndoToken };
  /** Risky actions waiting for the owner. */
  confirm?: { items: string[]; actionIds: string[] };
  buttons?: { label: string; action: "keep" | "undo" | "confirm" | "cancel" }[];
  /** Data or setup changed: the UI should refresh. */
  changed: boolean;
  /** Components to picture and send back for a self-check (in-app chat only). */
  verify?: { componentId: string; pageId?: string; site?: boolean; sitePage?: string }[];
  /** A multi-step build (e.g. recreating an app from screenshots); the chat continues it automatically. */
  plan?: BuildPlan;
  /** The business ran out of AI allowance: nothing continues by itself. */
  allowanceUsed?: boolean;
  /** A secure box for an API key: the owner pastes only the key; everything else is set here. */
  keyRequest?: KeyRequest;
}

/** An API key the assistant asked for, with every setting filled in (the owner only adds the value). */
export interface KeyRequest {
  /** The service, for the owner ("YouTube"). */
  label: string;
  /** Used as secret("NAME") in server code. */
  name: string;
  host: string;
  header: string;
  /** Before the key ("Bearer "), or "" for the key on its own. */
  prefix: string;
  /** Where to get a key. */
  help?: string;
}
