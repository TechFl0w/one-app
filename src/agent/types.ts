import type { ScanResult } from "@/engine/plateScan";
import type { PageClicks } from "@/engine/siteClicks";
import type { ToolGroup } from "@/modules/registry";
import type { DomainSnapshot } from "@/engine/siteAddress";
import type { ExternalBusy } from "@/booking/service";
import type { Blueprint } from "@/schema/blueprint";
import type { ChangeSet } from "@/schema/changeSet";
import type { FileValue, RecordQuery, RecordRow } from "@/schema/records";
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
  siteLinks?(): Promise<{ home: string; landing: (pageSlug: string) => string; edit?: (pageId: string) => string } | null>;
  /** Visits, leads and clicks per website page ("home" or a landing page id) over the last `days` days. */
  siteActivity?(days: number): Promise<{ stats: Record<string, { views: number; leads: number }>; clicks: PageClicks }>;
  /**
   * The business's own current (old) website: read one of its pages, and copy its pictures into the
   * business's files (to use on the new website). Missing where it can't be reached (demo).
   */
  oldWebsite?: {
    read(page?: string): Promise<unknown>;
    copyPictures(urls: string[]): Promise<{ url: string; file: { path: string; name: string } | null }[]>;
  };
  /**
   * Pictures from an AI app (public links or base64 data), stored in the business's files under
   * `folder` (the table they're for, "site" for the website, or "files"). Results line up with the
   * items. Missing where files can't be stored (demo).
   */
  files?: {
    uploadPictures(items: PictureUpload[]): Promise<PictureUploadResult[]>;
    /**
     * A one-time link to PUT one file straight into the business's files (bytes never pass through
     * the AI app's chat): stored at `path` under `folder`. Valid for about 2 hours.
     */
    uploadLink?(input: { folder: string; name: string }): Promise<{ path: string; url: string; expiresAt: string }>;
    /** A file sent with an upload link: its stored size and first bytes; null when nothing is there yet. */
    uploaded?(path: string): Promise<{ size: number; head: Uint8Array } | null>;
    /** Deletes a file sent with an upload link that turned out not to be allowed. */
    discard?(path: string): Promise<void>;
    /**
     * Copies pictures the business already has (sent in the chat, uploaded by an AI app, in a record)
     * into the website's photos (Website › Images). Results line up with the paths; null where it failed.
     */
    toWebsite?(paths: string[]): Promise<({ path: string; name: string } | null)[]>;
  };
  /** The owner's connected domain as Website › Domain sees it (fresh from the hosting); null when none. */
  siteDomain?(): Promise<DomainSnapshot | null>;
  /** Files a problem with Tailor Waves itself (not the business's setup) for the Tailor Waves team; missing in the demo. */
  reportProblem?(problem: { title: string; detail: string; context?: string }): Promise<void>;
  /** Which outside services are connected, so the assistant asks for one exactly when it's needed. */
  connections?(): Promise<Connections>;
  /**
   * Reads a stored picture (a path from upload_pictures or a record) as a VIN or serial plate, for
   * this table's fields: what it shows, a road VIN decoded. Counts toward the AI allowance.
   */
  readPlate?(tableId: string, path: string): Promise<ScanResult>;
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
  /** Quote and invoice links and sending; missing where documents can't be shared (demo). */
  documents?: DocumentsBackend;
  /** Generated server code; missing where it can't run (demo, not configured). */
  functions?: FunctionsBackend;
  /** The business's YouTube channel; missing where YouTube isn't offered (demo, not configured). */
  youtube?: YoutubeBackend;
  /** The module tool groups this business gets (src/modules); missing = every tool. */
  toolGroups?(): Promise<ReadonlySet<ToolGroup>>;
}

export interface YoutubeBackend {
  /** Connection, newest totals, daily numbers for `days` days, newest videos, and the upload queue. */
  overview(days: number): Promise<unknown>;
  comments(q: { status?: "new" | "answered" | "hidden" | "done" | "all"; videoId?: string; limit?: number }): Promise<{ id: string; video_title: string | null; author_name: string | null; body: string; status: string; published_at: string | null; reply_count: number; like_count: number }[]>;
  comment(id: string): Promise<{ author_name: string | null; body: string; video_title: string | null } | null>;
  /** Only called after the owner confirmed (it posts publicly as the channel). */
  reply(commentId: string, text: string): Promise<{ url: string | null }>;
  /** Only called after the owner confirmed. */
  hide(commentId: string): Promise<void>;
  markDone(commentIds: string[]): Promise<number>;
  /** Only called after the owner confirmed (it publishes a video). */
  queueVideo(input: { title: string; description?: string; tags?: string[]; privacy: "public" | "unlisted" | "private"; publishAt?: string | null; madeForKids?: boolean | null; file: { path: string; name: string; size?: number; mime?: string }; recordTable?: string; recordId?: string }): Promise<{ id: string; status: string }>;
  /** A video from a link (Drive, Dropbox, a direct download link), read straight from the link: any size YouTube takes. */
  queueVideoLink(input: { title: string; description?: string; tags?: string[]; privacy: "public" | "unlisted" | "private"; publishAt?: string | null; madeForKids?: boolean | null; url: string; recordTable?: string; recordId?: string }): Promise<{ id: string; status: string }>;
  /** Opens a video link and says what's there, or throws why it can't be used. */
  checkVideoLink(url: string): Promise<{ name: string; size: number; sizeText: string }>;
  cancelUpload(postId: string): Promise<{ id: string; status: string }>;
}

/** Connection status the assistant sees in its setup note ("unavailable": not offered on this server). */
export interface Connections {
  stripe: "connected" | "unfinished" | "not_connected" | "unavailable";
  /** The business number: WhatsApp live, texts only (WhatsApp not approved yet), or none. */
  messaging: "whatsapp" | "sms_only" | "not_connected" | "unavailable";
  /** The "Connect AI apps" page (full URL), where ChatGPT, Claude, Muse… are connected. */
  aiAppsPage?: string;
}

export interface DocumentsBackend {
  /** Where a quote or invoice opens: in Tailor Waves (owner) and the customer's private link. */
  links(tableId: string, recordId: string): Promise<{ label: string; number?: string; in_app: string; customer_link: string; state: string }>;
  /** The email sending it would send, for the owner to approve. Throws when it can't be emailed. */
  emailPreview(tableId: string, recordId: string): Promise<{ to: string; name: string; label: string; number?: string; subject: string; text: string; total: number; currency: string; already_sent?: string }>;
  /** Marks it sent and emails the customer. Only called after the owner confirmed. */
  send(tableId: string, recordId: string): Promise<{ link: string; emailed: boolean; reason?: string }>;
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
  /** Website changes are waiting in the preview: the chat shows the preview link and a Publish button. */
  sitePreview?: boolean;
  /** Components to picture and send back for a self-check (in-app chat only). */
  verify?: { componentId: string; pageId?: string; site?: boolean; sitePage?: string }[];
  /** A multi-step build (e.g. recreating an app from screenshots); the chat continues it automatically. */
  plan?: BuildPlan;
  /** The website setup as the assistant changed it (the browser shows it in the open setup). */
  siteSetup?: import("@/engine/siteSetupState").SiteSetupState;
  /** The business ran out of AI allowance: nothing continues by itself. */
  allowanceUsed?: boolean;
  /** Where the allowance stands, when it ran out (shown with the message). */
  allowance?: { used: number; total: number };
  /** The AI provider failed partway through; nothing continues by itself. */
  problem?: import("./aiErrors").AiProblemKind;
  /** The chat has grown long (agent/longChat.ts): the chat offers to carry on in a fresh one. */
  longChat?: boolean;
}

/** One picture to store: from a public link, or base64 data (a data: URL is fine too). */
export type PictureUpload = { url?: string; data?: string; name?: string; folder: string };
export type PictureUploadResult = { file: FileValue } | { error: string };
