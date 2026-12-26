import { emptyBlueprint } from "@/schema/blueprint";
import type { Template } from "./types";
import { moduleForTemplate } from "@/modules/registry";
import { appointments } from "./appointments";
import { chairRental } from "./chairRental";
import { makerShop } from "./makerShop";
import { mechanic } from "./mechanic";
import { contractor } from "./contractor";
import { projectsTemplate } from "./projects";
import { glassesShop } from "./glassesShop";
import { farm } from "./farm";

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

/** Every app a template builds records its industry module (see src/modules). */
const withModule = (t: Template): Template => ({
  ...t,
  build(business, answers) {
    const built = t.build(business, answers);
    const m = moduleForTemplate(t.id, answers);
    return { ...built, blueprint: { ...built.blueprint, business: { ...built.blueprint.business, module: { id: m.id, version: m.version } } } };
  },
});

export const TEMPLATES: Template[] = [appointments, mechanic, contractor, chairRental, makerShop, glassesShop, farm, projectsTemplate, blank].map(withModule);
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
