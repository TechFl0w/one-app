import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { decodePlan } from "@/engine/planCode";
import { templateById, withHiddenPages } from "@/templates";
import { applyTailoring, cleanTailoring, previewRecords } from "@/templates/tailor";

const validZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
};

/**
 * The app onboarding is about to build, from the plan in a preview link: the ready-made app for
 * these answers, with the model's changes that hold up, filled with sample records. Signed-out
 * visitors open it, so everything in the link is checked again here; nothing is saved.
 */
export const startPlan = cache((code: string) => {
  const plan = decodePlan(code);
  const template = plan ? templateById(plan.t) : undefined;
  if (!plan || !template || template.id === "blank") notFound();
  const built = template.build({ name: plan.n, timezone: validZone(plan.tz) }, plan.a);
  const tailoring = cleanTailoring(plan.x, template.id);
  const blueprint = applyTailoring(withHiddenPages(built.blueprint, plan.h), tailoring, template.id);
  return { blueprint, records: previewRecords(blueprint, built.seed, tailoring?.samples) };
});
