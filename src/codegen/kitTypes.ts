/**
 * Type declarations generated code is checked against: a small "react" (hooks + JSX) and the
 * kit ("@one/kit"). Kept self-contained so compiling needs no node_modules typings at runtime.
 * The runtime that implements these lives in src/sandbox/runtime.tsx — keep them in sync.
 */
export const KIT_DTS = String.raw`
declare namespace JSX {
  type Element = any;
  interface ElementChildrenAttribute { children: {} }
  interface IntrinsicAttributes { key?: string | number | null }
  interface IntrinsicElements { [tag: string]: any }
}
declare module "react" {
  export type ReactNode = any;
  export type SetStateAction<S> = S | ((prev: S) => S);
  export function useState<S>(initial: S | (() => S)): [S, (v: SetStateAction<S>) => void];
  export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  export function useMemo<T>(factory: () => T, deps: readonly unknown[]): T;
  export function useCallback<T extends (...args: any[]) => any>(fn: T, deps: readonly unknown[]): T;
  export function useRef<T>(initial: T): { current: T };
  export function useReducer<S, A>(reducer: (s: S, a: A) => S, initial: S): [S, (a: A) => void];
  export const Fragment: any;
  const React: { Fragment: any };
  export default React;
}
declare module "react/jsx-runtime" {
  export const jsx: any; export const jsxs: any; export const Fragment: any;
}
declare module "@one/kit" {
  import type { ReactNode } from "react";

  /** Field values keyed by field id (fld_…). Links hold record ids. Dates are ISO strings. */
  export type RecordData = Record<string, unknown>;
  export interface RecordRow { id: string; data: RecordData; createdAt: string; updatedAt: string }
  export type FilterOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "contains" | "empty" | "not_empty";
  /** Date values may be tokens: "@today", "@tomorrow", "@this_week", "@this_month", "@now". */
  export interface Filter { field: string; op: FilterOp; value?: string | number | boolean }
  export interface Query { table: string; filters?: Filter[]; sort?: { field: string; dir: "asc" | "desc" }[]; limit?: number; offset?: number }

  /** computed: worked out by Tailor Waves (rollups, statuses that follow dates) — read it, never write it. */
  export interface FieldInfo { id: string; label: string; type: string; required?: boolean; computed?: boolean; options?: { id: string; label: string; color?: string }[]; to?: string }
  export interface TableInfo { id: string; label: string; primaryField?: string; fields: FieldInfo[] }
  export interface BusinessInfo { name: string; timezone: string; currency: string }

  /**
   * Live records for a query. Re-runs when the query changes and after any write. limit defaults
   * to 50; up to 5000 rows are fetched page by page. If loading fails and you don't read "error",
   * the part shows a standard error card with Retry (never a silent empty list).
   */
  export function useRecords(query: Query): { records: RecordRow[]; total: number; loading: boolean; error: string | null; reload(): void };
  /** One record (null while loading or if missing). */
  export function useRecord(table: string, id: string | null | undefined): { record: RecordRow | null; loading: boolean; error: string | null; reload(): void };
  /** The business's tables and fields (ids + labels + choice options). */
  export function useSchema(): { business: BusinessInfo; tables: TableInfo[] };
  /** Props set on the block that shows this component. On a record page, recordId is the record the page is about. */
  export function useProps<T = Record<string, unknown>>(): T;

  export const records: {
    list(query: Query): Promise<{ records: RecordRow[]; total: number }>;
    get(table: string, id: string): Promise<RecordRow>;
    create(table: string, data: RecordData): Promise<RecordRow>;
    update(table: string, id: string, data: RecordData): Promise<RecordRow>;
    /** Asks the owner to confirm (Tailor Waves shows the dialog). Resolves false if they cancel. */
    remove(table: string, id: string): Promise<boolean>;
  };
  /** Label of a record (its title field; a choice shows its label). If the title is a link (a booking named by its client), show recordLabel of that linked record instead. */
  export function recordLabel(table: string, record: RecordRow): string;
  /** Label of a choice/status option id on a field. */
  export function optionLabel(table: string, field: string, optionId: unknown): string;

  /** Go to another page of the app (page id, e.g. "pg_clients"). */
  export function navigate(pageId: string): void;
  /** Open a record's own page (its details and everything linked to it). Clicking a record in a list or card should do this. */
  export function openRecord(table: string, recordId: string): void;
  /**
   * THE way to add or edit a record: Tailor Waves opens a modal form over the whole page (validated,
   * right input per field, linked-record pickers). Resolves the saved record, or null if cancelled.
   * Lists refresh by themselves. defaults prefills a new record (e.g. { fld_client: clientId }).
   * When editing (recordId), the form also offers Delete, and asks before saving an amount change.
   */
  export function openRecordForm(opts: { table: string; recordId?: string; fields?: string[]; title?: string; submitLabel?: string; defaults?: RecordData }): Promise<RecordRow | null>;
  /** Count with the right word: plural(1, "tenant") → "1 tenant", plural(3, "person", "people") → "3 people". Use it for every count in text. */
  export function plural(n: number, one: string, many?: string): string;
  /** Short message at the bottom of the screen. */
  export function toast(message: string): void;
  /** An amount in the business's currency, or in currency (an ISO code such as "USD") for a record priced in another one. Empty (null/undefined) shows as "—", never 0. */
  export function formatMoney(amount: number | null | undefined, currency?: string): string;
  export function formatDate(iso: string | null | undefined, style?: "date" | "datetime" | "time" | "relative"): string;

  // ---- Files (file fields: photos, leases, receipts…) ----
  /** What a file field holds. Never build or guess one; it comes from an upload. */
  export interface FileValue { path: string; name: string; size?: number; mime?: string; /** A video's still frame. */ poster?: string; width?: number; height?: number }
  /** A gallery file field (multiple: true) holds FileValue[]; a single one holds FileValue or null. */
  /** Uploads one file the owner picked for a file field (photos are shrunk, videos get a still frame); save the result in that field (append it for a gallery). Forms (openRecordForm, RecordForm) and FileInput already do this for you. */
  export function uploadFile(table: string, field: string, file: File): Promise<FileValue>;
  /** A viewable URL for a file field's value (null while loading or when empty). Prefer FileImage. */
  export function useFileUrl(file: unknown): string | null;
  /** Opens a file (e.g. a lease PDF) in a new tab. */
  export function openFile(file: unknown): void;
  /**
   * Opens an outside address (https:, mailto:, tel:) in a new tab, e.g. a post's live link. Plain
   * <a href="https://…"> links in a screen already do this when clicked; use openLink from a button.
   * Pictures from outside: <img> works for public video/social thumbnails (YouTube i.ytimg.com,
   * Instagram/Facebook, TikTok, Vimeo CDNs); other outside image addresses are blocked, so keep a fallback.
   */
  export function openLink(url: string): void;
  /** Shows photos and videos full screen in Tailor Waves (swipe through, videos play). FileImage and Gallery do this on tap. */
  export function viewFiles(files: unknown, index?: number): void;

  // ---- Online booking (businesses that take bookings) ----
  /** Free times for a service on a date ("YYYY-MM-DD", business time zone), optionally with one staff member; same engine as the booking page. slots[].local is the business's wall clock, e.g. "2026-11-27 09:00 (UTC−07:00)". */
  export function useFreeTimes(service: string | null | undefined, date: string | null | undefined, practitioner?: string | null, days?: number): { slots: { start: string; end: string; practitionerId: string; local: string }[]; loading: boolean; error: string | null; timezone?: string };
  /** Books one of those times for a client (found by email/phone or added). Throws if the time was just taken. */
  export function bookTime(service: string, start: string, client: { name: string; email?: string; phone?: string }, practitioner?: string): Promise<{ bookingId: string; state: string }>;

  // ---- Websites (components shown as a section of the public website) ----
  /**
   * What the public website shows, live from the app: services and prices, team, opening hours,
   * the business's details and the photos the owner gave this section (images[i] is a URL for <img>).
   * Website sections can't read records (visitors aren't signed in), except the tables the owner
   * lists for the website (lists).
   */
  export function useSite(): {
    business: { name: string; phone?: string; address?: string; logo?: string; cover?: string };
    /** bookUrl: the service's or person's own booking page when the business books on another site (Jane App…); link it with <a href={bookUrl}>, else use "#book". */
    services: { id: string; name: string; description?: string; category?: string; price: number | null; durationMin: number; photo?: string; bookUrl?: string }[];
    team: { id: string; name: string; photo?: string; bookUrl?: string }[];
    /** By day ("mon"…"sun"): [{ start: "09:00", end: "17:00" }]; null without opening hours. */
    hours: Record<string, { start: string; end: string }[]> | null;
    currency: string;
    images: string[];
    /** Online booking is on: <a href="#book"> (or openBooking()) opens the booking page. */
    booking: boolean;
    /** The contact form works (sendContact). */
    contact: boolean;
    /**
     * Tables the owner shows on the website (Website › Settings › Lists), live from the app, by
     * list key: lists.practitioners, lists.fees. Each row has id, name (its label) and each listed
     * field by field id: money/number as numbers, choices as their label, links as record ids (only
     * ids the linked list shows), files as photo URLs, hours by day like hours (only days with times;
     * a missing day is closed). A field with nothing in it is null: leave its line out (no hours set
     * means show no hours, never Closed). Only published records are there. A missing key is an empty list: always write (lists.fees ?? []).
     */
    lists: Record<string, ({ id: string; name: string } & Record<string, any>)[]>;
  };
  /**
   * Website contact or quote form: adds the visitor as a lead in the owner's app and to their
   * Enquiries inbox. Needs an email or phone. service is what they need, address where, and
   * details any other answers ({ "Budget": "5000", "Start": "June" }). Resolves a thank-you text
   * to show; throws with a message to show.
   */
  export function sendContact(fields: { name?: string; email?: string; phone?: string; message?: string; service?: string; address?: string; details?: Record<string, string | number | boolean> | string }): Promise<string>;
  /** Website: opens the booking page. */
  export function openBooking(): void;
  /**
   * Website: counts a moment on the page that isn't a link click ("Quiz started", "Quiz finished",
   * "Video played"). Link and button clicks are counted automatically. Once per visitor per name.
   */
  export function trackEvent(name: string): void;
  /**
   * Website: words the owner can change in the editor (click to type). Every heading, paragraph,
   * label and button text a visitor reads goes in one, with its own id (lower case, digits and _,
   * unique in the section: "hero_title", "season_2_text"). The words inside show until the owner
   * types their own. "as" is the element ("h1", "p", "span" by default…). Keep the words a plain
   * string inside it (no other elements).
   */
  export function SiteText(props: { id: string; as?: string; className?: string; style?: Record<string, string | number>; children?: string }): JSX.Element;
  /**
   * Website: a photo the owner can change (click it in the editor). src shows until they pick their
   * own (use useSite().images[n] or a stock photo); alt describes it.
   */
  export function SitePhoto(props: { id: string; src?: string; alt: string; className?: string; style?: Record<string, string | number>; loading?: "lazy" | "eager" }): JSX.Element;
  /** Website: the owner's words for this id, else fallback (alt text, aria-label, a library part's text prop). */
  export function useSiteText(id: string, fallback: string): string;
  /** Website: the owner's photo address for this id, else fallback (a background image, a library part's image prop). */
  export function useSitePhoto(id: string, fallback?: string): string | undefined;
  /** Website: spread on an element that shows useSitePhoto(id) (a banner with a background photo), so a click there in the editor changes that photo: <div {...sitePhotoSpot("banner")}>. */
  export function sitePhotoSpot(id: string): Record<string, string>;
  /**
   * Website: a repeating part (cards, seasons, steps) the owner can add to, remove from and reorder
   * in the editor. Pass the code's items; they come back in the owner's order, each with a key. Put
   * {...siteItem(id, item.key)} on each item's outer element and the key in its SiteText/SitePhoto
   * ids: const seasons = useSiteItems("seasons", SEASONS); seasons.map((s) => <div key={s.key}
   * {...siteItem("seasons", s.key)}><SiteText id={"season_" + s.key + "_title"}>{s.title}</SiteText></div>)
   */
  export function useSiteItems<T extends object>(id: string, items: T[]): (T & { key: string })[];
  /** Website: marks an item of a repeating part (useSiteItems), so the editor shows its move, copy and remove buttons. */
  export function siteItem(id: string, key: string): Record<string, string>;

  // ---- UI parts (styled like Tailor Waves; Tailwind classes also work everywhere) ----
  export function Card(props: { title?: ReactNode; actions?: ReactNode; className?: string; children?: ReactNode; padded?: boolean }): JSX.Element;
  export function Button(props: { variant?: "primary" | "ghost" | "danger" | "link"; size?: "sm" | "md"; type?: "button" | "submit"; disabled?: boolean; onClick?: () => void; className?: string; children?: ReactNode }): JSX.Element;
  export function Badge(props: { color?: string; children?: ReactNode; className?: string }): JSX.Element;
  /** A section that opens and closes with a chevron. */
  export function Collapsible(props: { title: ReactNode; defaultOpen?: boolean; actions?: ReactNode; className?: string; children?: ReactNode }): JSX.Element;
  export function Tabs(props: { tabs: { id: string; label: ReactNode; content: ReactNode }[]; defaultTab?: string; className?: string }): JSX.Element;
  export function Input(props: { value: string; onChange: (v: string) => void; placeholder?: string; type?: "text" | "email" | "tel" | "number" | "password"; label?: ReactNode; className?: string }): JSX.Element;
  export function Textarea(props: { value: string; onChange: (v: string) => void; placeholder?: string; rows?: number; label?: ReactNode; className?: string }): JSX.Element;
  /** Our dropdown (never the browser's). */
  export function Select(props: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; placeholder?: string; label?: ReactNode; className?: string }): JSX.Element;
  export function DateTimeInput(props: { value: string; onChange: (v: string) => void; withTime?: boolean; label?: ReactNode; className?: string }): JSX.Element;
  /** An inline form for a record (only when the design shows the form on the page itself — otherwise use openRecordForm). */
  export function RecordForm(props: { table: string; fields?: string[]; recordId?: string; submitLabel?: string; onSaved?: (record: RecordRow) => void; className?: string }): JSX.Element;
  /** Shows a file field's value: the photo, a video's still with a play button, or a chip for other files. Tap opens it full screen. A gallery value shows its first item (a cover). Set size/rounding with className. Empty: a soft image placeholder. */
  export function FileImage(props: { file: unknown; alt?: string; className?: string; fit?: "cover" | "contain"; onClick?: () => void }): JSX.Element;
  /** A grid of photos and videos (a gallery field's value); tap one to view all full screen. */
  export function Gallery(props: { files: unknown; className?: string; itemClassName?: string; empty?: ReactNode }): JSX.Element;
  /** Upload control for a file field: tap (phones offer the camera), drop or paste; uploads right away. multiple for gallery fields (onChange gets the whole list). accept defaults to photos and videos. */
  export function FileInput(props: { table: string; field: string; value: unknown; onChange: (v: FileValue | FileValue[] | null) => void; label?: ReactNode; accept?: string; multiple?: boolean; className?: string }): JSX.Element;
  /** THE kanban: cards can always be dragged to any spot in their column or another one (a new column saves "field"; the order is kept for the board, shared with the app's own board on that field); columns default to the field's options; a click opens the record's page. Never build a board by hand. */
  export function Board(props: { table: string; field: string; records: RecordRow[]; renderCard: (record: RecordRow) => ReactNode; columns?: { id: string; label: string; color?: string }[]; onCardClick?: (record: RecordRow) => void; className?: string }): JSX.Element;
  export function Spinner(props: { className?: string }): JSX.Element;
  export function Empty(props: { children?: ReactNode; className?: string }): JSX.Element;
  export function Icon(props: { name: string; className?: string }): JSX.Element;
}
`;
