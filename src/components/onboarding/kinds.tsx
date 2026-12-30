import { createElement } from "react";
import { Armchair, Car, Clapperboard, FolderKanban, Glasses, Hammer, Scissors, Sparkles, Stethoscope, Store, Tractor, type LucideIcon } from "lucide-react";

/**
 * One icon per kind of business, shared by the business picker (by module id) and the new-business
 * setup (by template id), so a clinic looks like a clinic everywhere.
 */
const BY_MODULE: Record<string, LucideIcon> = {
  "tailorwaves/chiro": Stethoscope,
  "tailorwaves/salon": Scissors,
  "tailorwaves/farm": Tractor,
  "tailorwaves/trades": Hammer,
  "tailorwaves/mechanic": Car,
  "tailorwaves/chair_rental": Armchair,
  "tailorwaves/maker_shop": Store,
  "tailorwaves/glasses_shop": Glasses,
  "tailorwaves/projects": FolderKanban,
  "tailorwaves/creator": Clapperboard,
  "tailorwaves/custom": Sparkles,
};

const BY_TEMPLATE: Record<string, LucideIcon> = {
  appointments: Scissors,
  mechanic: Car,
  contractor: Hammer,
  chair_rental: Armchair,
  maker_shop: Store,
  glasses_shop: Glasses,
  farm: Tractor,
  projects: FolderKanban,
  blank: Sparkles,
};

type IconProps = { className?: string };
/** The icon of a business's module (tailorwaves/chiro…). */
export const ModuleIcon = ({ id, ...p }: IconProps & { id: string }) => createElement(BY_MODULE[id] ?? Sparkles, { ...p, "aria-hidden": true });
/** The icon of a ready-made app (template id). */
export const TemplateIcon = ({ id, ...p }: IconProps & { id: string }) => createElement(BY_TEMPLATE[id] ?? Sparkles, { ...p, "aria-hidden": true });

/** Two letters for a business without a logo: "Denman Chiropractic" → "DC", "Studio" → "ST". */
export function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}
