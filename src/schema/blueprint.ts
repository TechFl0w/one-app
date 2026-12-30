import { ITEM_KEY, MAX_ITEMS } from "@/sandbox/siteItems";
import { z } from "zod";
import { BLUEPRINT_FORMAT, BlueprintFormatError, upgradeBlueprint } from "./blueprintFormat";
import { compiledFormula, formulaFields, FormulaError } from "@/engine/formula";

/**
 * The blueprint is a business's whole configuration: tables, fields, pages, layouts,
 * automations and connections. It is data, never code. See docs/architecture.md.
 *
 * Ids are stable and never shown to users; labels are free, editable text.
 */

// ---------- ids ----------

const idPattern = (prefix: string) =>
  z
    .string()
    .regex(new RegExp(`^${prefix}_[a-z0-9_]{1,60}$`), `must look like ${prefix}_something (lowercase, digits, _)`);

export const TableId = idPattern("tbl");
export const FieldId = idPattern("fld");
export const PageId = idPattern("pg");
export const BlockId = idPattern("blk");
export const AutomationId = idPattern("aut");
export const ConnectionId = idPattern("con");
export const DocumentId = idPattern("doc");

export const Label = z.string().trim().min(1).max(80);

// ---------- fields ----------

export const FIELD_TYPES = [
  "text",
  "long_text",
  "number",
  "money",
  "date",
  "datetime",
  "status",
  "choice",
  "person",
  "link",
  "file",
  "checkbox",
  "phone",
  "email",
  "formula",
  "rollup",
  "hours",
] as const;
export const FieldType = z.enum(FIELD_TYPES);
export type FieldType = z.infer<typeof FieldType>;

const ChoiceOption = z.strictObject({
  id: z.string().regex(/^opt_[a-z0-9_]{1,60}$/),
  label: Label,
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
});

const fieldBase = {
  id: FieldId,
  label: Label,
  required: z.boolean().optional(),
  description: z.string().max(500).optional(),
  /**
   * Private (alarm codes, lockbox codes, health notes): shown only when tapped, left out of
   * exports and of what the assistant reads unless it asks for that one record. Changes are in
   * the activity log like any other.
   */
  sensitive: z.boolean().optional(),
  /**
   * Owners and admins only: the values never reach staff (pay rates, costs, margins). The
   * database keeps them out of everything staff can read (src/engine/staffAccess.ts).
   */
  staffHidden: z.boolean().optional(),
  /**
   * No two records may share a value (text and email ignore case and spaces, phones compare
   * digits). Enforced by the database; text, email, phone and number fields only.
   */
  unique: z.boolean().optional(),
  /**
   * Filled in from the record a link points to when that link is chosen (still editable): a
   * labour line's price from the chosen rate, a job's address from its client.
   */
  fill: z.strictObject({ from: FieldId, field: FieldId }).optional(),
};

const SimpleField = z.strictObject({
  ...fieldBase,
  type: z.enum([
    "text",
    "long_text",
    "number",
    "date",
    "datetime",
    "person",
    "file",
    "checkbox",
    "phone",
    "email",
    "hours",
  ]),
  /** For number fields: the smallest / largest value allowed. */
  min: z.number().optional(),
  max: z.number().optional(),
  /** For file fields: a gallery (several photos/videos/files) instead of one file. */
  multiple: z.boolean().optional(),
});

const MoneyField = z.strictObject({
  ...fieldBase,
  type: z.literal("money"),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  /** Amounts are never negative unless the field is for credits/refunds and says so. */
  allowNegative: z.boolean().optional(),
  max: z.number().positive().optional(),
});

/**
 * A condition on a record's values (rollup filters, derived statuses). Dates may use "@today",
 * "@now", or "@today+30d" / "@today-7d" (days from today in the business's timezone).
 */
export const RollupWhere = z.strictObject({
  field: FieldId,
  op: z.enum(["eq", "neq", "gt", "gte", "lt", "lte", "empty", "not_empty"]),
  value: z.union([z.string().max(200), z.number(), z.boolean()]).optional(),
});

const OptionId = z.string().regex(/^opt_[a-z0-9_]{1,60}$/);

/**
 * A status that follows the record's own values instead of being set by hand: the first rule
 * whose conditions all hold picks the option, else `otherwise`. Worked out whenever records are
 * read (like rollups), so it can never drift from the dates it describes — e.g. a lease is
 * "upcoming" before its start, "active" while today is inside the term, "ending" in its last 30
 * days and "ended" after. Rules may use other computed fields (rollups) of the same record.
 */
export const DeriveRules = z.strictObject({
  rules: z.array(z.strictObject({ when: z.array(RollupWhere).min(1).max(5), option: OptionId })).min(1).max(12),
  otherwise: OptionId.optional(),
});
export type DeriveRules = z.infer<typeof DeriveRules>;

const ChoiceField = z.strictObject({
  ...fieldBase,
  type: z.enum(["status", "choice"]),
  options: z.array(ChoiceOption).min(1),
  multiple: z.boolean().optional(),
  derive: DeriveRules.optional(),
});

const LinkField = z.strictObject({
  ...fieldBase,
  type: z.literal("link"),
  to: TableId,
  multiple: z.boolean().optional(),
  /**
   * Narrows this picker by another link on the same record: a pet picker narrowed by the chosen
   * owner is { field: "fld_owner", via: "fld_pet_owner" } (the pet's own link to its owner).
   * Worked out from the setup when left out (src/engine/hierarchy.ts); false turns it off.
   */
  narrowBy: z.union([z.literal(false), z.strictObject({ field: FieldId, via: FieldId })]).optional(),
});

/** How a computed number is shown. */
export const NumberFormat = z.enum(["number", "money", "percent"]);

/**
 * A number worked out from the record's other values on every read (src/engine/formula.ts):
 * "fld_qty * fld_unit_price", "fld_total - fld_paid", "round(fld_hours * fld_rate, 2)".
 */
const FormulaField = z.strictObject({
  ...fieldBase,
  type: z.literal("formula"),
  expression: z.string().min(1).max(2000),
  format: NumberFormat.optional(),
});


/**
 * A value computed from linked records whenever records are read (never stored, never stale).
 * Without `from`: `via` is a link field on this table (e.g. a booking's service price).
 * With `from`: the records of table `from` whose link field `via` points at this record (e.g. a
 * room's maintenance jobs). `where` narrows them; `latest` takes `field` from the newest one
 * (by `sortBy`, default when created).
 */
const RollupField = z.strictObject({
  ...fieldBase,
  type: z.literal("rollup"),
  from: TableId.optional(),
  via: FieldId,
  field: FieldId,
  agg: z.enum(["sum", "count", "avg", "min", "max", "latest"]),
  where: z.array(RollupWhere).max(5).optional(),
  sortBy: FieldId.optional(),
  /** How the number shows; by default like the field it adds up (money stays money). */
  format: NumberFormat.optional(),
});

export const Field = z.discriminatedUnion("type", [
  SimpleField,
  MoneyField,
  ChoiceField,
  LinkField,
  FormulaField,
  RollupField,
]);

/** Fields nobody types into: worked out on every read (rollups, formulas, derived statuses). */
export const isComputedField = (f: { type: string; derive?: unknown }) => f.type === "rollup" || f.type === "formula" || !!f.derive;

export type Field = z.infer<typeof Field>;

export const Table = z.strictObject({
  id: TableId,
  label: Label,
  fields: z.array(Field),
  primaryField: FieldId.optional(),
  /** What clicking one of its records does: open the record's own page (default) or a quick edit pop-up (small things like invoice lines). */
  openIn: z.enum(["page", "modal"]).optional(),
  /**
   * What staff can do with its records (owners and admins can always do everything): edit
   * (default), view (read only), own (only records they added), hidden (none). Enforced by the
   * database; see src/engine/staffAccess.ts.
   */
  staffAccess: z.enum(["edit", "view", "own", "hidden"]).optional(),
});
export type Table = z.infer<typeof Table>;

// ---------- layout ----------

export const GRID_COLUMNS = 12;

export const BLOCK_TYPES = [
  "table",
  "board",
  "calendar",
  "gallery",
  "form",
  "number",
  "chart",
  "list",
  "messages",
  "buttons",
  "notes",
  /** On a record page: the record's own fields, with Edit. */
  "details",
  /** On a record page of a quote or invoice: the document as the customer sees it, with Send. */
  "document",
  /** On a record page: what happened to the record and the records under it (lines, payments). */
  "activity",
  /** The greeting at the top of a page: hello, today's date, a line of live counts, quick add buttons. */
  "header",
  /** A generated component (blueprint.components), rendered in the browser sandbox. */
  "custom",
  /** A punch clock: each person with one tap to clock in or out (src/engine/timeClock.ts). */
  "clock",
] as const;
export const BlockType = z.enum(BLOCK_TYPES);
export type BlockType = z.infer<typeof BlockType>;

export const FILTER_OPS = ["eq", "neq", "gt", "gte", "lt", "lte", "contains", "empty", "not_empty"] as const;
export const FilterOp = z.enum(FILTER_OPS);
export type FilterOp = z.infer<typeof FilterOp>;

/**
 * Date tokens resolved at query time in the business timezone. With `eq` on a date/datetime
 * field, `@today` etc. mean "within that day/week/month".
 */
export const DATE_TOKENS = ["@today", "@tomorrow", "@yesterday", "@this_week", "@this_month", "@now"] as const;

export const BlockFilter = z.strictObject({
  field: FieldId,
  op: FilterOp,
  value: z.union([z.string().max(200), z.number(), z.boolean()]).optional(),
});
export type BlockFilter = z.infer<typeof BlockFilter>;

export const DataSource = z.strictObject({
  table: TableId,
  filters: z.array(BlockFilter).max(20).optional(),
  sort: z
    .array(z.strictObject({ field: z.union([FieldId, z.enum(["_created_at", "_updated_at"])]), dir: z.enum(["asc", "desc"]) }))
    .optional(),
  groupBy: FieldId.optional(),
  agg: z.enum(["sum", "count", "avg", "min", "max"]).optional(),
  field: FieldId.optional(),
});
export type DataSource = z.infer<typeof DataSource>;

export const Block = z
  .strictObject({
    id: BlockId,
    type: BlockType,
    source: DataSource.optional(),
    x: z.int().min(0).max(GRID_COLUMNS - 1),
    y: z.int().min(0),
    w: z.int().min(1).max(GRID_COLUMNS),
    h: z.int().min(1).max(50),
    options: z.record(z.string(), z.unknown()).optional(),
  })
  .refine((b) => b.x + b.w <= GRID_COLUMNS, {
    message: `block must fit in ${GRID_COLUMNS} columns (x + w <= ${GRID_COLUMNS})`,
    path: ["w"],
  });
export type Block = z.infer<typeof Block>;

export const Layout = z.strictObject({
  columns: z.literal(GRID_COLUMNS),
  blocks: z.array(Block),
});
export type Layout = z.infer<typeof Layout>;

/** `device:phone|tablet|desktop` or `user:<uuid>` */
export const LayoutKey = z.union([
  z.enum(["device:phone", "device:tablet", "device:desktop"]),
  z.templateLiteral(["user:", z.uuid()]),
]);
export type LayoutKey = z.infer<typeof LayoutKey>;

export const Page = z.strictObject({
  id: PageId,
  label: Label,
  icon: z.string().max(40).optional(),
  menuOrder: z.int().min(0),
  hidden: z.boolean(),
  layout: Layout,
  layoutOverrides: z.partialRecord(LayoutKey, z.strictObject({ blocks: z.array(Block) })).optional(),
  /**
   * A record page: the page every record of this table opens (/r/<table>/<record>). Not in the
   * menu. Its blocks can use the filter value "@record" (e.g. jobs whose vehicle eq @record),
   * a "details" block shows the record, and generated components get useProps().recordId.
   */
  recordOf: TableId.optional(),
  /** A live count next to the page in the menu ("4", "1 late"): records matching source.filters. */
  badge: z
    .strictObject({
      source: DataSource,
      /** Shown after the number ("late", "low"). */
      label: z.string().max(20).optional(),
      tone: z.lazy(() => Tone).optional(),
    })
    .optional(),
  /**
   * In the menu only once a table has this many records: a Team or Practitioners page shows when a
   * business has two or more people, and stays out of a one-person business's way. The page itself
   * still opens, and Edit mode always lists it.
   */
  showWhen: z.strictObject({ table: TableId, atLeast: z.int().min(2).max(1000) }).optional(),
});
export type Page = z.infer<typeof Page>;

/** Colour families blocks and badges use (KPI tiles, list headers, menu counts). */
export const TONES = ["accent", "red", "amber", "blue", "purple", "neutral"] as const;
export const Tone = z.enum(TONES);
export type Tone = z.infer<typeof Tone>;

// ---------- automations ----------

export const TRIGGER_TYPES = [
  "record_created",
  "record_updated",
  "status_changed",
  "date_reached",
  "schedule",
  "form_submitted",
  "message_received",
  "connector_event",
  "button_pressed",
] as const;

export const ACTION_TYPES = [
  "create_record",
  "update_record",
  "send_message",
  "notify",
  "assign",
  "generate_document",
  "call_connector",
  "wait",
  "ai_step",
  "approval",
  /** Run a generated server function (blueprint.functions) with the record. */
  "run_function",
] as const;

export const Trigger = z.looseObject({
  type: z.enum(TRIGGER_TYPES),
  table: TableId.optional(),
  field: FieldId.optional(),
});

export const Condition = z.strictObject({
  field: FieldId,
  op: FilterOp,
  value: z.unknown().optional(),
});

export const Action = z.looseObject({
  type: z.enum(ACTION_TYPES),
});

/**
 * Checks that look beyond the triggering record, evaluated when the job runs.
 * no_upcoming_booking: skip if the client already has a future booking (rebooking nudges).
 */
export const AUTOMATION_GUARDS = ["no_upcoming_booking"] as const;

export const Automation = z.strictObject({
  id: AutomationId,
  label: Label,
  enabled: z.boolean(),
  trigger: Trigger,
  conditions: z.array(Condition),
  guards: z.array(z.enum(AUTOMATION_GUARDS)).optional(),
  actions: z.array(Action).min(1),
});
export type Automation = z.infer<typeof Automation>;

// ---------- connections / modules ----------

export const Connection = z.strictObject({
  id: ConnectionId,
  provider: z.enum(["stripe", "resend", "twilio", "google_calendar", "square", "etsy"]),
  status: z.enum(["not_connected", "pending", "connected", "error"]),
});
export type Connection = z.infer<typeof Connection>;

export const MODULES = ["bookings", "payments", "messaging", "orders", "inventory", "documents"] as const;
export const Module = z.enum(MODULES);

// ---------- blueprint ----------

/** A booking page on another site (Jane App, Calendly, Acuity…): https, on a real host name. */
export const BookingUrl = z.url({ protocol: /^https$/, hostname: /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i }).max(500);

export const BusinessInfo = z.strictObject({
  name: Label,
  type: z.string().regex(/^[a-z0-9_]{1,40}$/),
  timezone: z.string().min(1).max(64),
  /** Where review requests send customers (e.g. the Google review link). */
  reviewUrl: z.url({ protocol: /^https$/ }).max(500).optional(),
  /** ISO 4217 code used for prices without their own currency (e.g. CAD, USD, EUR). */
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  /**
   * While the business is being set up (ISO time; set when it's created), setup changes apply
   * without asking — only deleting tables or fields still waits for the owner.
   */
  setupUntil: z.iso.datetime().optional(),
  /**
   * What the owner asked for at sign-up that the template's options didn't cover ("What should it
   * handle?" › Other), still to build. The assistant builds it, then clears it.
   */
  asked: z.string().max(300).optional(),
  /** Shown on the booking page and website: where to find the business and how to reach it. */
  address: z.string().max(300).optional(),
  phone: z.string().max(40).optional(),
  /** How clients reach the business (on quotes and invoices). */
  email: z.email().max(254).optional(),
  website: z.string().max(200).optional(),
  /** The business's own pages on Instagram, Facebook, TikTok and the like (shown at the foot of the website). */
  socials: z.array(z.url({ protocol: /^https$/ }).max(300)).max(8).optional(),
  /** Sales-tax registration shown on invoices, e.g. "GST/HST 123456789 RT0001". */
  taxNumber: z.string().max(60).optional(),
  /** Uploaded images (file paths in the business's storage) for the booking page and website. */
  logo: z.strictObject({ path: z.string().min(1).max(500), name: z.string().max(255) }).optional(),
  /**
   * How the logo is drawn: a mark in a square or a circle, or a wide (horizontal) logo that has the
   * name in it, shown whole and in place of the name. Absent: the website template decides the corners.
   */
  logoShape: z.enum(["square", "round", "wide"]).optional(),
  cover: z.strictObject({ path: z.string().min(1).max(500), name: z.string().max(255) }).optional(),
  /** Sales tax the business charges (GST, HST, VAT), in percent; 0/absent = none. */
  taxRate: z.number().min(0).max(30).optional(),
  taxName: z.string().max(20).optional(),
  /**
   * Where the owner says they've put their booking link (guided steps in Settings › Integrations):
   * the Book button on their Google Business Profile, their Instagram profile, their Facebook page.
   */
  listings: z.strictObject({ google: z.boolean().optional(), instagram: z.boolean().optional(), facebook: z.boolean().optional() }).optional(),
  /**
   * The business books on another site (Jane App, Calendly…): every Book button on the website and
   * landing pages opens it in a new tab, instead of Tailor Waves' booking page (engine/bookingLinks).
   */
  bookingUrl: BookingUrl.optional(),
  /** Booking links of single services or team members, by their record id (a practitioner's own Jane App page). Their cards open these. */
  bookingUrls: z
    .record(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), BookingUrl)
    .refine((m) => Object.keys(m).length <= 200, "At most 200 booking links")
    .optional(),
  /**
   * The industry module this app is for (one per business, see src/modules): its id ("<author>/<name>")
   * and the version it was built from. Absent on apps made before modules: guessed from the app.
   */
  module: z.strictObject({ id: z.string().regex(/^[a-z0-9-]{1,40}\/[a-z0-9_-]{1,40}$/), version: z.int().min(1).max(10_000) }).optional(),
});

// ---------- scheduling (bookings) ----------

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "time like 09:30");
/** Opening/working hours per weekday: { mon: [["09:00","12:00"],["13:00","17:00"]], … }. Missing day = closed. */
export const WeeklyHours = z
  .partialRecord(z.enum(WEEKDAYS), z.array(z.tuple([HHMM, HHMM])).max(6))
  .refine((h) => Object.values(h).every((ranges) => ranges!.every(([a, b]) => a < b)), "each range must end after it starts");
export type WeeklyHours = z.infer<typeof WeeklyHours>;

export const BOOKING_STATES = ["requested", "held", "confirmed", "checked_in", "completed", "paid", "cancelled", "no_show"] as const;
export type BookingState = (typeof BOOKING_STATES)[number];

/**
 * Which tables/fields play which role in bookings, plus booking rules. Everything is referenced
 * by id, so owners can rename freely. See docs/booking-engine.md.
 */
export const Scheduling = z.strictObject({
  bookings: z.strictObject({
    table: TableId,
    start: FieldId,
    end: FieldId,
    service: FieldId,
    practitioner: FieldId,
    resource: FieldId.optional(),
    client: FieldId,
    status: FieldId,
    holdUntil: FieldId.optional(),
    amount: FieldId.optional(),
  }),
  services: z.strictObject({
    table: TableId,
    duration: FieldId,
    price: FieldId.optional(),
    bufferBefore: FieldId.optional(),
    bufferAfter: FieldId.optional(),
    /** Link (multiple) to practitioners who can do it; empty = anyone. */
    practitioners: FieldId.optional(),
    /** Choice field matched by option label against resources.type. */
    resourceType: FieldId.optional(),
    /** Checkbox: shown on the public booking page (missing field = all shown). */
    online: FieldId.optional(),
    /** For the booking page: a choice to group services by, a photo, a short description. */
    category: FieldId.optional(),
    photo: FieldId.optional(),
    description: FieldId.optional(),
  }),
  practitioners: z.strictObject({ table: TableId, hours: FieldId.optional(), maxPerDay: FieldId.optional(), online: FieldId.optional(), photo: FieldId.optional() }),
  /**
   * Bookings made *for* something the client has — a pet, a car, a child. The booking page asks
   * "Which pet?" (by name; new ones are added under the client), and the booking links to it.
   */
  for: z
    .strictObject({
      table: TableId,
      /** The booking's link to it. */
      booking: FieldId,
      /** Its link to the client (a pet's owner). */
      client: FieldId,
      /** Its name. */
      name: FieldId,
      /** A choice (a dog's size) that picks the service variant. */
      kind: FieldId.optional(),
      /** Other fields to ask when it's new (breed, notes). */
      ask: z.array(FieldId).max(6).optional(),
      /** What one is called on the booking page ("pet", "vehicle"); default: the table's name. */
      label: z.string().min(1).max(40).optional(),
    })
    .optional(),
  /**
   * Duration and price that depend on that kind (a small dog 90 min for $75, a giant one 150
   * min for $120): one row per service and kind. Without a matching row the service's own apply.
   */
  variants: z
    .strictObject({ table: TableId, service: FieldId, kind: FieldId, duration: FieldId, price: FieldId.optional() })
    .optional(),
  /**
   * What must be true before an online booking ("vaccines valid on the appointment date",
   * "waiver signed"). Checked on the "for" record or the client; the page asks for what's missing.
   */
  requirements: z
    .array(
      z.strictObject({
        on: z.enum(["for", "client"]),
        field: FieldId,
        /** checked: a ticked checkbox; filled: any value (a file, a text); valid_on_date: a date on or after the appointment's day. */
        rule: z.enum(["checked", "filled", "valid_on_date"]),
        /** What the client reads when it's missing ("Rabies vaccine valid on the day"). */
        label: z.string().min(1).max(160),
      }),
    )
    .max(8)
    .optional(),
  resources: z.strictObject({ table: TableId, type: FieldId.optional() }).optional(),
  timeOff: z.strictObject({ table: TableId, who: FieldId, start: FieldId, end: FieldId }).optional(),
  clients: z.strictObject({ table: TableId, name: FieldId, email: FieldId.optional(), phone: FieldId.optional() }),
  hours: WeeklyHours,
  rules: z.strictObject({
    slotStepMin: z.int().min(5).max(240),
    minNoticeMin: z.int().min(0).max(60 * 24 * 30),
    horizonDays: z.int().min(1).max(365),
    holdMin: z.int().min(1).max(240),
    cancelWindowHours: z.int().min(0).max(24 * 14),
    /** New online bookings start confirmed instead of requested. */
    autoConfirm: z.boolean(),
  }),
  /**
   * Online bookings ask for a deposit (when Stripe is connected): a percent of the price or a
   * fixed amount. The booking is held until paid (needs statuses.held and bookings.holdUntil).
   */
  deposit: z.strictObject({ kind: z.enum(["percent", "fixed"]), value: z.number().positive().max(100_000) }).optional(),
  /** Option ids of the bookings status field for each lifecycle state (unmapped states are unused). */
  statuses: z.partialRecord(z.enum(BOOKING_STATES), z.string().regex(/^opt_[a-z0-9_]{1,60}$/)),
});
export type Scheduling = z.infer<typeof Scheduling>;

// ---------- generated code ----------

export const ComponentId = z.string().regex(/^cmp_[a-z0-9_]{1,60}$/);
export const MAX_COMPONENT_SOURCE = 60_000;
export const MAX_COMPONENT_COMPILED = 120_000;

/** What a website library part is, for the Library tab's groups and the assistant's choice. */
export const LIBRARY_KINDS = ["header", "footer", "button", "card", "section", "other"] as const;
/** A library part's import name: one word in PascalCase, like BookButton. */
export const LibraryPartName = z.string().regex(/^[A-Z][A-Za-z0-9]{1,40}$/, "one word in PascalCase, like BookButton");
export const LibraryPart = z.strictObject({
  kind: z.enum(LIBRARY_KINDS),
  name: LibraryPartName,
  /** What it's for and its props, in one or two lines (the assistant reads this before using it). */
  description: z.string().max(300).optional(),
});
export type LibraryPart = z.infer<typeof LibraryPart>;

/**
 * A component the AI wrote for this business (docs/generated-code.md). `source` is the TSX the AI
 * wrote; `compiled` is what our server produced from it (never supplied by the AI).
 */
export const Component = z.strictObject({
  id: ComponentId,
  label: Label,
  source: z.string().min(1).max(MAX_COMPONENT_SOURCE),
  compiled: z.string().min(1).max(MAX_COMPONENT_COMPILED),
  /** Tailwind CSS for the classes it uses, built at save; without it the frame compiles in the browser. */
  css: z.string().max(200_000).optional(),
  /**
   * Website only: this component is a part in the site's library (a header, a button, a section…).
   * Other website components use it with import { <name> } from "@site/library", so changing it
   * changes every page that shows it.
   */
  library: LibraryPart.optional(),
  /** The library parts its source imports, by name (set by our server when it's compiled, never by the AI). */
  uses: z.array(LibraryPartName).max(40).optional(),
});
export type Component = z.infer<typeof Component>;

// ---------- theme ----------

/** Google Fonts the app can switch to (loaded on demand). */
export const THEME_FONTS = ["Plus Jakarta Sans", "Inter", "DM Sans", "Manrope", "Outfit", "Poppins", "Nunito", "Work Sans", "Space Grotesk", "Lora", "Playfair Display", "Fraunces", "DM Serif Display", "Libre Baskerville"] as const;
const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "a colour like #0E4F63");

/** The business's look: colours, fonts and shape. Applies to the app and to generated components. */
export const Theme = z.strictObject({
  colors: z
    .strictObject({ ground: Hex, card: Hex, ink: Hex, muted: Hex, line: Hex, accent: Hex, accentHover: Hex, accentTint: Hex })
    .partial()
    .optional(),
  font: z.enum(THEME_FONTS).optional(),
  headingFont: z.enum(THEME_FONTS).optional(),
  /** Card corner radius in px (buttons stay 6px unless squareButtons, which follows the card radius up to 12px). */
  radius: z.int().min(0).max(32).optional(),
  squareButtons: z.boolean().optional(),
  /** Where the page menu lives: a sidebar (default), a bar along the top, or only a menu button. */
  menu: z.enum(["side", "top", "minimal"]).optional(),
});
export type Theme = z.infer<typeof Theme>;

export const FunctionId = z.string().regex(/^fn_[a-z0-9_]{1,60}$/);
/** An outside host a function may call, e.g. "api.goshippo.com" (no wildcards except a leading "*."). */
export const Host = z.string().regex(/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/).max(253);

/**
 * Server code the AI wrote for this business (docs/generated-code.md): runs in an isolated VM,
 * reaches only `hosts` (plus Tailor Waves' own API), and gets the business's API keys injected by the
 * VM's firewall — the code never sees them.
 */
export const ServerFunction = z.strictObject({
  id: FunctionId,
  label: Label,
  source: z.string().min(1).max(MAX_COMPONENT_SOURCE),
  compiled: z.string().min(1).max(MAX_COMPONENT_COMPILED),
  hosts: z.array(Host).max(20),
  /** Can be called from outside at /api/hooks/<business>/<id> (e.g. a payment provider's webhook). */
  webhook: z.boolean().optional(),
});
export type ServerFunction = z.infer<typeof ServerFunction>;

/**
 * A document customers receive: a quote (scope of work they accept online) or an invoice (they
 * pay online). It maps onto ordinary tables — the document's own record, its lines, its
 * customer — so totals, statuses and history stay plain data (docs/documents.md).
 */
export const DocumentDef = z.strictObject({
  id: DocumentId,
  kind: z.enum(["quote", "invoice"]),
  /** "Quote", "Estimate", "Invoice". */
  label: Label,
  table: TableId,
  /** Tax rate field (percent) filled with the business's tax rate on new documents. */
  taxRate: FieldId.optional(),
  /** Text field that gets the next number ("Q-0007") when a record is created without one. */
  number: FieldId.optional(),
  prefix: z.string().max(10).optional(),
  /** Link to the customer (their name, email and phone are read from that record). */
  customer: FieldId,
  /** Short title, the scope of work / notes, and terms shown at the bottom. */
  title: FieldId.optional(),
  intro: FieldId.optional(),
  terms: FieldId.optional(),
  /** More of the record's fields shown on the document, under the dates (a timeline, a site). */
  show: z.array(FieldId).max(12).optional(),
  /** Default small print (terms) when the record's own terms field is empty. */
  footer: z.string().max(2000).optional(),
  /** A short note to the client on every one of these (a thank-you, what happens next). */
  notes: z.string().max(1000).optional(),
  /**
   * Days a new quote stays valid / a new invoice has to be paid: fills the due date on create.
   * Unset: 30 for quotes, 14 for invoices; 0: leave it empty.
   */
  dueDays: z.int().min(0).max(365).optional(),
  /** Dates: issued (defaults to the created date), due (invoices) / valid until (quotes). */
  issued: FieldId.optional(),
  due: FieldId.optional(),
  /** Date field set when it's first sent to the customer (statuses derive from it). */
  sent: FieldId.optional(),
  lines: z.strictObject({
    table: TableId,
    /** The line's link to the document. */
    via: FieldId,
    description: FieldId,
    qty: FieldId.optional(),
    unit: FieldId.optional(),
    price: FieldId.optional(),
    total: FieldId,
    /** Optional grouping ("Labour", "Materials"). */
    group: FieldId.optional(),
  }),
  totals: z.strictObject({
    subtotal: FieldId.optional(),
    tax: FieldId.optional(),
    total: FieldId,
    paid: FieldId.optional(),
    balance: FieldId.optional(),
  }),
  /** Quotes: the customer accepts (or declines) online; these date/text fields record it. */
  accept: z
    .strictObject({
      acceptedOn: FieldId,
      acceptedBy: FieldId.optional(),
      declinedOn: FieldId.optional(),
    })
    .optional(),
  /** Invoices: the customer pays online; a paid payment is added as a record here. */
  pay: z
    .strictObject({
      table: TableId,
      via: FieldId,
      amount: FieldId,
      date: FieldId,
      title: FieldId.optional(),
      method: FieldId.optional(),
      /** Option id of the method field for card payments. */
      card: z.string().optional(),
    })
    .optional(),
  /** Invoices made from an accepted quote: the quote document, and this table's link to it. */
  from: z.strictObject({ document: DocumentId, link: FieldId }).optional(),
  /**
   * Invoices for work done (visits, hours): "Invoice November for Hannah" adds every finished
   * visit of that client in the period that isn't on an invoice yet, and links each to it.
   */
  bill: z
    .strictObject({
      table: TableId,
      /** The work's link to the customer, its date, a line description and its amount. */
      customer: FieldId,
      date: FieldId,
      description: FieldId.optional(),
      amount: FieldId,
      /** The work's link to the invoice it's on (empty = not invoiced yet). */
      invoice: FieldId,
      /** Which work counts as done (status eq Done); all of it when left out. */
      done: z.array(RollupWhere).max(5).optional(),
    })
    .optional(),
});
export type DocumentDef = z.infer<typeof DocumentDef>;

/** Quote and invoice layouts (docs/documents.md). */
export const DOCUMENT_TEMPLATES = ["classic", "bold", "minimal"] as const;

/**
 * How the business's quotes and invoices look: one layout for all of them, its colour and font,
 * what shows on the paper, and the shop-wide payment details and footer. Each value falls back
 * to the business theme, then to the standard look.
 */
export const DocumentStyle = z.strictObject({
  template: z.enum(DOCUMENT_TEMPLATES).optional(),
  accent: Hex.optional(),
  font: z.enum(THEME_FONTS).optional(),
  /** The logo (when one is uploaded) or the business name in large type. */
  logo: z.enum(["logo", "name", "both"]).optional(),
  show: z
    .strictObject({
      address: z.boolean(),
      phone: z.boolean(),
      email: z.boolean(),
      website: z.boolean(),
      taxNumber: z.boolean(),
      clientContact: z.boolean(),
      /** Qty and unit price columns: when a line needs them, always, or never. */
      columns: z.enum(["auto", "always", "never"]),
    })
    .partial()
    .optional(),
  /** How to pay other than the online link (e-transfer address, cheques payable to…), on invoices. */
  payment: z.string().max(1000).optional(),
  /** One line at the very bottom of every page. */
  footer: z.string().max(300).optional(),
  /** Paper size on screen and in print. Unset: Letter for US and Canadian dollars, A4 elsewhere. */
  paper: z.enum(["letter", "a4"]).optional(),
});
export type DocumentStyle = z.infer<typeof DocumentStyle>;

/**
 * Work or charges that repeat while a plan runs: rent every week, a membership every month, a
 * cleaning every 2 weeks on Tuesday at 9. Tailor Waves creates each record ahead of time (leadDays),
 * from the start until the end, only while `when` holds (signed, not cancelled) — never twice
 * for one date, and a visit that was deleted (skipped) isn't made again. Future records follow
 * edits to the plan (copied fields, amount) and are removed when the plan ends or stops.
 */
export const RecurringCharge = z.strictObject({
  id: z.string().regex(/^rec_[a-z0-9_]{1,60}$/),
  label: Label,
  /** The plan (rental, membership, cleaning plan) and its fields. */
  table: TableId,
  amount: FieldId.optional(),
  /** "week", "2weeks", "4weeks", "month", or a choice field whose chosen option says weekly / every 2 weeks / monthly. */
  every: z.union([z.enum(["week", "2weeks", "4weeks", "month"]), FieldId]),
  /** First date (a date-and-time keeps that time of day on every visit). */
  start: FieldId,
  end: FieldId.optional(),
  when: z.array(RollupWhere).max(5).optional(),
  /** Where the records go: their table, link back to the plan, amount and date fields. */
  charges: z.strictObject({ table: TableId, via: FieldId, amount: FieldId.optional(), due: FieldId }),
  /** Plan fields copied onto every record (client, address, crew, service). */
  copy: z.array(z.strictObject({ from: FieldId, to: FieldId })).max(12).optional(),
  /** Days ahead each record is created (default 3; visits usually 21 so the schedule shows them). */
  leadDays: z.int().min(0).max(62).optional(),
});
export type RecurringCharge = z.infer<typeof RecurringCharge>;

// ---------- public website ----------

const SiteImage = z.strictObject({ path: z.string().min(1).max(500), name: z.string().max(255) });
/** An editable part of a custom website section: <SiteText id="hero_title">, <SitePhoto id="hero">. */
export const SiteContentKey = z.string().regex(/^[a-z][a-z0-9_]{0,48}$/);
/** A page of the website besides the home page (lp_…). */
export const SitePageId = z.string().regex(/^lp_[a-z0-9_]{1,40}$/);
const sectionBase = {
  id: z.string().regex(/^sec_[a-z0-9_]{1,40}$/),
  title: z.string().max(120).optional(),
  /** Kept on the page but not shown to visitors (the owner sees it as a thin strip to bring back). */
  hidden: z.boolean().optional(),
  /** The section's ground: white, a soft tint of the brand colour, or the brand colour itself. Unset: the template's own. */
  ground: z.enum(["white", "soft", "brand"]).optional(),
};
/** A lucide icon by its name ("leaf", "phone-call"). */
const IconName = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(60);
/** A team member's or service's record id whose own booking link a section's Book button opens. */
const BookWith = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

/**
 * One part of the business's public website, top to bottom. Live sections (services, team,
 * hours, booking) read the business's own data, so a price changed in the app is changed on the
 * site; the rest is the owner's words and photos.
 */
export const SiteSection = z.discriminatedUnion("type", [
  z.strictObject({
    ...sectionBase,
    type: z.literal("hero"),
    subtitle: z.string().max(300).optional(),
    image: SiteImage.optional(),
    cta: z.enum(["book", "contact", "call"]).optional(),
    /** The main button's own words (default: "Book online", "Get a quote"…). */
    button: z.string().max(40).optional(),
    /** Facts under the opening the owner took off (town, open days, booking or quotes, phone). */
    hideFacts: z.array(z.enum(["place", "open", "book", "call"])).max(4).optional(),
    /** A team member's or service's record id: the Book button opens their own booking link (business.bookingUrls), as on a practitioner's page. */
    bookWith: BookWith.optional(),
  }),
  z.strictObject({
    ...sectionBase,
    type: z.literal("services"),
    intro: z.string().max(500).optional(),
    /** A page with more about a service, by the service's id: its card links there. */
    pages: z.record(z.string().max(80), SitePageId).optional(),
    /** A page with all of it: on other pages the section shows a few and links there ("See all"). */
    page: SitePageId.optional(),
  }),
  z.strictObject({
    ...sectionBase,
    type: z.literal("team"),
    intro: z.string().max(500).optional(),
    /** A page about a team member, by their record id: their card links there. */
    pages: z.record(z.string().max(80), SitePageId).optional(),
  }),
  /** `page`: a page with the whole story; elsewhere the section shows its first paragraph and links there. */
  z.strictObject({
    ...sectionBase,
    type: z.literal("about"),
    text: z.string().max(3000),
    image: SiteImage.optional(),
    /** How big the picture shows beside the words: small, medium (unset: half the width) or large. */
    imageSize: z.enum(["small", "medium", "large"]).optional(),
    page: SitePageId.optional(),
  }),
  z.strictObject({ ...sectionBase, type: z.literal("gallery"), images: z.array(SiteImage).max(24), page: SitePageId.optional() }),
  z.strictObject({ ...sectionBase, type: z.literal("reviews"), quotes: z.array(z.strictObject({ text: z.string().max(600), name: z.string().max(80) })).max(12), link: z.boolean().optional(), page: SitePageId.optional() }),
  z.strictObject({ ...sectionBase, type: z.literal("banner"), text: z.string().max(300), tone: z.enum(["accent", "amber", "neutral"]).optional() }),
  /** Opening hours and how to find the business: `opening` (from their old website) when set, else the booking hours. */
  z.strictObject({ ...sectionBase, type: z.literal("hours"), opening: WeeklyHours.optional() }),
  z.strictObject({ ...sectionBase, type: z.literal("contact"), intro: z.string().max(500).optional() }),
  /** A few short points side by side ("What to expect"), or numbered steps ("How it works"). */
  z.strictObject({
    ...sectionBase,
    type: z.literal("features"),
    intro: z.string().max(500).optional(),
    /** `page`: a page with more about this card (its "Read more" link). */
    items: z
      .array(
        z.strictObject({
          title: z.string().max(80),
          text: z.string().max(600),
          page: SitePageId.optional(),
          /** An icon of the owner's choice from the icon library (default: one picked from the words). */
          icon: IconName.optional(),
          /** A photo on top of the card instead of an icon. */
          image: SiteImage.optional(),
          /** Short points under the words (what's included), shown as a numbered list in rows. */
          points: z.array(z.string().max(160)).max(8).optional(),
          /** A price or a time beside the title ("$225", "2:00 – 7:00 pm"), shown in the list layout. */
          price: z.string().max(40).optional(),
        }),
      )
      .max(12),
    numbered: z.boolean().optional(),
    /**
     * `rows`: one item per row, its photo and words side by side, alternating (a services page).
     * `list`: a tidy list, the title (and a small line under it) on the left and its price on the
     * right (fees, a price list, opening hours). Default: cards.
     */
    layout: z.enum(["cards", "rows", "list"]).optional(),
    /** Questions and answers (title is the question, text the answer). */
    questions: z.boolean().optional(),
    /** A page with all of it: on other pages the section shows a few and links there ("See all"). */
    page: SitePageId.optional(),
  }),
  /**
   * Recent work: cards with a photo, a title and a short write-up. Visitors click a card to read
   * the whole story with the big photo.
   */
  z.strictObject({
    ...sectionBase,
    type: z.literal("work"),
    intro: z.string().max(500).optional(),
    /** `page`: the piece's own page; a click opens it instead of the story popup. */
    items: z.array(z.strictObject({ title: z.string().max(80), text: z.string().max(2000), image: SiteImage.optional(), page: SitePageId.optional() })).max(12),
    /** A page with all the work: the section links to it ("See all our work"). */
    page: SitePageId.optional(),
  }),
  /** A closing band with one big button: book, get in touch or call. */
  z.strictObject({ ...sectionBase, type: z.literal("cta"), text: z.string().max(300).optional(), cta: z.enum(["book", "contact", "call"]).optional(), button: z.string().max(40).optional(), image: SiteImage.optional(), bookWith: BookWith.optional() }),
  /**
   * Anything the fixed sections can't do: a section (or, with `chrome: "none"`, the whole page) the
   * assistant wrote as a component, in any look — its own layout, colours and fonts. It runs in the
   * sandbox like every generated screen, and only sees what the site already shows (useSite()).
   */
  z.strictObject({
    ...sectionBase,
    type: z.literal("custom"),
    component: ComponentId,
    props: z.record(z.string(), z.unknown()).optional(),
    /** The owner's photos it shows, in order (signed for visitors and handed over as useSite().images). */
    images: z.array(SiteImage).max(24).optional(),
    /** The owner's own words for its <SiteText id="…"> parts, by id (absent: the words written in the code show). Typed over in the editor. */
    content: z.record(SiteContentKey, z.string().max(3000)).refine((o) => Object.keys(o).length <= 200, "At most 200 texts in one section").optional(),
    /** The owner's photos for its <SitePhoto id="…"> parts, by id (absent: the photo in the code shows). Changed in the editor. */
    slots: z.record(SiteContentKey, SiteImage).refine((o) => Object.keys(o).length <= 60, "At most 60 photos in one section").optional(),
    /** The owner's order of its repeating parts (useSiteItems(id, items)), by id: item keys, "2" for the code's second item, "c2x1" for a copy of it (absent: the code's items). Changed in the editor. */
    order: z.record(SiteContentKey, z.array(z.string().regex(ITEM_KEY)).min(1).max(MAX_ITEMS)).refine((o) => Object.keys(o).length <= 20, "At most 20 repeating parts in one section").optional(),
    /** Google Fonts families the design uses, beyond the theme's (e.g. "Space Grotesk"). */
    fonts: z.array(z.string().regex(/^[A-Za-z0-9 ]{2,40}$/)).max(3).optional(),
  }),
]);
export type SiteSection = z.infer<typeof SiteSection>;

/** Addresses a landing page can't take (they're the site's own routes). */
export const RESERVED_PAGE_SLUGS = ["og", "book", "api", "s", "demo", "admin", "login", "sitemap", "robots"];

/**
 * A landing page: its own address on the website (/s/<site>/<slug>) for one offer, campaign or
 * ad. Same sections as the home page (custom ones for any design); its own title, description and
 * share picture, which social apps show when the link is posted.
 */
export const SitePage = z.strictObject({
  id: SitePageId,
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,59}$/, "lowercase letters, numbers and dashes"),
  /** The page's name in Settings, the browser tab and link previews. */
  title: z.string().min(1).max(80),
  description: z.string().max(200).optional(),
  /** The picture link previews show (Instagram, Facebook, WhatsApp, LinkedIn, X). */
  image: SiteImage.optional(),
  sections: z.array(SiteSection).max(24),
  chrome: z.enum(["standard", "none"]).optional(),
  /** Keep it out of search engines (ad-only pages, short offers). */
  noindex: z.boolean().optional(),
  /** Last day of the offer (business's date). After it, visitors see that it has ended, not the offer. */
  endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  /** Its label in the website's top menu (and footer); unset: not in the menu. */
  menu: z.string().min(1).max(30).optional(),
});
export type SitePage = z.infer<typeof SitePage>;

/**
 * Ad and analytics tags on the public website and booking page (docs/generated-code.md › Ad tracking).
 * Only ids, each in its platform's exact format, so nothing but an id ever reaches the page's scripts.
 */
export const SiteTracking = z.strictObject({
  /** Meta (Facebook / Instagram) Pixel id. */
  metaPixel: z.string().regex(/^\d{6,20}$/, "A Meta Pixel id is a number (Events Manager › Data sources)").optional(),
  /** Google tag: Analytics (G-…), Ads (AW-…) or a tag (GT-…). */
  googleTag: z.string().regex(/^(G|AW|GT)-[A-Z0-9]{4,20}$/, "A Google tag looks like G-XXXXXXX or AW-1234567890").optional(),
  /** A Google Ads conversion for leads and bookings: "AW-1234567890/AbCdEf". */
  googleAdsConversion: z.string().regex(/^AW-\d{6,15}\/[A-Za-z0-9_-]{4,40}$/, "A Google Ads conversion looks like AW-1234567890/AbC-D_efG").optional(),
  /** TikTok Pixel id. */
  tiktokPixel: z.string().regex(/^[A-Z0-9]{10,30}$/, "A TikTok Pixel id is letters and numbers, like C4ABCDEF1234567890").optional(),
  /** Ask visitors before any tag loads (needed in the EU, UK and elsewhere); on unless turned off. */
  askConsent: z.boolean().optional(),
});
export type SiteTracking = z.infer<typeof SiteTracking>;

/**
 * The website's own look, shared by every page and library part: colours by role, fonts, corners and
 * button shape. Website components use them as Tailwind classes (bg-site-brand, font-site-heading,
 * rounded-site-button), so a change here restyles the whole site without touching any code. Each
 * value falls back to the business theme.
 */
export const SiteStyle = z.strictObject({
  colors: z
    .strictObject({ brand: Hex, dark: Hex, background: Hex, soft: Hex, text: Hex, highlight: Hex })
    .partial()
    .optional(),
  /** Google Fonts families. */
  headingFont: z.string().regex(/^[A-Za-z0-9 ]{2,40}$/).optional(),
  bodyFont: z.string().regex(/^[A-Za-z0-9 ]{2,40}$/).optional(),
  /** Corner radius of cards and pictures, in px. */
  radius: z.int().min(0).max(32).optional(),
  buttons: z.enum(["square", "rounded", "pill"]).optional(),
  /**
   * How the logo looks on the website: its colour (original, or one colour: the brand colour, dark or
   * light, for a logo on a see-through ground), whether a square/round logo sits in a framed tile, and its size.
   */
  logo: z
    .strictObject({
      color: z.enum(["original", "brand", "dark", "light"]).optional(),
      frame: z.boolean().optional(),
      size: z.enum(["small", "medium", "large"]).optional(),
    })
    .optional(),
});
export type SiteStyle = z.infer<typeof SiteStyle>;

/**
 * A table the website shows (Website › Settings › Lists): the owner keeps the records in the app
 * (practitioners, fees, a menu, products) and website sections read them live with
 * useSite().lists[key]. Only the fields named here go public, and only the records `show` lets through.
 */
export const SiteList = z.strictObject({
  /** How website code names it: useSite().lists.fees. */
  key: z.string().regex(/^[a-z][a-z0-9_]{0,30}$/),
  table: TableId,
  /** The fields visitors may see (the record's label is always there as `name`). */
  fields: z.array(FieldId).max(30),
  /** Only records where this checkbox is ticked (or this choice/status has one of these options). Unset: every record. */
  show: z.strictObject({ field: FieldId, options: z.array(z.string().max(80)).max(20).optional() }).optional(),
  /** Order: by this field (else by name). */
  sort: z.strictObject({ field: FieldId, dir: z.enum(["asc", "desc"]).optional() }).optional(),
});
export type SiteList = z.infer<typeof SiteList>;

/** Website templates (see engine/siteTemplates): the layouts the built-in parts can take. */
export const SITE_TEMPLATE_IDS = ["fresh", "studio", "classic", "editorial", "bold"] as const;

/** The website without its draft: what visitors see (and what a draft holds). */
export const SiteContent = z.strictObject({
  enabled: z.boolean(),
  /** For search engines and link previews. */
  title: z.string().max(80).optional(),
  description: z.string().max(200).optional(),
  sections: z.array(SiteSection).max(24),
  /** Tailor Waves' top bar and footer around the sections; "none" when a custom section brings its own. */
  chrome: z.enum(["standard", "none"]).optional(),
  /** The website template: how the built-in parts are laid out (top bar, opening, lists, headings). Unset: "fresh". */
  template: z.enum(SITE_TEMPLATE_IDS).optional(),
  /** The home page's link-preview picture. */
  image: SiteImage.optional(),
  /** The browser-tab icon (favicon) of the website, landing pages and booking page; else the logo, else a letter. */
  favicon: SiteImage.optional(),
  /** Landing pages for offers, campaigns and ads. */
  pages: z.array(SitePage).max(50).optional(),
  /** Shared colours, fonts and shapes for custom sections and library parts. */
  style: SiteStyle.optional(),
  /** Ad pixels and analytics (Meta, Google, TikTok): page views, leads and bookings. */
  tracking: SiteTracking.optional(),
  /** Tables the website reads live (practitioners, fees…): edits in the app show on the site. */
  lists: z.array(SiteList).max(12).optional(),
  /** Sections whose words the AI wrote from the business's records at setup: marked for the owner to check before publishing. */
  aiWords: z.array(z.string().regex(/^sec_[a-z0-9_]{1,40}$/)).max(24).optional(),
  /** Where the contact form's messages go: a record in this table (a lead or client). */
  contact: z
    .strictObject({ table: TableId, name: FieldId, email: FieldId.optional(), phone: FieldId.optional(), message: FieldId.optional() })
    .optional(),
});
export type SiteContent = z.infer<typeof SiteContent>;

/**
 * Changes to the website worked out before they go live. Visitors keep seeing the live site;
 * the owner edits the draft, checks every page against the live one, then publishes it in one
 * change (undo puts the old site back). Website components (custom sections, library parts) that
 * differ in the draft are kept here, so changing one never touches the live site early.
 */
export const SiteDraft = z.strictObject({
  site: SiteContent,
  /** Website components as they are in the draft, only those that differ from the live ones. */
  components: z.array(Component).max(40).optional(),
  /** The booking page and website look, when the draft changes it. */
  theme: Theme.optional(),
  /** The setup version the draft started from (to tell the owner when the live site changed since). */
  from: z.int().min(1),
  /** Goes up with every change to the draft (two tabs saving over each other are caught). */
  rev: z.int().min(1),
  /** Pages the owner looked over ("home" or a page id), each with a fingerprint of what it showed then: a page that changed since needs a new look. */
  checked: z.record(z.string().regex(/^(home|lp_[a-z0-9_]{1,40})$/), z.int().min(0)).optional(),
  started: z.string().max(40),
});
export type SiteDraft = z.infer<typeof SiteDraft>;

export const Site = SiteContent.extend({
  /** Changes not live yet (Website › draft). */
  draft: SiteDraft.optional(),
});
export type Site = z.infer<typeof Site>;

const BlueprintShape = z.strictObject({
  /** Shape of this JSON (schema/blueprintFormat.ts); set on every parse. */
  formatVersion: z.literal(BLUEPRINT_FORMAT).optional(),
  version: z.int().min(1),
  business: BusinessInfo,
  tables: z.array(Table),
  pages: z.array(Page),
  automations: z.array(Automation),
  connections: z.array(Connection),
  modules: z.array(Module),
  scheduling: Scheduling.optional(),
  components: z.array(Component).max(200).optional(),
  functions: z.array(ServerFunction).max(100).optional(),
  theme: Theme.optional(),
  documents: z.array(DocumentDef).max(20).optional(),
  /** The look of quotes and invoices (Settings › Documents). */
  documentStyle: DocumentStyle.optional(),
  recurring: z.array(RecurringCharge).max(20).optional(),
  site: Site.optional(),
});

/** Field types that can be marked unique (one comparable value each). */
export const UNIQUE_TYPES = new Set(["text", "email", "phone", "number"]);

/** Full blueprint with referential-integrity checks. */
/** Loops among library parts that use each other (each loop once, by part name). */
function libraryLoops(parts: Map<string, Component>): string[][] {
  const loops: string[][] = [];
  const done = new Set<string>();
  const visit = (name: string, path: string[]) => {
    if (path.includes(name)) {
      loops.push([...path.slice(path.indexOf(name)), name]);
      return;
    }
    if (done.has(name)) return;
    for (const next of parts.get(name)?.uses ?? []) if (parts.has(next) && next !== name) visit(next, [...path, name]);
    done.add(name);
  };
  for (const name of parts.keys()) visit(name, []);
  return loops;
}

const CheckedBlueprint = BlueprintShape.superRefine((bp, ctx) => {
  const issue = (path: (string | number)[], message: string) =>
    ctx.addIssue({ code: "custom", path, message });

  // Unique ids across the whole document (fields are unique per table).
  const seen = new Set<string>();
  const claim = (id: string, path: (string | number)[]) => {
    if (seen.has(id)) issue(path, `duplicate id ${id}`);
    seen.add(id);
  };

  const tables = new Map(bp.tables.map((t) => [t.id, t]));
  const components = new Set((bp.components ?? []).map((c) => c.id));
  (bp.components ?? []).forEach((c, ci) => claim(c.id, ["components", ci, "id"]));
  const fieldsOf = (tableId: string) => new Set(tables.get(tableId)?.fields.map((f) => f.id) ?? []);

  bp.tables.forEach((t, ti) => {
    claim(t.id, ["tables", ti, "id"]);
    const fieldIds = new Set<string>();
    t.fields.forEach((f, fi) => {
      if (fieldIds.has(f.id)) issue(["tables", ti, "fields", fi, "id"], `duplicate field id ${f.id}`);
      if (f.unique && (!UNIQUE_TYPES.has(f.type) || isComputedField(f) || ("multiple" in f && f.multiple))) {
        issue(["tables", ti, "fields", fi, "unique"], `${f.label}: only text, email, phone and number fields can be unique`);
      }
      fieldIds.add(f.id);
      if (f.type === "link" && !tables.has(f.to)) {
        issue(["tables", ti, "fields", fi, "to"], `links to unknown table ${f.to}`);
      }
    });
    t.fields.forEach((f, fi) => {
      if (f.type !== "rollup") return;
      const at = ["tables", ti, "fields", fi];
      // The table whose records are rolled up, and the link that connects them.
      const source = f.from ? bp.tables.find((x) => x.id === f.from) : undefined;
      if (f.from && !source) return issue([...at, "from"], `unknown table ${f.from}`);
      const via = (source ?? t).fields.find((x) => x.id === f.via);
      if (!via || via.type !== "link" || (source && via.to !== t.id)) {
        return issue([...at, "via"], source ? `rollup must go via a link field on ${f.from} that points to ${t.id}` : `rollup must go via a link field on ${t.id}`);
      }
      const target = source ? source.id : via.to;
      const targetFields = fieldsOf(target);
      if (!targetFields.has(f.field)) issue([...at, "field"], `unknown field ${f.field} on ${target}`);
      for (const [wi, w] of (f.where ?? []).entries()) if (!targetFields.has(w.field)) issue([...at, "where", wi, "field"], `unknown field ${w.field} on ${target}`);
      if (f.sortBy && !targetFields.has(f.sortBy)) issue([...at, "sortBy"], `unknown field ${f.sortBy} on ${target}`);
    });
    t.fields.forEach((f, fi) => {
      if ((f.type !== "status" && f.type !== "choice") || !f.derive) return;
      const at = ["tables", ti, "fields", fi, "derive"];
      const opts = new Set(f.options.map((o) => o.id));
      if (f.multiple) issue(at, "a derived status picks one option");
      f.derive.rules.forEach((r, ri) => {
        if (!opts.has(r.option)) issue([...at, "rules", ri, "option"], `unknown option ${r.option}`);
        r.when.forEach((w, wi) => {
          if (!fieldIds.has(w.field)) issue([...at, "rules", ri, "when", wi, "field"], `unknown field ${w.field}`);
          if (w.field === f.id) issue([...at, "rules", ri, "when", wi, "field"], "a derived status can’t depend on itself");
        });
      });
      if (f.derive.otherwise && !opts.has(f.derive.otherwise)) issue([...at, "otherwise"], `unknown option ${f.derive.otherwise}`);
    });
    t.fields.forEach((f, fi) => {
      if (f.type !== "formula") return;
      const at = ["tables", ti, "fields", fi, "expression"];
      const node = compiledFormula(f.expression);
      if (node instanceof FormulaError) return issue(at, `formula: ${node.message}`);
      for (const id of formulaFields(node)) {
        const used = t.fields.find((x) => x.id === id);
        if (!used) issue(at, `unknown field ${id}`);
        else if (id === f.id) issue(at, "a formula can't use itself");
        else if ("derive" in used && used.derive) issue(at, `${id} is a status, not a number`);
      }
    });
    if (t.primaryField && !fieldIds.has(t.primaryField)) {
      issue(["tables", ti, "primaryField"], `unknown field ${t.primaryField}`);
    }
  });

  const checkSource = (src: DataSource | undefined, path: (string | number)[]) => {
    if (!src) return;
    if (!tables.has(src.table)) return issue([...path, "table"], `unknown table ${src.table}`);
    const fields = fieldsOf(src.table);
    if (src.groupBy && !fields.has(src.groupBy)) issue([...path, "groupBy"], `unknown field ${src.groupBy}`);
    if (src.field && !fields.has(src.field)) issue([...path, "field"], `unknown field ${src.field}`);
    src.filters?.forEach((f, i) => {
      if (!fields.has(f.field)) issue([...path, "filters", i, "field"], `unknown field ${f.field}`);
    });
    src.sort?.forEach((s, i) => {
      if (!s.field.startsWith("_") && !fields.has(s.field)) issue([...path, "sort", i, "field"], `unknown field ${s.field}`);
    });
  };

  const checkBlocks = (blocks: Block[], path: (string | number)[], claimIds: boolean) => {
    const local = new Set<string>();
    blocks.forEach((b, bi) => {
      if (claimIds) claim(b.id, [...path, bi, "id"]);
      else if (local.has(b.id)) issue([...path, bi, "id"], `duplicate block id ${b.id}`);
      local.add(b.id);
      checkSource(b.source, [...path, bi, "source"]);
      if (b.type === "custom") {
        const c = b.options?.component;
        if (typeof c !== "string" || !components.has(c)) issue([...path, bi, "options", "component"], `unknown component ${String(c)}`);
      }
    });
  };

  (bp.documents ?? []).forEach((d, di) => {
    claim(d.id, ["documents", di, "id"]);
    const at = ["documents", di];
    const own = fieldsOf(d.table);
    if (!tables.has(d.table)) return issue([...at, "table"], `unknown table ${d.table}`);
    const need = (path: (string | number)[], table: string, id: string | undefined) => id && !fieldsOf(table).has(id) && issue([...at, ...path], `unknown field ${id} on ${table}`);
    for (const k of ["number", "customer", "title", "intro", "terms", "issued", "due", "sent", "taxRate"] as const) need([k], d.table, d[k]);
    for (const [si, f] of (d.show ?? []).entries()) need(["show", si], d.table, f);
    for (const [k, v] of Object.entries(d.totals)) need(["totals", k], d.table, v);
    for (const [k, v] of Object.entries(d.accept ?? {})) need(["accept", k], d.table, v);
    if (!tables.has(d.lines.table)) issue([...at, "lines", "table"], `unknown table ${d.lines.table}`);
    else for (const [k, v] of Object.entries(d.lines)) if (k !== "table") need(["lines", k], d.lines.table, v);
    const via = tables.get(d.lines.table)?.fields.find((f) => f.id === d.lines.via);
    if (via && (via.type !== "link" || via.to !== d.table)) issue([...at, "lines", "via"], `lines must link to ${d.table}`);
    if (d.pay) {
      if (!tables.has(d.pay.table)) issue([...at, "pay", "table"], `unknown table ${d.pay.table}`);
      else for (const [k, v] of Object.entries(d.pay)) if (k !== "table" && k !== "card") need(["pay", k], d.pay.table, v);
    }
    if (d.from) {
      if (!(bp.documents ?? []).some((x) => x.id === d.from!.document && x.kind === "quote")) issue([...at, "from", "document"], `unknown quote document ${d.from.document}`);
      if (!own.has(d.from.link)) issue([...at, "from", "link"], `unknown field ${d.from.link} on ${d.table}`);
    }
    if (d.bill) {
      if (d.kind !== "invoice") issue([...at, "bill"], "only invoices bill work");
      if (!tables.has(d.bill.table)) issue([...at, "bill", "table"], `unknown table ${d.bill.table}`);
      else {
        for (const k of ["customer", "date", "description", "amount", "invoice"] as const) if (d.bill[k]) need(["bill", k], d.bill.table, d.bill[k]!);
        for (const [wi, w] of (d.bill.done ?? []).entries()) need(["bill", "done", String(wi), "field"], d.bill.table, w.field);
        const inv = tables.get(d.bill.table)?.fields.find((f) => f.id === d.bill!.invoice);
        if (inv && (inv.type !== "link" || inv.to !== d.table)) issue([...at, "bill", "invoice"], `must link to ${d.table}`);
      }
    }
    if ((bp.documents ?? []).filter((x) => x.table === d.table).length > 1) issue([...at, "table"], `${d.table} already has a document`);
  });

  if (bp.site?.contact) {
    const c = bp.site.contact;
    if (!tables.has(c.table)) issue(["site", "contact", "table"], `unknown table ${c.table}`);
    else for (const k of ["name", "email", "phone", "message"] as const) if (c[k] && !fieldsOf(c.table).has(c[k]!)) issue(["site", "contact", k], `unknown field ${c[k]} on ${c.table}`);
  }
  if (bp.site) {
    // Section ids are unique across the whole site (a section's saved snapshot is found by its id).
    const ids = new Set<string>();
    const checkSections = (sections: SiteSection[], at: (string | number)[]) =>
      sections.forEach((sec, i) => {
        if (ids.has(sec.id)) issue([...at, i, "id"], `duplicate section id ${sec.id}`);
        ids.add(sec.id);
        if (sec.type === "custom" && !(bp.components ?? []).some((c) => c.id === sec.component)) issue([...at, i, "component"], `unknown component ${sec.component}`);
      });
    checkSections(bp.site.sections, ["site", "sections"]);
    const pageIds = new Set<string>();
    const slugs = new Set<string>();
    (bp.site.pages ?? []).forEach((pg, pi) => {
      if (pageIds.has(pg.id)) issue(["site", "pages", pi, "id"], `duplicate landing page id ${pg.id}`);
      pageIds.add(pg.id);
      if (slugs.has(pg.slug)) issue(["site", "pages", pi, "slug"], `another landing page already uses /${pg.slug}`);
      if (RESERVED_PAGE_SLUGS.includes(pg.slug)) issue(["site", "pages", pi, "slug"], `/${pg.slug} is reserved`);
      slugs.add(pg.slug);
      checkSections(pg.sections, ["site", "pages", pi, "sections"]);
    });
  }

  // A website draft: the same checks as the live site, against the live components and the draft's own.
  if (bp.site?.draft) {
    const d = bp.site.draft;
    const at = ["site", "draft", "site"];
    const known = new Set([...(bp.components ?? []), ...(d.components ?? [])].map((c) => c.id));
    const ids = new Set<string>();
    const checkSections = (sections: SiteSection[], where: (string | number)[]) =>
      sections.forEach((sec, i) => {
        if (ids.has(sec.id)) issue([...where, i, "id"], `duplicate section id ${sec.id}`);
        ids.add(sec.id);
        if (sec.type === "custom" && !known.has(sec.component)) issue([...where, i, "component"], `unknown component ${sec.component}`);
      });
    checkSections(d.site.sections, [...at, "sections"]);
    const pageIds = new Set<string>();
    const slugs = new Set<string>();
    (d.site.pages ?? []).forEach((pg, pi) => {
      if (pageIds.has(pg.id)) issue([...at, "pages", pi, "id"], `duplicate page id ${pg.id}`);
      pageIds.add(pg.id);
      if (slugs.has(pg.slug)) issue([...at, "pages", pi, "slug"], `another page already uses /${pg.slug}`);
      if (RESERVED_PAGE_SLUGS.includes(pg.slug)) issue([...at, "pages", pi, "slug"], `/${pg.slug} is reserved`);
      slugs.add(pg.slug);
      checkSections(pg.sections, [...at, "pages", pi, "sections"]);
    });
    const c = d.site.contact;
    if (c && !tables.has(c.table)) issue([...at, "contact", "table"], `unknown table ${c.table}`);
    const draftIds = new Set<string>();
    (d.components ?? []).forEach((comp, ci) => {
      if (draftIds.has(comp.id)) issue(["site", "draft", "components", ci, "id"], `duplicate component ${comp.id}`);
      draftIds.add(comp.id);
    });
  }

  // Website library: one part per name, and every import points at a part that's there (no loops).
  const parts = new Map<string, Component>();
  (bp.components ?? []).forEach((c, ci) => {
    if (!c.library) return;
    if (parts.has(c.library.name)) issue(["components", ci, "library", "name"], `another library part is already called ${c.library.name}`);
    else parts.set(c.library.name, c);
  });
  (bp.components ?? []).forEach((c, ci) => {
    for (const name of c.uses ?? []) {
      if (!parts.has(name)) issue(["components", ci, "uses"], `the “${c.label}” component uses the library part ${name}, which isn't in the library`);
      else if (name === c.library?.name) issue(["components", ci, "uses"], `the library part ${name} can't use itself`);
    }
  });
  for (const loop of libraryLoops(parts)) issue(["components"], `library parts can't use each other in a loop (${loop.join(" → ")})`);
  if ((bp.components ?? []).some((c) => c.uses?.length || c.library)) {
    const appScreens = new Set(bp.pages.flatMap((p) => [p.layout.blocks, ...Object.values(p.layoutOverrides ?? {}).map((o) => o?.blocks ?? [])].flatMap((bs) => bs.flatMap((b) => (b.type === "custom" && typeof b.options?.component === "string" ? [b.options.component] : [])))));
    (bp.components ?? []).forEach((c, ci) => {
      if (appScreens.has(c.id) && (c.uses?.length || c.library)) issue(["components", ci, "uses"], `the “${c.label}” screen is in the app, and only website components can use the website library`);
    });
  }

  (bp.recurring ?? []).forEach((r, ri) => {
    claim(r.id, ["recurring", ri, "id"]);
    const at = ["recurring", ri];
    if (!tables.has(r.table)) return issue([...at, "table"], `unknown table ${r.table}`);
    const own = fieldsOf(r.table);
    for (const k of ["amount", "start", "end"] as const) if (r[k] && !own.has(r[k]!)) issue([...at, k], `unknown field ${r[k]} on ${r.table}`);
    if (r.every.startsWith("fld_") && !own.has(r.every)) issue([...at, "every"], `unknown field ${r.every} on ${r.table}`);
    for (const [wi, w] of (r.when ?? []).entries()) if (!own.has(w.field)) issue([...at, "when", wi, "field"], `unknown field ${w.field} on ${r.table}`);
    const ct = tables.get(r.charges.table);
    if (!ct) return issue([...at, "charges", "table"], `unknown table ${r.charges.table}`);
    for (const k of ["amount", "due", "via"] as const) if (r.charges[k] && !ct.fields.some((f) => f.id === r.charges[k])) issue([...at, "charges", k], `unknown field ${r.charges[k]} on ${ct.id}`);
    for (const [ci, c] of (r.copy ?? []).entries()) {
      if (!own.has(c.from)) issue([...at, "copy", ci, "from"], `unknown field ${c.from} on ${r.table}`);
      if (!ct.fields.some((f) => f.id === c.to)) issue([...at, "copy", ci, "to"], `unknown field ${c.to} on ${ct.id}`);
    }
    const via = ct.fields.find((f) => f.id === r.charges.via);
    if (via && (via.type !== "link" || via.to !== r.table)) issue([...at, "charges", "via"], `charges must link to ${r.table}`);
  });

  const recordPages = new Set<string>();
  bp.pages.forEach((p, pi) => {
    claim(p.id, ["pages", pi, "id"]);
    if (p.recordOf) {
      if (!tables.has(p.recordOf)) issue(["pages", pi, "recordOf"], `unknown table ${p.recordOf}`);
      if (recordPages.has(p.recordOf)) issue(["pages", pi, "recordOf"], `${p.recordOf} already has a record page`);
      recordPages.add(p.recordOf);
    }
    if (p.badge) checkSource(p.badge.source, ["pages", pi, "badge", "source"]);
    if (p.showWhen && !tables.has(p.showWhen.table)) issue(["pages", pi, "showWhen", "table"], `unknown table ${p.showWhen.table}`);
    checkBlocks(p.layout.blocks, ["pages", pi, "layout", "blocks"], true);
    for (const [key, override] of Object.entries(p.layoutOverrides ?? {})) {
      // Override blocks may reuse ids from the default layout (same block, different position).
      if (override) checkBlocks(override.blocks, ["pages", pi, "layoutOverrides", key, "blocks"], false);
    }
  });

  (bp.functions ?? []).forEach((f, fi) => claim(f.id, ["functions", fi, "id"]));
  const functions = new Set((bp.functions ?? []).map((f) => f.id));
  bp.automations.forEach((a, ai) => {
    claim(a.id, ["automations", ai, "id"]);
    a.actions.forEach((act, xi) => {
      if (act.type === "run_function" && (typeof act.function !== "string" || !functions.has(act.function))) {
        issue(["automations", ai, "actions", xi, "function"], `unknown function ${String(act.function)}`);
      }
    });
    if (a.trigger.table && !tables.has(a.trigger.table)) {
      issue(["automations", ai, "trigger", "table"], `unknown table ${a.trigger.table}`);
    }
    if (a.trigger.table && a.trigger.field && !fieldsOf(a.trigger.table).has(a.trigger.field)) {
      issue(["automations", ai, "trigger", "field"], `unknown field ${a.trigger.field}`);
    }
  });

  bp.connections.forEach((c, ci) => claim(c.id, ["connections", ci, "id"]));

  if (bp.scheduling) checkScheduling(bp.scheduling, tables, issue);
});

/** A blueprint as stored or sent: older formats are upgraded first, then checked. */
export const Blueprint = z.preprocess((raw, ctx) => {
  try {
    return upgradeBlueprint(raw);
  } catch (e) {
    if (!(e instanceof BlueprintFormatError)) throw e;
    ctx.addIssue({ code: "custom", message: e.message, path: ["formatVersion"] });
    return raw;
  }
}, CheckedBlueprint);
export type Blueprint = z.infer<typeof Blueprint>;

/** Every role in the scheduling section must point at a real table/field of the right type. */
function checkScheduling(
  sc: Scheduling,
  tables: Map<string, Table>,
  issue: (path: (string | number)[], message: string) => void,
) {
  const role = (path: string[], tableId: string, fieldId: string | undefined, types: Field["type"][], linkTo?: string) => {
    if (!fieldId) return;
    const f = tables.get(tableId)?.fields.find((x) => x.id === fieldId);
    const at = ["scheduling", ...path];
    if (!f) return issue(at, `unknown field ${fieldId}`);
    if (!types.includes(f.type)) return issue(at, `${fieldId} must be ${types.join(" or ")}`);
    if (linkTo && f.type === "link" && f.to !== linkTo) issue(at, `${fieldId} must link to ${linkTo}`);
  };
  const sections = [
    ["bookings", sc.bookings.table],
    ["services", sc.services.table],
    ["practitioners", sc.practitioners.table],
    ["clients", sc.clients.table],
    ...(sc.resources ? [["resources", sc.resources.table]] : []),
    ...(sc.timeOff ? [["timeOff", sc.timeOff.table]] : []),
  ] as const;
  for (const [name, t] of sections) if (!tables.has(t)) issue(["scheduling", name, "table"], `unknown table ${t}`);
  if (sections.some(([, t]) => !tables.has(t))) return;

  const b = sc.bookings;
  role(["bookings", "start"], b.table, b.start, ["datetime"]);
  role(["bookings", "end"], b.table, b.end, ["datetime"]);
  role(["bookings", "service"], b.table, b.service, ["link"], sc.services.table);
  role(["bookings", "practitioner"], b.table, b.practitioner, ["link"], sc.practitioners.table);
  role(["bookings", "client"], b.table, b.client, ["link"], sc.clients.table);
  role(["bookings", "status"], b.table, b.status, ["status", "choice"]);
  role(["bookings", "holdUntil"], b.table, b.holdUntil, ["datetime"]);
  role(["bookings", "amount"], b.table, b.amount, ["money", "number"]);
  if (sc.resources) role(["bookings", "resource"], b.table, b.resource, ["link"], sc.resources.table);
  const s = sc.services;
  role(["services", "duration"], s.table, s.duration, ["number"]);
  role(["services", "price"], s.table, s.price, ["money", "number"]);
  role(["services", "bufferBefore"], s.table, s.bufferBefore, ["number"]);
  role(["services", "bufferAfter"], s.table, s.bufferAfter, ["number"]);
  role(["services", "practitioners"], s.table, s.practitioners, ["link"], sc.practitioners.table);
  role(["services", "resourceType"], s.table, s.resourceType, ["choice", "status"]);
  role(["services", "online"], s.table, s.online, ["checkbox"]);
  role(["practitioners", "hours"], sc.practitioners.table, sc.practitioners.hours, ["hours"]);
  role(["practitioners", "maxPerDay"], sc.practitioners.table, sc.practitioners.maxPerDay, ["number"]);
  role(["practitioners", "online"], sc.practitioners.table, sc.practitioners.online, ["checkbox"]);
  if (sc.resources) role(["resources", "type"], sc.resources.table, sc.resources.type, ["choice", "status"]);
  if (sc.timeOff) {
    role(["timeOff", "who"], sc.timeOff.table, sc.timeOff.who, ["link"], sc.practitioners.table);
    role(["timeOff", "start"], sc.timeOff.table, sc.timeOff.start, ["datetime", "date"]);
    role(["timeOff", "end"], sc.timeOff.table, sc.timeOff.end, ["datetime", "date"]);
  }
  role(["services", "category"], s.table, s.category, ["choice", "status"]);
  role(["services", "photo"], s.table, s.photo, ["file"]);
  role(["services", "description"], s.table, s.description, ["text", "long_text"]);
  role(["practitioners", "photo"], sc.practitioners.table, sc.practitioners.photo, ["file"]);
  if (sc.for) {
    const f = sc.for;
    if (!tables.has(f.table)) issue(["scheduling", "for", "table"], `unknown table ${f.table}`);
    else {
      role(["for", "booking"], b.table, f.booking, ["link"], f.table);
      role(["for", "client"], f.table, f.client, ["link"], sc.clients.table);
      role(["for", "name"], f.table, f.name, ["text"]);
      role(["for", "kind"], f.table, f.kind, ["choice", "status"]);
      (f.ask ?? []).forEach((a, i) => role(["for", "ask", String(i)], f.table, a, ["text", "long_text", "number", "date", "choice", "checkbox", "phone", "email"]));
    }
  }
  if (sc.variants) {
    const v = sc.variants;
    if (!tables.has(v.table)) issue(["scheduling", "variants", "table"], `unknown table ${v.table}`);
    else {
      if (!sc.for?.kind) issue(["scheduling", "variants"], "variants need for.kind (the choice that picks one)");
      role(["variants", "service"], v.table, v.service, ["link"], s.table);
      role(["variants", "kind"], v.table, v.kind, ["choice", "status"]);
      role(["variants", "duration"], v.table, v.duration, ["number"]);
      role(["variants", "price"], v.table, v.price, ["money", "number"]);
    }
  }
  (sc.requirements ?? []).forEach((r, i) => {
    const t = r.on === "for" ? sc.for?.table : sc.clients.table;
    if (!t) return issue(["scheduling", "requirements", i], "requirements on: for need the for section");
    role(["requirements", String(i), "field"], t, r.field, r.rule === "checked" ? ["checkbox"] : r.rule === "valid_on_date" ? ["date", "datetime"] : ["text", "long_text", "file", "date", "datetime", "number", "choice", "checkbox"]);
  });
  role(["clients", "name"], sc.clients.table, sc.clients.name, ["text"]);
  role(["clients", "email"], sc.clients.table, sc.clients.email, ["email"]);
  role(["clients", "phone"], sc.clients.table, sc.clients.phone, ["phone"]);

  const status = tables.get(b.table)?.fields.find((f) => f.id === b.status);
  if (status && "options" in status) {
    for (const [state, opt] of Object.entries(sc.statuses)) {
      if (!status.options.some((o) => o.id === opt)) issue(["scheduling", "statuses", state], `unknown option ${opt}`);
    }
  }
  if (sc.deposit && (!sc.statuses.held || !b.holdUntil)) {
    issue(["scheduling", "deposit"], "deposits need a held status and a 'held until' field on bookings");
  }
  if (sc.deposit?.kind === "percent" && sc.deposit.value > 100) issue(["scheduling", "deposit", "value"], "a percent can't be over 100");
  for (const req of ["requested", "confirmed", "cancelled"] as const) {
    if (!sc.statuses[req]) issue(["scheduling", "statuses", req], `map the ${req} state to a status option`);
  }
}

/** A minimal valid blueprint for a brand-new business. */
export function emptyBlueprint(business: z.infer<typeof BusinessInfo>): Blueprint {
  return Blueprint.parse({
    version: 1,
    business,
    tables: [],
    pages: [
      {
        id: "pg_home",
        label: "Home",
        icon: "home",
        menuOrder: 0,
        hidden: false,
        layout: { columns: GRID_COLUMNS, blocks: [] },
      },
    ],
    automations: [],
    connections: [],
    modules: [],
  });
}
