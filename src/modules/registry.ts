import { farmTables } from "@/integrations/cnhFieldOps";
import type { Blueprint } from "@/schema/blueprint";

/**
 * Industry modules: what kind of business an app is for (Chiro & health clinics, Farms, Trades…).
 * A business has exactly one. Its module decides the extra AI tools it gets and, later, its
 * integrations, website preset and updates. Plan: the "Tailor Waves modules" doc (Dec 26, 2026).
 *
 * Ids are "<author>/<name>" and never change: businesses store them. Tailor Waves' own modules use
 * the author "tailorwaves"; marketplace modules will carry their builder's handle.
 */

/** AI tool groups that only some businesses get (everything else is core, for every business). */
export const TOOL_GROUPS = ["youtube", "checkin"] as const;
export type ToolGroup = (typeof TOOL_GROUPS)[number];

export interface ModuleDef {
  id: string;
  author: string;
  version: number;
  label: string;
  description: string;
  /** The template that builds a new business with this module (and the answer that picks it, if any). */
  template?: { id: string; kind?: string };
  /** Extra AI tools this module brings, on top of the core tools. */
  toolGroups: readonly ToolGroup[];
  /** Outside services this module's businesses can connect (Settings › Integrations). */
  integrations: readonly string[];
}

const tw = (name: string, def: Omit<ModuleDef, "id" | "author" | "version"> & { version?: number }): ModuleDef => ({ id: `tailorwaves/${name}`, author: "tailorwaves", version: 1, ...def });

export const MODULES: readonly ModuleDef[] = [
  tw("chiro", {
    label: "Chiro & health clinics",
    // 2: practitioners, patients, fees, packages, time off and clinic closures (templates/clinic.ts).
    version: 2,
    description: "Chiropractors, physio, massage, acupuncture and naturopaths: practitioners, patients and their insurance, the fee schedule, packages of visits, treatment rooms, time off and clinic closures, and the clinic website, beside Jane or Juvonno. No clinical notes: those stay in Jane or Juvonno.",
    template: { id: "appointments", kind: "health" },
    toolGroups: [],
    integrations: ["jane", "google_calendar"],
  }),
  tw("salon", {
    label: "Salons & studios",
    description: "Hair, nails, beauty, wellness and lessons: bookings, team and services.",
    template: { id: "appointments" },
    toolGroups: [],
    integrations: ["google_calendar", "square"],
  }),
  tw("farm", {
    label: "Farms",
    description: "Grain and mixed farms: fields and the legal land under them, machines with hours, service and repairs, the season plan on a calendar, jobs done, bins and grain hauls, staff, and hiring for the season (job openings with housing and pay for the farm's website).",
    template: { id: "farm" },
    toolGroups: [],
    integrations: ["cnh"],
  }),
  tw("trades", { label: "Trades", description: "Electricians, plumbers, builders and landscapers: leads, quotes, jobs and invoices.", template: { id: "contractor" }, toolGroups: [], integrations: [] }),
  // 2: check-in photos and condition, and the time clock with hours by day (src/modules/features.ts).
  tw("mechanic", { label: "Mechanics", version: 2, description: "Workshops and heavy duty shops: vehicles and units, bays, check-in photos and condition, quotes per line, parts, and a time clock with hours by day.", template: { id: "mechanic" }, toolGroups: ["checkin"], integrations: [] }),
  tw("chair_rental", { label: "Chair rental", description: "Renting chairs or rooms to independent pros: renters, rent and licences.", template: { id: "chair_rental" }, toolGroups: [], integrations: [] }),
  tw("maker_shop", { label: "Makers & shops", description: "Products, stock and orders from every channel.", template: { id: "maker_shop" }, toolGroups: [], integrations: ["etsy"] }),
  tw("glasses_shop", { label: "Optical shops", description: "Frames, orders and repairs.", template: { id: "glasses_shop" }, toolGroups: [], integrations: [] }),
  tw("projects", { label: "Projects", description: "Projects, tasks, milestones and hours.", template: { id: "projects" }, toolGroups: [], integrations: [] }),
  tw("creator", { label: "Creators & channels", description: "Video channels: uploads, comments and stats.", toolGroups: ["youtube"], integrations: ["youtube"] }),
  tw("custom", { label: "Custom", description: "Built from scratch with the assistant.", template: { id: "blank" }, toolGroups: [], integrations: [] }),
];

export const moduleById = (id: string | undefined) => (id ? MODULES.find((m) => m.id === id) : undefined);

/** The module a new business gets when it's built from this template with these answers. */
export function moduleForTemplate(templateId: string, answers: Record<string, unknown> = {}): ModuleDef {
  const kind = typeof answers.kind === "string" ? answers.kind : undefined;
  const fits = MODULES.filter((m) => m.template?.id === templateId);
  return fits.find((m) => m.template?.kind && m.template.kind === kind) ?? fits.find((m) => !m.template?.kind) ?? moduleById("tailorwaves/custom")!;
}

const CLINIC = /chiro|physio|clinic|acupunct|naturopath|osteopath|kinesiolog|massage therap|\brmt\b|health/i;

/**
 * A business's module: the one stored in its setup, or for businesses made before modules, the best
 * guess from what the app holds (`inferred`), until a super admin or the owner sets it.
 */
export function moduleOf(bp: Pick<Blueprint, "business" | "tables">): { module: ModuleDef; inferred: boolean } {
  const stored = moduleById(bp.business.module?.id);
  if (stored) return { module: stored, inferred: false };
  const guess = (id: string) => ({ module: moduleById(`tailorwaves/${id}`)!, inferred: true });
  if (farmTables(bp)) return guess("farm");
  // A clinic's name says it even when it was built from another template ("QA Thursday Chiro" on trades).
  if (CLINIC.test(bp.business.name)) return guess("chiro");
  switch (bp.business.type) {
    case "appointments":
      return guess(CLINIC.test(bp.tables.map((t) => t.label).join(" ")) ? "chiro" : "salon");
    case "contractor":
      return guess("trades");
    case "mechanic":
    case "chair_rental":
    case "maker_shop":
    case "glasses_shop":
    case "projects":
      return guess(bp.business.type);
    case "farm":
      return guess("farm");
    default:
      return guess("custom");
  }
}

/** The AI tool groups a business gets: its module's, plus any whose service it has connected anyway. */
export function toolGroupsFor(bp: Pick<Blueprint, "business" | "tables">, connected: Partial<Record<ToolGroup, boolean>> = {}): Set<ToolGroup> {
  const groups = new Set<ToolGroup>(moduleOf(bp).module.toolGroups);
  for (const g of TOOL_GROUPS) if (connected[g]) groups.add(g);
  return groups;
}
