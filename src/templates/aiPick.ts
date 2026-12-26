import { TEMPLATES } from ".";
import { resolve, type Answers, type Question } from "./types";

/**
 * Onboarding's open question read by a model instead of keywords: which template fits the owner's
 * own words (always the closest one: the plan is shaped to them afterwards), the answers those words already
 * give, and the business's name if they said it. Everything the model returns is checked against
 * the templates, so a wrong id or option is dropped, never used.
 */

export interface Pick {
  templateId: string;
  answers: Answers;
  name?: string;
}

/** The structured reply the model must give (JSON schema, strict). */
export const PICK_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["templateId", "answers", "name"],
  properties: {
    templateId: { type: "string", enum: TEMPLATES.filter((t) => t.id !== "blank").map((t) => t.id), description: "The closest template id from the list." },
    answers: {
      type: "array",
      description: "Only questions the owner's words clearly answer.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["question", "values"],
        properties: { question: { type: "string" }, values: { type: "array", items: { type: "string" } } },
      },
    },
    name: { type: ["string", "null"], description: "The business's name if the owner wrote it, else null." },
  },
} as const;

const describeQuestion = (q: Question) => {
  const label = resolve(q.label, {});
  if (q.kind === "choice") return `- ${q.id} (pick one): ${label} Options: ${q.options.map((o) => `${o.id} = ${o.label}`).join("; ")}`;
  if (q.kind === "multi") return `- ${q.id} (pick any): ${label} Options: ${q.options.map((o) => `${o.id} = ${o.label}`).join("; ")}`;
  if (q.kind === "list") return `- ${q.id} (list of names, up to ${q.max}): ${label}`;
  return null; // opening hours are set on the screen, not guessed
};

/** The instructions: what each template is for and the questions it asks. */
export function pickPrompt(): string {
  const list = TEMPLATES.filter((t) => t.id !== "blank")
    .map((t) => [`## ${t.id}: ${t.label}`, t.description, ...t.questions.map(describeQuestion).filter(Boolean)].join("\n"))
    .join("\n\n");
  return `A small-business owner describes their business and what they need. Pick the ready-made app that fits it, and fill in what their words already answer.

Ready-made apps:

${list}

Rules:
- Always pick the closest app, even when it isn't a perfect fit: the next step renames its pages and fields to suit their business, and they can change anything after. (Drop-off repairs are like a workshop; cleaning and other on-site services are like a trade; classes, sessions and shoots are booked like appointments.)
- A practice that sees clients or patients by appointment (chiropractor, physio, massage, dentist, counsellor, clinic, coach) is appointments, even when it also wants a website, quotes, invoices or treatment plans: add extras documents when they mention quotes, invoices, treatment plans or packages. Quote & invoice jobs is for trades that work on a client's site.
- For appointments, kind health is any health practice or clinic (chiropractic, physio, registered massage therapy, acupuncture, naturopathic, osteopathy, counselling), even one that also offers massage; kind wellness is spa-style massage, yoga and wellness without a health profession.
- A salon or studio that books its own clients and also rents out chairs or rooms: appointments, with extras chair_rent. Pick chair_rental only when renting out chairs or booths is the whole business.
- answers: only questions their words clearly answer, with option ids exactly as listed. For lists, use the names they wrote (e.g. their projects, team members, products), without notes in brackets.
- name: the business's name only if they wrote it.`;
}

/** Keeps only what the templates know: a real template, real questions, real options. */
export function cleanPick(raw: unknown): Pick | null {
  const r = raw as { templateId?: unknown; answers?: unknown; name?: unknown } | null;
  if (!r || typeof r.templateId !== "string") return null;
  // An empty plan is never shown: anything but a real template falls back to the keyword guess.
  const t = TEMPLATES.find((x) => x.id === r.templateId && x.id !== "blank");
  if (!t) return null;
  const answers: Answers = {};
  for (const a of Array.isArray(r.answers) ? r.answers : []) {
    const q = t.questions.find((x) => x.id === (a as { question?: unknown })?.question);
    const values = ((a as { values?: unknown }).values ?? []) as unknown[];
    if (!q || !Array.isArray(values)) continue;
    const strings = values.filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean);
    if (q.kind === "choice") {
      const v = strings.find((s) => q.options.some((o) => o.id === s));
      if (v) answers[q.id] = v;
    } else if (q.kind === "multi") {
      const v = strings.filter((s) => q.options.some((o) => o.id === s));
      if (v.length) answers[q.id] = [...new Set(v)];
    } else if (q.kind === "list") {
      const v = [...new Set(strings.map((s) => s.slice(0, 60)))].slice(0, q.max);
      if (v.length) answers[q.id] = v;
    }
  }
  const name = typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 80) : undefined;
  return { templateId: t.id, answers, ...(name ? { name } : {}) };
}
