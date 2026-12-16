/**
 * Searching the icon library by what an owner would type ("garden", "haircut", "fast"), not only by
 * the icons' own names. Pure, so it's tested without the library itself.
 */

/** Everyday words → icon names that show them (only names the library has are ever shown). */
const WORDS: [RegExp, string[]][] = [
  [/garden|yard|lawn|landscap|plant|grass|hedge|tree|flower|mow/, ["leaf", "sprout", "flower", "flower-2", "trees", "tree-deciduous", "tree-pine", "shovel", "shrub", "fence"]],
  [/electric|wiring|wire|power|volt|outlet|panel|light|lamp|energy/, ["zap", "plug", "plug-zap", "lightbulb", "cable", "battery-charging", "sun", "lamp", "power"]],
  [/hair|salon|barber|cut|style|beauty/, ["scissors", "sparkles", "brush", "spray-can", "sparkle", "wand-sparkles"]],
  [/nail|spa|manicure|pedicure|massage|relax/, ["sparkles", "gem", "flower-2", "hand", "heart", "bath"]],
  [/health|chiro|spine|back|therapy|wellness|pain|body|treat|care|doctor|clinic|physio/, ["heart-pulse", "activity", "stethoscope", "hand-heart", "bone", "person-standing", "heart-handshake", "accessibility"]],
  [/book|calendar|appoint|schedule|date|day|week/, ["calendar-check", "calendar-days", "calendar-clock", "clock"]],
  [/time|hour|fast|quick|speed|same.?day|prompt|on.?time/, ["clock", "timer", "rocket", "zap", "alarm-clock", "hourglass"]],
  [/phone|call|talk|contact|message|chat|email|mail/, ["phone", "phone-call", "message-circle", "mail", "messages-square"]],
  [/money|price|quote|cost|pay|fee|cheap|afford|budget|estimate/, ["dollar-sign", "receipt", "badge-dollar-sign", "wallet", "calculator", "piggy-bank", "hand-coins"]],
  [/safe|insur|warrant|guarant|licen|certif|trust|secure|protect/, ["shield-check", "badge-check", "award", "shield", "file-check", "lock"]],
  [/team|people|staff|family|friend|community|client|customer/, ["users", "user-round", "heart-handshake", "handshake", "smile"]],
  [/home|house|residential|renovat|kitchen|bath|roof/, ["house", "home", "door-open", "sofa", "bath", "warehouse"]],
  [/business|commercial|office|shop|store|retail/, ["building-2", "store", "briefcase", "shopping-bag"]],
  [/car|truck|van|deliver|ship|move|travel|drive/, ["truck", "car", "package", "map-pin", "route"]],
  [/clean|wash|tidy|fresh|dust/, ["spray-can", "sparkles", "brush", "droplets", "wind"]],
  [/star|rating|review|quality|best|top|award|happy/, ["star", "thumbs-up", "award", "trophy", "message-square-quote", "smile"]],
  [/eco|green|environment|recycl|natural|organic/, ["leaf", "recycle", "sprout", "earth"]],
  [/tool|repair|fix|install|build|construct|contractor|maintain|service/, ["wrench", "hammer", "drill", "hard-hat", "ruler", "settings", "construction"]],
  [/paint|colou?r|design|art|creative/, ["paintbrush", "paint-roller", "palette", "pen-tool", "brush"]],
  [/water|plumb|pipe|leak|drain|pool/, ["droplet", "droplets", "shower-head", "waves", "pipette"]],
  [/area|location|map|where|local|town|city|near/, ["map-pin", "map", "navigation", "compass", "locate"]],
  [/food|eat|coffee|cafe|restaurant|bake|cook|menu|drink/, ["utensils", "coffee", "chef-hat", "cake-slice", "wine", "pizza", "croissant"]],
  [/glass|eye|vision|optic|sight/, ["glasses", "eye", "scan-eye", "sun"]],
  [/dog|cat|pet|animal|vet/, ["dog", "cat", "paw-print", "bone", "fish"]],
  [/kid|child|baby|school|learn|teach|class|lesson|course/, ["baby", "school", "graduation-cap", "book-open", "pencil", "puzzle"]],
  [/fit|gym|sport|train|exercise|yoga|run/, ["dumbbell", "bike", "heart-pulse", "trophy", "activity", "person-standing"]],
  [/photo|camera|picture|video|film/, ["camera", "image", "video", "aperture", "film"]],
  [/music|sound|audio|sing/, ["music", "headphones", "mic", "guitar"]],
  [/gift|present|special|offer|deal|discount|sale/, ["gift", "tag", "percent", "badge-percent", "ticket"]],
  [/snow|winter|cold|heat|hvac|furnace|air|cool/, ["snowflake", "thermometer", "flame", "fan", "wind", "air-vent"]],
  [/question|faq|help|support|advice|answer/, ["circle-help", "life-buoy", "info", "message-circle-question", "lightbulb"]],
  [/step|process|plan|check|list|easy|simple/, ["list-checks", "circle-check", "clipboard-check", "route", "check"]],
];
/** Shown before anything is typed, after the ones that fit the card. */
const STARTERS = ["star", "heart", "check", "shield-check", "clock", "map-pin", "phone", "calendar-check", "sparkles", "award", "users", "thumbs-up", "leaf", "zap", "wrench", "smile"];

/** Icon names for what's typed (or, with nothing typed, for the card's words), best first, at most `max`. */
export function iconMatches(names: readonly string[], query: string, hint = "", max = 60): string[] {
  const has = new Set(names);
  const out: string[] = [];
  const add = (n: string) => {
    if (out.length < max && has.has(n) && !out.includes(n)) out.push(n);
  };
  const q = query.trim().toLowerCase();
  const byWords = (text: string) => {
    for (const [re, list] of WORDS) if (re.test(text)) list.forEach(add);
  };
  if (!q) {
    byWords(hint.toLowerCase());
    STARTERS.forEach(add);
    return out;
  }
  const slug = q.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  // The library's own names first (exact, then starting with it, then containing it), then the everyday words.
  if (slug) {
    add(slug);
    for (const n of names) if (n.startsWith(slug)) add(n);
  }
  byWords(q);
  if (slug) for (const n of names) if (n.includes(slug)) add(n);
  // Several words: any of them.
  for (const w of q.split(/[^a-z0-9]+/).filter((x) => x.length > 2)) for (const n of names) if (n.split("-").includes(w)) add(n);
  return out;
}
