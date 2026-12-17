import type { Answers, Question } from "@/templates/types";
import { samePerson, type SiteImport } from "@/engine/siteImport";

/** The people's question in each kind of business (the team, the crew, the technicians). */
export const PEOPLE = new Set(["team", "crew", "technicians", "staff", "stylists"]);
const SERVICES = new Set(["services", "products"]);

/** Answers from what their current website says: its opening hours, its people and its services. */
export function websiteAnswers(questions: Question[], imp: SiteImport): Answers {
  const out: Answers = {};
  for (const q of questions) {
    if (q.kind === "hours" && imp.hours && Object.keys(imp.hours).length) out[q.id] = JSON.stringify(imp.hours);
    if (q.kind === "list" && PEOPLE.has(q.id)) {
      // The team list, and anyone with a page of their own on the site who isn't in it.
      const names: string[] = [];
      for (const n of [...(imp.team ?? []).map((t) => t.name), ...(imp.details ?? []).filter((d) => d.kind === "person").map((d) => d.name)]) if (!names.some((x) => samePerson(x, n))) names.push(n.slice(0, 60));
      if (names.length) out[q.id] = names.slice(0, q.max);
    }
    if (q.kind === "list" && SERVICES.has(q.id) && imp.services?.length) out[q.id] = [...new Set(imp.services.map((x) => x.name.slice(0, 60)))].slice(0, q.max);
  }
  return out;
}
