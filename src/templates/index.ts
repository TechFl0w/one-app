import { emptyBlueprint } from "@/schema/blueprint";
import type { Template } from "./types";
import { appointments } from "./appointments";
import { chairRental } from "./chairRental";
import { makerShop } from "./makerShop";
import { mechanic } from "./mechanic";
import { contractor } from "./contractor";
import { projectsTemplate } from "./projects";
import { glassesShop } from "./glassesShop";

export type { Answers, Built, Question, Seed, Template } from "./types";

/** "Something else": one blank page; the assistant builds the rest. */
const blank: Template = {
  id: "blank",
  label: "Something else",
  description: "Start empty and describe what you need to the assistant.",
  businessType: "other",
  questions: [],
  build: (business) => ({ blueprint: emptyBlueprint({ ...business, type: "other" }), seed: [] }),
};

export const TEMPLATES: Template[] = [appointments, mechanic, contractor, chairRental, makerShop, glassesShop, projectsTemplate, blank];
export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id);

/**
 * The pages the owner took out of the menu on the preview: hidden, not deleted, so links to them
 * keep working and they can be shown again later. The menu always keeps at least one page.
 */
export function withHiddenPages<T extends { pages: { id: string; hidden: boolean; recordOf?: string }[] }>(bp: T, ids: readonly string[] | undefined): T {
  const hide = new Set((ids ?? []).filter((x) => typeof x === "string"));
  if (!hide.size) return bp;
  const menu = bp.pages.filter((p) => !p.hidden && !p.recordOf);
  if (menu.every((p) => hide.has(p.id))) hide.delete(menu[0]?.id ?? "");
  return { ...bp, pages: bp.pages.map((p) => (hide.has(p.id) && !p.recordOf ? { ...p, hidden: true } : p)) };
}
