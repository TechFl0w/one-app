import type { Answers } from "./types";

/**
 * Onboarding's open question ("What business do you run, and what do you need help with?")
 * turned into a starting point: which template, and the answers the text already gives.
 * Keyword rules, first match wins; the owner can always pick another.
 */
const RULES: { template: string; when: RegExp; unless?: RegExp; answers?: Answers }[] = [
  // Renting chairs out is the whole business only when there's no booking of their own clients.
  { template: "chair_rental", when: /\b(rent(ing)? (out )?((my|our|\d+|two|three|four|five|six) )?(chairs?|booths?|stations?)|chair rental|booth rent)/i, unless: /\b(bookings?|appointments?|book online|clients book)\b/i },
  // A farm before the workshop: farmers fix machines and haul grain, but they run a farm.
  { template: "farm", when: /\b(farm(s|ing|er|ers)?|grain|ranch\w*|cattle|acres|combines?|seeding|harvest\w*|canola|wheat|barley|crop ?land)\b/i, unless: /\b(pharm\w*|farmers'? markets?|server farm|bakery|candles?|projects?|software|saas|apps?)\b/i },
  { template: "mechanic", when: /\b(mechanic|garage|auto ?(repair|shop)|car repair|repair cars|fix cars|cars|body ?shop|workshop|tyres?|tires?|brakes?|oil change|vehicles?|bikes?|bicycles?|e-?bikes?|scooters?|motorcycles?|repair shop|(drop|drops|dropped) (off|them off))\b/i },
  // Who they are comes before what they send: a chiropractor who also sends quotes books patients.
  // A health profession names the clinic, even one that also offers massage or skin care.
  { template: "appointments", when: /\b(physio\w*|chiro\w*|dentist\w*|osteopath\w*|counsell?\w*|acupunct\w*|naturopath\w*|kinesiolog\w*|rmts?|registered massage)\b/i, answers: { kind: "health" } },
  { template: "appointments", when: /\b(hair|barber|stylists?|salon)\b/i, answers: { kind: "hair" } },
  { template: "appointments", when: /\b(nails?|manicure|pedicure)\b/i, answers: { kind: "nails" } },
  { template: "appointments", when: /\b(lash|brow|beauty|facial|skin|wax\w*|spa)\b/i, answers: { kind: "beauty" } },
  { template: "appointments", when: /\b(massage|wellness|yoga|pilates)\b/i, answers: { kind: "wellness" } },
  { template: "appointments", when: /\b(physio\w*|therap\w*|clinic|chiro\w*|dentist|osteo\w*|counsell?\w*)\b/i, answers: { kind: "health" } },
  { template: "appointments", when: /\b(coach\w*|tutor\w*|lessons?|teach\w*|trainer)\b/i, answers: { kind: "coaching" } },
  { template: "contractor", when: /\b(landscap\w*|garden(ing|er)?|lawn)\b/i, answers: { trade: "landscaping" } },
  { template: "contractor", when: /\b(electric\w*|wiring|panel upgrade)\b/i, answers: { trade: "electrical" } },
  { template: "contractor", when: /\b(plumb\w*|heating|hvac|boiler)\b/i, answers: { trade: "plumbing" } },
  { template: "contractor", when: /\b(builders?|home ?build\w*|building (contractor|company|work)|renovat\w*|carpent\w*|roofing|construction|handyman|painter|decorat\w*|contractor|trades?(man|person)?)\b/i, answers: { trade: "building" } },
  { template: "contractor", when: /\b(quotes?|estimates?|invoic\w*|scope of work|cleaning company|cleaners?)\b/i, answers: { trade: "other" } },
  { template: "projects", when: /\b(projects?|roadmaps?|sprints?|backlog|kanban|to-?do lists?|task (lists?|boards?|management)|software|saas|start-?up|tech company|dev(elopment)? (team|studio)|agency|youtube channel\w*|podcast)\b/i },
  { template: "glasses_shop", when: /\b(glasses|eyewear|eye ?wear|optical (shop|store)|opticians?|frames? (shop|store)|sunglasses|spectacles)\b/i },
  { template: "maker_shop", when: /\b(sell|shop|etsy|orders?|products?|handmade|make (candles|soap|jewel\w*|cakes|art)|bakery|candles?|jewel\w*)\b/i },
  { template: "appointments", when: /\b(appointments?|bookings?|book online|clients book)\b/i, answers: { kind: "other" } },
];

export function guessTemplate(text: string): { templateId: string; answers: Answers } | null {
  const t = text.trim();
  if (t.length < 3) return null;
  const rule = RULES.find((r) => r.when.test(t) && !r.unless?.test(t));
  if (!rule) return null;
  const answers: Answers = { ...(rule.answers ?? {}) };
  // What they asked for help with switches those parts on (appointments).
  if (rule.template === "appointments") {
    const extras = ["reminders"];
    if (/no.?shows?|deposits?|pay(ments?)? up ?front/i.test(t)) extras.push("deposits");
    if (/reviews?/i.test(t)) extras.push("reviews");
    if (/rebook|come back|regulars/i.test(t)) extras.push("rebook");
    if (/\brent(ing)?( out)?\b[^.]*\b(chairs?|booths?|rooms?|stations?)\b|\b(chair|booth) (rental|rent)\b/i.test(t)) extras.push("chair_rent");
    else if (/rooms?|stations?|chairs?|beds?/i.test(t)) extras.push("stations");
    if (/quotes?|estimates?|invoic\w*|treatment plans?|packages?/i.test(t)) extras.push("documents");
    if (extras.length > 1) answers.extras = extras;
  }
  // A farm: the crops it names, and hiring when it hires for the season.
  if (rule.template === "farm") {
    const known = ["Wheat", "Durum", "Canola", "Barley", "Oats", "Flax", "Peas", "Lentils", "Soybeans", "Corn", "Rye", "Mustard", "Chickpeas", "Hay", "Pasture"];
    const grown = known.filter((c) => new RegExp(`\\b${c}\\b`, "i").test(t));
    if (grown.length) answers.crops = grown;
    if (/\b(hir(e|es|ing)|workers?|seasonal (help|staff)|recruit\w*)\b/i.test(t)) answers.extras = ["grain", "repairs", "hiring"];
  }
  // A list of projects ("- OneApp", "1. Farm Hub") becomes the projects themselves.
  if (rule.template === "projects") {
    const items = [...t.matchAll(/^\s*(?:[-*•]|\d+[.)])\s+(.+)$/gm)].map((m) => m[1].replace(/\s*\([^)]*\)\s*$/, "").trim()).filter(Boolean);
    if (items.length) answers.projects = [...new Set(items)].slice(0, 30);
  }
  return { templateId: rule.template, answers };
}

/** A business name from the text when it says one ("I run Studio Mila, a hair salon…"). */
export function guessName(text: string): string | null {
  const m = /\b(?:called|named|I run|we run|I own|we are|we're|I'm)\s+((?:[A-Z][\w'&.-]*\s?){1,5})/.exec(text);
  const name = m?.[1]?.trim().replace(/[,.]$/, "");
  return name && name.length >= 2 && !/^(A|An|The)$/i.test(name) ? name.slice(0, 80) : null;
}
