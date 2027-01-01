/** Messages between Tailor Waves (host) and a sandboxed component frame. Shared by both sides. */
import type { RecordQuery } from "@/schema/records";
import type { BridgeResult } from "./result";

export interface SandboxSchema {
  business: { name: string; timezone: string; currency: string };
  tables: { id: string; label: string; primaryField?: string; openIn?: "page" | "modal"; fields: { id: string; label: string; type: string; required?: boolean; computed?: boolean; multiple?: boolean; options?: { id: string; label: string; color?: string }[]; to?: string; narrowBy?: false | { field: string; via: string }; fill?: { from: string; field: string }; sensitive?: boolean }[] }[];
}

export interface SandboxRecord {
  id: string;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export type HostToFrame =
  /** `site`: a public website section (useSite(), links and #anchors work; no records). */
  /** `library`: website library parts the component imports from "@site/library", compiled, by name. */
  | { type: "init"; compiled: string; props: Record<string, unknown>; schema: SandboxSchema; autoHeight: boolean; site?: SiteData; fullPage?: boolean; library?: Record<string, string> }
  | { type: "result"; id: number; ok: true; value: unknown }
  | { type: "result"; id: number; ok: false; error: string }
  /** Asks the frame for a picture of what it shows (the assistant's self-check). */
  | { type: "capture"; id: number }
  /** Website sections: asks for the rendered HTML (saved, sanitized, as the section's static snapshot). */
  | { type: "snapshot"; id: number }
  /** Website editor: comment mode on/off — the frame highlights what's under the pointer and reports a click as `picked`. */
  | { type: "pick"; on: boolean }
  /** Website editor: typing mode on/off — <SiteText> parts become click-to-type and <SitePhoto> parts open the photo picker. */
  | { type: "edit"; on: boolean }
  /** Website editor: the section's words and photos changed (a new photo picked): shown without restarting the frame. */
  | { type: "site"; site: SiteData };

export type CheckInPlateResult =
  | { ok: true; unit: { id: string; label: string; status: "given" | "matched" | "added" }; read?: { identifier: string; summary: string; warning?: string }; addedFields?: string[]; photo: { path: string; name: string }; unitField: string | null; photoField: string | null }
  | { ok: false; needs?: "customer" | "unit"; message: string; read?: { identifier: string; summary: string }; photo: { path: string; name: string }; unitField: string | null; photoField: string | null };

export type CallMethod = "records.list" | "records.get" | "records.create" | "records.update" | "records.remove" | "records.positions" | "records.reorder" | "navigate" | "toast" | "form.open" | "files.upload" | "files.read" | "files.open" | "files.view" | "record.open" | "bookings.freeTimes" | "bookings.book" | "site.contact" | "site.link" | "site.jump" | "site.track" | "link.open";

/**
 * What a website section can see: only what the public site already shows (the business's
 * name, address and phone, services and prices, team, opening hours, the owner's site photos).
 * Never records — visitors aren't signed in.
 */
export interface SiteData {
  business: { name: string; phone?: string; address?: string; logo?: string; cover?: string };
  /** `bookUrl`: where to book it when the business books on another site (Jane App…): its own link, else the main one. Absent: use "#book". */
  services: { id: string; name: string; description?: string; category?: string; price: number | null; durationMin: number; photo?: string; bookUrl?: string }[];
  team: { id: string; name: string; photo?: string; bookUrl?: string }[];
  /** Opening hours by day ("mon"…"sun"): [{ start: "09:00", end: "17:00" }], empty when closed. */
  hours: Record<string, { start: string; end: string }[]> | null;
  currency: string;
  /** Photo URLs the owner gave this section, in order. */
  images: string[];
  /** Online booking is on: links to "#book" (or openBooking()) open the booking page (the business's own booking site, like Jane App, when it has one). */
  booking: boolean;
  /** The contact form works: sendContact({ name, email, phone, message, service?, address?, details? }) adds a lead and an enquiry. */
  contact: boolean;
  /** Tables the owner lists for the website (site.lists), by key: published records with the listed fields (files as photo URLs). */
  lists?: Record<string, Record<string, unknown>[]>;
  /** The owner's own words for <SiteText id> parts, by id (else the words in the code). */
  content?: Record<string, string>;
  /** The owner's photos for <SitePhoto id> parts, by id, as addresses (else the photo in the code). */
  slots?: Record<string, string>;
  /** The owner's order of repeating parts (useSiteItems), by id: item keys (else the code's items). */
  order?: Record<string, string[]>;
}

/** What a file field holds (schema/records FileValue). */
export interface SandboxFile {
  path: string;
  name: string;
  size?: number;
  mime?: string;
  /** Videos: the still frame shown before playing. */
  poster?: string;
  width?: number;
  height?: number;
}

export type FrameToHost =
  | { type: "ready" }
  | { type: "resize"; height: number }
  /** Website sections: scroll the visitor's page to this point of the frame (an #anchor link; full pages scroll themselves). */
  | { type: "scroll"; y: number }
  | { type: "call"; id: number; method: CallMethod; args: unknown[] }
  | { type: "crash"; message: string }
  | { type: "captured"; id: number; dataUrl: string | null }
  | { type: "snapshotted"; id: number; html: string }
  | { type: "picked"; target: PickedElement }
  /** Website editor: the owner typed over a <SiteText id> part. */
  | { type: "text"; id: string; value: string }
  /** Website editor: the owner clicked a <SitePhoto id> part, to pick another photo. */
  | { type: "photo"; id: string }
  /** Website editor: the owner added, removed or moved an item of a repeating part (useSiteItems id); the items' keys in their new order. */
  | { type: "items"; id: string; order: string[] };

/** What the owner clicked in comment mode: enough for the assistant to find it in the component's source. */
export interface PickedElement {
  /** Tag name, lower case ("h2", "button", "img"). */
  tag: string;
  /** Its visible text (or an image's alt), trimmed. */
  text: string;
  /** A short CSS path from the component's root, e.g. "section.hero > div > h2:nth-of-type(1)". */
  path: string;
  /** Where the click was, in the frame's viewport. */
  x: number;
  y: number;
}

/** What the host lets a frame do. Implementations run as the signed-in user (or the demo); failures come back as data (typed codes). */
export interface SandboxBridge {
  list(q: RecordQuery): Promise<BridgeResult<{ records: SandboxRecord[]; total: number }>>;
  get(table: string, id: string): Promise<BridgeResult<SandboxRecord>>;
  create(table: string, data: Record<string, unknown>): Promise<BridgeResult<SandboxRecord>>;
  /** `confirmed` only after the owner said yes in Tailor Waves' own dialog (amount changes). */
  update(table: string, id: string, data: Record<string, unknown>, confirmed?: boolean): Promise<BridgeResult<SandboxRecord>>;
  /** Only called after the owner confirmed in Tailor Waves' own dialog. */
  remove(table: string, id: string): Promise<BridgeResult<void>>;
  /** File fields. Missing where files can't be stored (the demo). */
  uploadTarget?(table: string, field: string, name: string, size: number, mime?: string): Promise<BridgeResult<{ path: string; url: string }>>;
  fileUrl?(path: string): Promise<BridgeResult<string>>;
  /** Several lists or file links in one round trip (see components/sandbox/batching.ts); each item has its own result. */
  listMany?(queries: RecordQuery[]): Promise<BridgeResult<BridgeResult<{ records: SandboxRecord[]; total: number }>[]>>;
  fileUrls?(paths: string[]): Promise<BridgeResult<(string | null)[]>>;
  /** A screen's compiled code and styles, for screens the page didn't render (Edit mode drafts). */
  loadComponent?(componentId: string): Promise<BridgeResult<{ compiled: string; css?: string }>>;
  /** Online booking: free times for a service (business time zone) and booking one (no double-booking). */
  freeTimes?(service: string, date: string, practitioner?: string, days?: number): Promise<BridgeResult<{ timezone: string; slots: { start: string; end: string; practitionerId: string; local: string }[] }>>;
  bookTime?(service: string, start: string, client: { name: string; email?: string; phone?: string }, practitioner?: string): Promise<BridgeResult<{ bookingId: string; state: string }>>;
  /** Quotes and invoices (Tailor Waves' own document block, not frames). Missing in the demo. */
  sendDocument?(table: string, id: string): Promise<BridgeResult<{ link: string; emailed: boolean; reason?: string }>>;
  documentLink?(table: string, id: string): Promise<BridgeResult<string>>;
  invoiceFromQuote?(table: string, id: string, depositPercent?: number): Promise<BridgeResult<{ table: string; id: string }>>;
  /** Boards: where cards were put in their columns (engine/boardOrder), per grouping field. */
  positions?(table: string, field: string, ids: string[]): Promise<BridgeResult<{ id: string; group: string | null; position: number }[]>>;
  /** Boards: one column's cards in this order, top first (the column is the field's value; null = none). Not a change to the records. */
  reorder?(table: string, field: string, group: string | null, ids: string[]): Promise<BridgeResult<void>>;
  /** App-wide search: a few matches from every table. */
  search?(q: string): Promise<BridgeResult<{ table: string; tableLabel: string; id: string; title: string }[]>>;
  /** Scan a VIN or serial plate: values for the form of a table with a VIN / serial field (engine/plateScan). Nothing is saved. */
  readPlate?(table: string, image: { data: string; mime: string }): Promise<BridgeResult<{ values: Record<string, string | number>; summary: string; warning?: string; missing?: { key: string; label: string; value: string }[]; existing?: { id: string; label: string } }>>;
  /**
   * A job form's "Scan VIN or serial plate": saves the photo, reads it and finds the unit, or adds it
   * under the customer picked on the form. Returns the unit (or what's needed) and the saved photo.
   */
  checkInPlate?(table: string, image: { data: string; mime: string }, customerId?: string): Promise<BridgeResult<CheckInPlateResult>>;
  /** Invoice a client's finished, unbilled work between two dates (document.bill). */
  invoiceWork?(table: string, client: string, from: string, to: string): Promise<BridgeResult<{ table?: string; id?: string; count: number }>>;
  /** The customer's private portal link (made on first use); fresh: a new link, the old one stops working. */
  portalLink?(table: string, id: string, fresh?: boolean): Promise<BridgeResult<string>>;
  /** Emails the customer their portal link. */
  sendPortalLink?(table: string, id: string): Promise<BridgeResult<{ link: string; emailed: boolean; reason?: string }>>;
}

/** Stands in for a screen's compiled code in the browser's copy of the setup; the real code is
 * rendered with the page, or fetched on demand (SandboxBridge.loadComponent). */
export const CODE_ON_DEMAND = "/* loaded on demand */";
