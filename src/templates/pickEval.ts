import { TEMPLATES } from ".";
import type { Pick } from "./aiPick";
import { guessTemplate } from "./guess";

/**
 * Onboarding scenarios: owners' first sentences, run through the template pick several times to
 * see how steady it is (same words, same app and questions?) and what it costs. `expect` is the
 * app a person would choose; "either" lists more than one when the words fit two.
 */
export const PICK_SCENARIOS: { text: string; expect: string[] }[] = [
  { text: "I have a hair studio where I need help with bookings and renting out 3 chairs", expect: ["chair_rental", "appointments"] },
  { text: "I run a hair salon with 3 stylists and want online booking and fewer no-shows", expect: ["appointments"] },
  { text: "Barbershop, 2 barbers plus I rent one booth to a guy on weekends. Need to track booth rent", expect: ["chair_rental"] },
  { text: "I rent out 6 chairs in my salon to independent stylists and keep forgetting who paid rent", expect: ["chair_rental"] },
  { text: "Nail salon, walk-ins and bookings, 4 techs", expect: ["appointments"] },
  { text: "I'm a chiropractor, solo practice, I want patients to book online and get reminders", expect: ["appointments"] },
  { text: "Physio clinic with two physios, need appointments and intake notes", expect: ["appointments"] },
  { text: "Mobile dog grooming van, clients book a slot and I drive to them", expect: ["appointments"] },
  { text: "Tattoo studio, deposits for bookings and a waitlist", expect: ["appointments"] },
  { text: "Massage therapist working from home, want online booking and payments", expect: ["appointments"] },
  { text: "We repair cars and need a workshop board", expect: ["mechanic"] },
  { text: "Small auto repair garage, 3 mechanics, need job cards, quotes and invoices", expect: ["mechanic"] },
  { text: "Bike repair shop, people drop off bikes and we call when they're ready", expect: ["mechanic"] },
  { text: "I'm a landscaper and need quotes and invoices", expect: ["contractor"] },
  { text: "Plumbing business, two vans, I need to schedule jobs and send invoices", expect: ["contractor"] },
  { text: "Electrician, mostly residential, quotes then jobs then invoices", expect: ["contractor"] },
  { text: "House painting company, I want to track estimates and which jobs are on", expect: ["contractor"] },
  { text: "Residential cleaning company with 5 cleaners and recurring clients", expect: ["contractor", "appointments"] },
  { text: "I make candles and sell online", expect: ["maker_shop"] },
  { text: "Pottery studio, I sell mugs and bowls at markets and on Etsy and need to track stock", expect: ["maker_shop"] },
  { text: "Home bakery, custom cake orders for birthdays and weddings", expect: ["maker_shop"] },
  { text: "I knit and sell scarves, need to keep track of orders and yarn", expect: ["maker_shop"] },
  { text: "Glasses store, we sell frames and need inventory and a website", expect: ["glasses_shop"] },
  { text: "Optician shop with eye exams and frame sales", expect: ["glasses_shop", "appointments"] },
  { text: "Small design agency, 4 people, juggling client projects and deadlines", expect: ["projects"] },
  { text: "Freelance web developer, I want to track my client projects and tasks", expect: ["projects"] },
  { text: "I'm a wedding photographer, bookings, contracts and galleries", expect: ["appointments", "projects"] },
  { text: "Yoga studio with classes and memberships", expect: ["appointments", "blank"] },
  { text: "Food truck, I want to plan where we park each week and track sales", expect: ["blank"] },
  { text: "Tutoring business, 3 tutors, parents book lessons and pay monthly", expect: ["appointments"] },
];

export type PickOutcome = "template" | "none" | "cut_off" | "bad_json" | "error";

export interface PickRun {
  scenario: number;
  run: number;
  model: string;
  outcome: PickOutcome;
  /** What the model picked ("blank" when it said none). */
  picked: string | null;
  /** What the wizard would show: the pick, else its keyword guess, else "pick by hand". */
  shown: string;
  /** Questions the wizard then asks (max 3, not ones the words answered, not tick-boxes). */
  asks: string[];
  answered: string[];
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  ms: number;
  error?: string;
}

/** What the wizard does with a pick (or none): the app it shows and the questions it asks. */
export function wizardAfterPick(text: string, pick: Pick | null): { shown: string; asks: string[]; answered: string[] } {
  const kw = guessTemplate(text);
  const shown = pick?.templateId ?? kw?.templateId ?? "pick_by_hand";
  const answers = pick ? { ...(kw?.templateId === pick.templateId ? kw.answers : {}), ...pick.answers } : (kw?.answers ?? {});
  const known = Object.keys(answers);
  const t = TEMPLATES.find((x) => x.id === shown);
  const asks = (t?.questions ?? []).filter((q) => !known.includes(q.id) && q.kind !== "multi").slice(0, 3).map((q) => q.id);
  return { shown, asks, answered: known };
}

/** Per scenario: how often the most common app and question set came up, and what failed. */
export function summarize(runs: PickRun[], set: { text: string; expect: string[] }[] = PICK_SCENARIOS) {
  const by = new Map<number, PickRun[]>();
  for (const r of runs) by.set(r.scenario, [...(by.get(r.scenario) ?? []), r]);
  const top = (xs: string[]) => {
    const c = new Map<string, number>();
    for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
    return [...c].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  };
  const scenarios = [...by].map(([i, rs]) => {
    const [app, appN] = top(rs.map((r) => r.shown));
    const [flow, flowN] = top(rs.map((r) => `${r.shown}:${r.asks.join(",")}`));
    const s = set[i];
    return {
      i,
      text: s?.text,
      runs: rs.length,
      apps: [...new Set(rs.map((r) => r.shown))],
      sameApp: appN / rs.length,
      sameFlow: flowN / rs.length,
      mostly: app,
      flow,
      fits: s ? rs.filter((r) => s.expect.includes(r.shown)).length / rs.length : null,
      barren: rs.filter((r) => r.shown === "blank").length,
      failed: rs.filter((r) => r.outcome !== "template" && r.outcome !== "none").length,
    };
  });
  const n = runs.length || 1;
  const sum = (f: (r: PickRun) => number) => runs.reduce((a, r) => a + f(r), 0);
  return {
    runs: runs.length,
    allSameApp: scenarios.filter((s) => s.sameApp === 1).length,
    allSameFlow: scenarios.filter((s) => s.sameFlow === 1).length,
    scenarios: scenarios.length,
    fitRate: scenarios.reduce((a, s) => a + (s.fits ?? 0) * s.runs, 0) / n,
    barrenRate: scenarios.reduce((a, s) => a + s.barren, 0) / n,
    failRate: scenarios.reduce((a, s) => a + s.failed, 0) / n,
    avgCostUsd: sum((r) => r.costUsd) / n,
    totalCostUsd: sum((r) => r.costUsd),
    avgInputTokens: sum((r) => r.inputTokens) / n,
    avgOutputTokens: sum((r) => r.outputTokens) / n,
    avgMs: sum((r) => r.ms) / n,
    perScenario: scenarios,
  };
}

/** Daan's hair studio sentence, reworded the ways an owner might type it on a second or third try. */
export const HAIR_VARIANTS: { text: string; expect: string[] }[] = [
  "I have a hair studio where I need help with bookings and renting out 3 chairs",
  "I have a hair studio and need help with bookings and renting out 3 chairs",
  "Hair studio. I need help with bookings and with renting out my 3 chairs",
  "I own a hair studio, I do bookings and I rent out 3 chairs to other stylists",
  "hair studio, bookings + renting 3 chairs",
  "I run a hair studio. Help me with client bookings and the 3 chairs I rent out",
  "I have a hair salon where I need help with bookings and renting out 3 chairs",
  "I have a hair studio where I need help with appointments and renting out three chairs",
  "My hair studio needs online booking, and I rent out 3 chairs to stylists",
  "I have a hair studio, need bookings and chair rental for 3 chairs",
].map((text) => ({ text, expect: ["appointments", "chair_rental"] }));
