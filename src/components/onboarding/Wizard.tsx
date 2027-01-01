"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ArrowLeft, Check, ChevronDown, Globe, Plus, RotateCcw, Sparkles, X } from "lucide-react";
import { StitchLoader } from "@/components/brand/Brand";
import { TEMPLATES, templateById, type Answers, type Question } from "@/templates";
import { initialValue, resolve } from "@/templates/types";
import { HoursEditor } from "./HoursEditor";
import { guessName, guessTemplate } from "@/templates/guess";
import { TemplateIcon } from "./kinds";

const EXAMPLES = [
  { short: "Hair salon", text: "I run a hair salon and want online booking" },
  { short: "Landscaper", text: "I'm a landscaper and need quotes and invoices" },
  { short: "Car repair", text: "We repair cars and need a workshop board" },
  { short: "Candle maker", text: "I make candles and sell online" },
];
/** The three stages the owner moves through, named on the stepper at the top. */
const STAGES = ["Describe", "A few questions", "Your plan"];
import { AssistantBuildPreview, BuildPreview } from "./BuildPreview";
import { pickTemplateFromWords } from "@/app/onboarding-actions";
import { tailorPlan } from "@/app/plan-actions";
import { applyTailoring, type Tailoring } from "@/templates/tailor";
import { encodePlan } from "@/engine/planCode";
import { SignUpToBuild } from "@/components/auth/SignUpToBuild";
import { trackPlatform } from "@/components/analytics/PlatformAnalytics";
import { WebsiteImport } from "@/components/site/WebsiteImport";
import { importDescription, type SiteImport } from "@/engine/siteImport";
import { websiteAnswers } from "@/engine/websiteAnswers";

/** The interview's answers, kept in this browser while the owner signs up (so nothing is asked twice). */
const DRAFT_KEY = "one-onboarding-draft";
type Draft = { templateId: string; name: string; answers: Answers; known: string[]; about?: string; hidePages?: string[]; tailoring?: Tailoring; imported?: SiteImport; at: number };
function saveDraft(d: Omit<Draft, "at">) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...d, at: Date.now() }));
  } catch {}
}
function readDraft(): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null") as Draft | null;
    return d && Date.now() - d.at < 24 * 3_600_000 && templateById(d.templateId) ? d : null;
  } catch {
    return null;
  }
}

/**
 * Everything so far (step, answers, the plan the assistant shaped), kept in this browser on every
 * change, so a refresh lands on the same step with the same plan and the assistant isn't asked
 * again. Gone after a day, on Start over, and once the app is built.
 */
const PROGRESS_KEY = "one-onboarding-progress";
const PROGRESS_VERSION = 1;
const PROGRESS_DAYS = 1;
/** The shaped plan, and the words and app it was shaped for (asked again only when those change). */
type Shaped = { for: string; tailoring: Tailoring; suggested: Answers };
type Progress = {
  v: number;
  at: number;
  templateId: string | null;
  name: string;
  about: string;
  picking: boolean;
  known: string[];
  answers: Answers;
  hidePages: string[];
  step: number;
  readFor: string;
  shaped: Shaped | null;
  /** What the owner kept from their current website (optional: older saves don't have it). */
  imported?: SiteImport | null;
};
function readProgress(): Progress | null {
  try {
    const p = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "null") as Progress | null;
    if (!p || p.v !== PROGRESS_VERSION || Date.now() - p.at > PROGRESS_DAYS * 86_400_000) return null;
    if (p.templateId && !templateById(p.templateId)) return null;
    return p;
  } catch {
    return null;
  }
}
const clearDraft = () => {
  try {
    localStorage.removeItem(DRAFT_KEY);
    localStorage.removeItem(PROGRESS_KEY);
  } catch {}
};
const shapeKey = (templateId: string, words: string) => `${templateId}\n${words.trim()}`;

type BuildAction = (input: { templateId: string; name: string; timezone: string; answers: Answers; about?: string; hidePages?: string[]; tailoring?: Tailoring; imported?: SiteImport; website?: string }) => Promise<{ error?: string }>;

/**
 * Onboarding interview: kind of business + name → 3 short questions → "Here's what I'll build"
 * → Build it. Signed out (no `build`), the last step opens sign-up right there; the answers wait in
 * this browser and, back from sign-up (`resume`), the app builds straight away.
 */
export function Wizard({ build, resume = false, signUp = false }: { build?: BuildAction; resume?: boolean; signUp?: boolean }) {
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const [picking, setPicking] = useState(false);
  // Answers the owner's own words already gave (the trade, the kind of salon) aren't asked again.
  const [known, setKnown] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Answers>({});
  // Pages the owner took off the menu on the preview (hidden, can be shown again later).
  const [hidePages, setHidePages] = useState<string[]>([]);
  // What the owner kept from their current website: it fills the name, the description and, once
  // built, the website and the shop's details.
  const [imported, setImported] = useState<SiteImport | null>(null);
  // The website address typed (kept as the business's website even when nothing was kept from it), and whether a reading waits.
  const siteState = useRef<{ url: string; waiting: boolean }>({ url: "", waiting: false });
  // A reading of their website under way: Continue waits for it (it fills in the team, services and hours).
  const [siteReading, setSiteReading] = useState(false);
  // The website reader opens on request (most owners skip it); once open, or once used, it stays.
  const [siteOpen, setSiteOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const resumed = useRef(false);
  // While coming back from sign-up there's nothing to ask: show the build happening instead.
  const [resuming, setResuming] = useState(resume && !!build);

  // The assistant's shaping of the plan (names in the owner's words, starting items, sample records).
  const [shaped, setShaped] = useState<Shaped | null>(null);
  const [shaping, setShaping] = useState(false);
  const shapingFor = useRef("");

  const template = templateId ? templateById(templateId) : undefined;
  const shapedNow = template && shaped && shaped.for === shapeKey(template.id, about) ? shaped : null;
  // Starting items and switches the assistant suggested fill in what the owner hasn't answered;
  // the questions are still asked, already filled in.
  // What their current website says (opening hours, the people, the services) answers those questions first.
  const fromSite = useMemo<Answers>(() => (template && imported ? websiteAnswers(template.questions ?? [], imported) : {}), [template, imported]);
  const effective = useMemo<Answers>(() => ({ ...(shapedNow?.suggested ?? {}), ...fromSite, ...answers }), [shapedNow, fromSite, answers]);
  // At most three follow-up questions; anything after that starts from its default (changeable later).
  // Tick-boxes (extras like reminders) aren't a step of their own: they're switches on the preview,
  // next to what they change.
  const questions = (template?.questions ?? []).filter((q) => !known.includes(q.id) && q.kind !== "multi").slice(0, 3);
  const switches = (template?.questions ?? []).filter((q): q is Question & { kind: "multi" } => q.kind === "multi");
  const lastStep = questions.length + 1; // 0 = type+name, 1..n = questions, n+1 = preview
  // "Something else": the assistant builds it from the owner's description after sign-up.
  const blank = template?.id === "blank";
  const timezone = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" : "UTC";
  // (The React compiler memoizes these.)
  const built = template && !blank && step === lastStep ? template.build({ name: name.trim() || "Your business", timezone: "UTC" }, effective) : null;
  const preview = template && built ? { ...built, blueprint: applyTailoring(built.blueprint, shapedNow?.tailoring, template.id) } : null;
  const plan = template && preview ? encodePlan({ t: template.id, n: name.trim() || "Your business", tz: timezone, a: effective, h: hidePages, ...(shapedNow ? { x: shapedNow.tailoring } : {}) }) : undefined;

  // Shapes the plan in the background while the owner answers the questions (once per description).
  const shape = (tid: string, words: string, nm: string, a: Answers, given: string[]) => {
    const key = shapeKey(tid, words);
    if (tid === "blank" || words.trim().length < 15 || shapingFor.current === key || shaped?.for === key) return;
    shapingFor.current = key;
    setShaping(true);
    void tailorPlan({ text: words, templateId: tid, name: nm, answers: a, given })
      .catch(() => null)
      .then((r) => {
        if (shapingFor.current !== key) return;
        setShaping(false);
        if (r) setShaped({ for: key, tailoring: r.tailoring, suggested: r.suggested });
      });
  };

  const describe = (text: string) => {
    setAbout(text);
    const g = guessTemplate(text);
    if (g && !picking) {
      if (g.templateId !== templateId) setHidePages([]);
      setTemplateId(g.templateId);
      setAnswers(g.answers);
      setKnown(Object.keys(g.answers));
    }
    const n = guessName(text);
    if (n && !name.trim()) setName(n);
  };
  // The owner's words are read once by the assistant on Continue (unless they picked by hand):
  // it picks the closest ready-made app and fills in what they already said, or none.
  const [reading, setReading] = useState(false);
  const readFor = useRef("");
  const answersNow = useRef<Answers>({});
  const knownNow = useRef<string[]>([]);
  const next = async () => {
    setError(null);
    if (step === 0 && siteState.current.waiting) {
      setError("Keep what I found on your website first: tick “This is my own business’s website” and press “Use what’s ticked”, or press Skip.");
      return;
    }
    if (step === 0) {
      answersNow.current = answers;
      knownNow.current = known;
      let tid = templateId;
      let nm = name;
      const words = about.trim();
      if (!picking && words.length >= 15 && readFor.current !== words) {
        readFor.current = words;
        setReading(true);
        const pick = await pickTemplateFromWords(words).catch(() => null);
        setReading(false);
        if (pick) {
          if (pick.templateId !== templateId) setHidePages([]);
          tid = pick.templateId;
          // What the words plainly say (their list of projects, "hair salon") stays, and the
          // model's reading adds to it: an answer it leaves out never undoes one we already had.
          const kw = guessTemplate(words);
          const merged: Answers = { ...(kw?.templateId === pick.templateId ? kw.answers : {}), ...pick.answers };
          // What their website says (hours, people, services) is asked for again, filled in from the site, to confirm.
          if (imported) for (const k of Object.keys(websiteAnswers(templateById(pick.templateId)?.questions ?? [], imported))) delete merged[k];
          setTemplateId(pick.templateId);
          setAnswers(merged);
          setKnown(Object.keys(merged));
          answersNow.current = merged;
          knownNow.current = Object.keys(merged);
          if (pick.name && !nm.trim()) setName((nm = pick.name));
        }
      }
      if (!tid) {
        setPicking(true);
        return setError("Tell me a bit more, or pick the closest below.");
      }
      if (!nm.trim()) return setError("Give your business a name.");
      if (tid === "blank" && words.length < 15) return setError("Tell me in a sentence or two what you need — the assistant builds it from that.");
      shape(tid, words, nm, answersNow.current, knownNow.current);
      return setStep(1);
    }
    setStep((s) => Math.min(s + 1, lastStep));
  };

  /** Set while the app is being built: nothing more is saved (the build clears what was). */
  const leaving = useRef(false);
  const [saveAgain, setSaveAgain] = useState(0);

  const buildFrom = (d: { templateId: string; name: string; answers: Answers; about?: string; hidePages?: string[]; tailoring?: Tailoring; imported?: SiteImport }) =>
    startTransition(async () => {
      if (!build) return;
      // On success build() redirects to the new app and never comes back here, so the saved progress
      // goes first (and isn't written again on the way out). Only errors come back: then it's saved
      // again, so nothing is lost.
      leaving.current = true;
      clearDraft();
      // Counted before the build: on success it redirects and never comes back here.
      trackPlatform("create_app");
      const r = await build({ templateId: d.templateId, name: d.name, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", answers: d.answers, about: d.about, hidePages: d.hidePages, tailoring: d.tailoring, ...(d.imported ? { imported: d.imported } : siteState.current.url.trim() ? { website: siteState.current.url.trim() } : {}) });
      if (r?.error) {
        leaving.current = false;
        setSaveAgain((n) => n + 1);
        setError(r.error);
      }
    });
  const submit = () => template && buildFrom({ templateId: template.id, name, answers: effective, about, hidePages, tailoring: shapedNow?.tailoring, ...(imported ? { imported } : {}) });

  /** Uses what the owner kept from their current website: its name, and a description from it when they haven't written one. */
  const keepWebsite = (kept: SiteImport) => {
    setImported(kept);
    // What the website says (people, services, hours) replaces anything answered before, from an
    // earlier try or the assistant's guess: those questions are asked again, filled in from the site.
    const fromIt = Object.keys(websiteAnswers(template?.questions ?? [], kept));
    if (fromIt.length) {
      const drop = (a: Answers) => Object.fromEntries(Object.entries(a).filter(([k]) => !fromIt.includes(k)));
      setAnswers((a) => drop(a));
      setKnown((k) => k.filter((x) => !fromIt.includes(x)));
      answersNow.current = drop(answersNow.current);
      knownNow.current = knownNow.current.filter((x) => !fromIt.includes(x));
    }
    // And Continue reads the description again with the website in hand.
    readFor.current = "";
    if (kept.name && !name.trim()) setName(kept.name.slice(0, 80));
    const desc = importDescription(kept);
    if (desc && about.trim().length < 15) describe(desc);
  };

  // A refresh lands where the owner was: put back what's saved in this browser, once, on arrival.
  const [restored, setRestored] = useState(false);
  /* eslint-disable react-hooks/set-state-in-effect -- once, on arrival: this browser's saved progress (localStorage isn't there on the server) */
  useEffect(() => {
    if (resume && build) {
      setRestored(true);
      return;
    }
    const p = readProgress();
    if (p) {
      setTemplateId(p.templateId);
      setName(p.name);
      setAbout(p.about);
      setPicking(p.picking);
      setKnown(p.known);
      setAnswers(p.answers);
      setHidePages(p.hidePages);
      setStep(p.step);
      setShaped(p.shaped);
      setImported(p.imported ?? null);
      readFor.current = p.readFor;
    }
    setRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */
  // … and keep it saved on every change.
  useEffect(() => {
    if (!restored || leaving.current) return;
    const empty = !templateId && !about.trim() && !name.trim();
    try {
      if (empty) localStorage.removeItem(PROGRESS_KEY);
      else {
        const p: Progress = { v: PROGRESS_VERSION, at: Date.now(), templateId, name, about, picking, known, answers, hidePages, step, readFor: readFor.current, shaped, imported };
        localStorage.setItem(PROGRESS_KEY, JSON.stringify(p));
      }
    } catch {}
  }, [restored, templateId, name, about, picking, known, answers, hidePages, step, shaped, imported, saveAgain]);
  // A refresh after the questions: the shaped plan may not have come back yet; ask once more.
  /* eslint-disable react-hooks/set-state-in-effect -- asks the server once the saved progress is back */
  useEffect(() => {
    if (!restored || !template || step === 0 || shapedNow) return;
    shape(template.id, about, name, answers, known);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once the saved progress is back
  }, [restored]);
  /* eslint-enable react-hooks/set-state-in-effect */
  const startOver = () => {
    clearDraft();
    shapingFor.current = "";
    readFor.current = "";
    setTemplateId(null);
    setName("");
    setAbout("");
    setPicking(false);
    setKnown([]);
    setAnswers({});
    setHidePages([]);
    setShaped(null);
    setShaping(false);
    setImported(null);
    setError(null);
    setStep(0);
  };

  // Back from sign-up: put the answers back and build without asking anything again.
  useEffect(() => {
    if (!resume || !build || resumed.current) return;
    resumed.current = true;
    const d = readDraft();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- no saved answers: show the interview
    if (!d) return setResuming(false);
    setTemplateId(d.templateId);
    setName(d.name);
    setAnswers(d.answers);
    setKnown(d.known);
    setAbout(d.about ?? "");
    setHidePages(d.hidePages ?? []);
    setImported(d.imported ?? null);
    if (d.tailoring) setShaped({ for: shapeKey(d.templateId, d.about ?? ""), tailoring: d.tailoring, suggested: {} });
    buildFrom(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, [resume, build]);

  const q = step >= 1 && step <= questions.length ? questions[step - 1] : null;

  // The step saved in this browser can point past the questions of an app changed since.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- keeps a restored step in range
    if (step > lastStep) setStep(lastStep);
  }, [step, lastStep]);

  if (resuming && !error) {
    return (
      <div className="card w-full max-w-xl p-8 text-center" role="status">
        <StitchLoader className="mx-auto max-w-60" />
        <h1 className="mt-4 text-[22px] font-semibold tracking-[-0.02em]">Stitching your system…</h1>
        <p className="mt-1 text-sm text-muted">Setting up the pages, fields and sample records for {name || "your business"}. This takes a few seconds.</p>
      </div>
    );
  }

  return (
    <div className={`card w-full self-start ${step === lastStep && template && !blank ? "max-w-4xl" : "max-w-2xl"}`}>
      <div className="flex items-center gap-3 border-b border-line-soft px-5 py-3 sm:px-7">
        {step > 0 ? (
          <button type="button" className="-ml-1.5 rounded-md p-1.5 text-muted hover:bg-ground hover:text-ink" onClick={() => setStep((s) => s - 1)} aria-label="Back" data-no-feedback>
            <ArrowLeft className="h-4 w-4" />
          </button>
        ) : null}
        {/* Where the owner is: describe, a few questions (counted once the app is picked), the plan. */}
        <ol className="flex min-w-0 flex-1 items-center gap-1.5 text-[12px] sm:gap-2.5" aria-label="Steps">
          {STAGES.map((label, i) => {
            const stage = step === 0 ? 0 : step === lastStep ? 2 : 1;
            const done = i < stage;
            const now = i === stage;
            return (
              <li key={label} className="flex min-w-0 items-center gap-1.5 sm:gap-2.5" aria-current={now ? "step" : undefined}>
                {i > 0 && <span className={`h-px w-3 shrink-0 sm:w-6 ${done || now ? "bg-accent" : "bg-line"}`} aria-hidden />}
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${done ? "bg-accent text-on-accent" : now ? "border border-accent text-accent" : "border border-line text-faint"}`}>
                  {done ? <Check className="h-3 w-3" aria-hidden /> : i + 1}
                </span>
                <span className={`truncate ${now ? "font-medium text-ink" : "text-muted"} ${now ? "" : "hidden sm:inline"}`}>
                  {label}
                  {now && i === 1 && questions.length > 1 && <span className="num ml-1 text-faint">{step}/{questions.length}</span>}
                </span>
              </li>
            );
          })}
        </ol>
        {(step > 0 || about.trim() || name.trim()) && (
          <button type="button" className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted hover:bg-ground hover:text-ink" onClick={startOver} title="Clear your answers and start again" data-no-feedback>
            <RotateCcw className="h-3 w-3" /> <span className="hidden sm:inline">Start over</span>
          </button>
        )}
      </div>

      <div className="px-5 py-6 sm:px-7 sm:py-7">
      {step === 0 && (
        <div className="space-y-6">
          <div>
            <h1 className="font-display text-[26px] leading-tight tracking-[-0.02em] sm:text-[30px]">
              Tell me about your <span className="font-serif text-[1.12em] font-normal italic">business</span>
            </h1>
            <p className="mt-1.5 text-sm text-muted">What you do and what you need help with, in your own words. I’ll ask two or three quick questions, show you the plan, then build it.</p>
          </div>

          <div className="space-y-2.5">
            <textarea
              className="input min-h-32 resize-y text-[15px] leading-relaxed"
              value={about}
              onChange={(e) => describe(e.target.value)}
              placeholder="I run a hair salon with 3 stylists and want online booking and fewer no-shows"
              maxLength={600}
              autoFocus
              aria-label="Your business, in your own words"
            />
            {!about.trim() && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-0.5 text-xs text-faint">Try:</span>
                {EXAMPLES.map((ex) => (
                  <button key={ex.short} type="button" title={ex.text} className="rounded-md border border-line bg-ground px-2.5 py-1 text-xs text-muted transition-colors hover:border-accent/40 hover:bg-accent-tint hover:text-accent" onClick={() => describe(ex.text)} data-no-feedback>
                    {ex.short}
                  </button>
                ))}
              </div>
            )}
          </div>

          {template && !picking ? (
            <TemplateRow id={template.id} label={template.label} description={template.description} onChange={() => setPicking(true)} />
          ) : (
            <fieldset>
              <legend className="label mb-2">{picking ? "Which is closest?" : "Or pick the closest"}</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {TEMPLATES.map((t) => {
                  const on = templateId === t.id;
                  return (
                    <label key={t.id} title={t.description} className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-2.5 py-2.5 transition-colors has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-[color-mix(in_srgb,var(--accent)_18%,transparent)] ${on ? "border-accent bg-accent-tint" : "border-line hover:border-accent/40 hover:bg-ground"}`}>
                      <input type="radio" name="template" className="sr-only" checked={on} onChange={() => { setTemplateId(t.id); setAnswers({}); setKnown([]); setHidePages([]); setPicking(true); }} />
                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${on ? "bg-accent text-on-accent" : "bg-ground text-muted"}`}>
                        <TemplateIcon id={t.id} className="h-4 w-4" />
                      </span>
                      <span className={`min-w-0 text-[13px] font-medium leading-tight ${on ? "text-accent" : ""}`}>{t.label}</span>
                    </label>
                  );
                })}
              </div>
              {template && <p className="mt-2.5 text-xs text-muted"><b className="font-medium text-ink">{template.label}:</b> {template.description}</p>}
            </fieldset>
          )}

          <div className="space-y-4 border-t border-line-soft pt-5">
            <div>
              <label className="label" htmlFor="biz-name">Business name</label>
              <input id="biz-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Studio Mila" maxLength={80} />
            </div>
            {siteOpen || imported ? (
              <div className="rounded-lg border border-line bg-ground/60 p-4">
                <WebsiteImport compact used={imported} onUse={keepWebsite} onState={(x) => { siteState.current = x; setSiteReading(!!x.reading); if (!x.waiting && !x.reading) setError(null); }} />
              </div>
            ) : (
              <button type="button" className="group flex w-full items-center gap-3 rounded-lg border border-dashed border-line px-3.5 py-3 text-left transition-colors hover:border-accent/50 hover:bg-accent-tint/40" onClick={() => setSiteOpen(true)} data-no-feedback>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-ground text-muted group-hover:text-accent">
                  <Globe className="h-4 w-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">Have a website already?</span>
                  <span className="block text-xs text-muted">I’ll read it and bring over your services, team, hours and photos. Optional.</span>
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-faint" aria-hidden />
              </button>
            )}
          </div>
        </div>
      )}

      {q && <QuestionStep key={q.id} question={q} answers={effective} value={effective[q.id] ?? initialValue(q, effective)} fromSite={q.id in fromSite && !(q.id in answers) && imported ? hostOf(imported.url) : undefined} onChange={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))} />}

      {step === lastStep && template && (
        <div className="space-y-5">
          <div>
            <h1 className="font-display text-[26px] leading-tight tracking-[-0.02em] sm:text-[30px]">Here’s what I’ll <span className="font-serif text-[1.12em] font-normal italic">build</span></h1>
            <p className="mt-1 text-sm text-muted">
              For {name.trim()}.{" "}
              {blank ? "Nothing prebuilt — your assistant makes it from what you wrote." : "Tap a page to see it. Rename, move or remove anything later — by clicking or by asking the assistant."}
            </p>
          </div>
          {blank ? <AssistantBuildPreview about={about} /> : preview && (
            <BuildPreview
              built={preview}
              plan={plan}
              shaping={shaping && !shapedNow}
              hidden={hidePages}
              onHiddenChange={setHidePages}
              switches={switches.map((sq) => ({
                question: sq,
                label: resolve(sq.label, effective),
                value: Array.isArray(effective[sq.id]) ? (effective[sq.id] as string[]) : sq.default,
                onChange: (v: string[]) => setAnswers((a) => ({ ...a, [sq.id]: v })),
                other: typeof effective[`${sq.id}:other`] === "string" ? (effective[`${sq.id}:other`] as string) : null,
                onOther: (v: string | null) =>
                  setAnswers((a) => {
                    const rest = { ...a };
                    delete rest[`${sq.id}:other`];
                    return v === null ? rest : { ...rest, [`${sq.id}:other`]: v };
                  }),
              }))}
            />
          )}
        </div>
      )}

      {error && <p className="mt-5 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-line-soft px-5 py-3.5 sm:px-7">
        <p className="min-w-0 text-xs text-faint">{step === 0 ? "About two minutes. Nothing is built until you say so." : step === lastStep ? "Change anything later, by clicking or by asking." : ""}</p>
        {step < lastStep ? (
          <button type="button" className="btn-primary shrink-0" onClick={() => void next()} disabled={reading || (step === 0 && siteReading)}>{reading ? "Reading what you wrote…" : step === 0 && siteReading ? "Reading your website…" : "Continue"}</button>
        ) : build ? (
          <button type="button" className="btn-primary shrink-0" onClick={submit} disabled={pending}>
            <Sparkles className="h-4 w-4" /> {pending ? "Building…" : "Build it"}
          </button>
        ) : (
          <SignUpToBuild
            withClerk={signUp}
            beforeOpen={() => template && saveDraft({ templateId: template.id, name: name.trim(), answers: effective, known, about, hidePages, tailoring: shapedNow?.tailoring, ...(imported ? { imported } : {}) })}
          />
        )}
      </div>
    </div>
  );
}

/** The ready-made app the owner's words point to, with a way to pick another. */
function TemplateRow({ id, label, description, onChange }: { id: string; label: string; description: string; onChange: () => void }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-accent/30 bg-accent-tint px-3.5 py-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent text-on-accent">
        <TemplateIcon id={id} className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1 text-sm">
        <span className="block text-xs text-accent/80">I’ll start from</span>
        <span className="block font-semibold text-accent">{label}</span>
        <span className="mt-0.5 block text-xs text-muted">{description}</span>
      </span>
      <button type="button" className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-accent hover:bg-card" onClick={onChange} data-no-feedback>Change</button>
    </div>
  );
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "your website";
  }
};

function QuestionStep({ question: q, answers, value, onChange, fromSite }: { question: Question; answers: Answers; value: string | string[]; onChange: (v: string | string[]) => void; fromSite?: string }) {
  const [entry, setEntry] = useState("");
  const add = () => {
    const v = entry.trim();
    if (q.kind === "list" && Array.isArray(value) && v && !value.includes(v) && value.length < q.max) onChange([...value, v]);
    setEntry("");
  };
  return (
    <fieldset className="space-y-4">
      <legend className="font-display text-[22px] leading-tight tracking-[-0.02em] sm:text-[24px]">{resolve(q.label, answers)}</legend>
      {fromSite && (
        <p className="inline-flex items-center gap-1.5 rounded-md bg-accent-tint px-2.5 py-1 text-xs font-medium text-accent">
          <Check className="h-3.5 w-3.5" /> From your website ({fromSite}). Check it and change anything that’s off.
        </p>
      )}
      {(q.kind === "list" || q.kind === "hours") && q.hint && <p className="text-sm text-muted">{q.hint}</p>}
      {q.kind === "hours" && typeof value === "string" && <HoursEditor value={value} onChange={onChange} />}
      {q.kind === "choice" && (
        <div className="space-y-2">
          {q.options.map((o) => (
            <label key={o.id} className={`flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2.5 ${value === o.id ? "border-accent bg-accent-tint" : "border-line hover:bg-ground"}`}>
              <input type="radio" name={q.id} className="sr-only" checked={value === o.id} onChange={() => onChange(o.id)} />
              <span className="flex-1 text-sm font-medium">{o.label}</span>
              {value === o.id && <Check className="h-4 w-4 text-accent" />}
            </label>
          ))}
        </div>
      )}
      {q.kind === "multi" && (
        <div className="space-y-2">
          {q.options.map((o) => {
            const on = Array.isArray(value) && value.includes(o.id);
            return (
              <label key={o.id} className={`flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2.5 ${on ? "border-accent bg-accent-tint" : "border-line hover:bg-ground"}`}>
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--accent)]"
                  checked={on}
                  onChange={() => onChange(on ? (value as string[]).filter((x) => x !== o.id) : [...(Array.isArray(value) ? value : []), o.id])}
                />
                <span className="flex-1">
                  <span className="block text-sm font-medium">{o.label}</span>
                  {o.hint && <span className="block text-xs text-muted">{o.hint}</span>}
                </span>
              </label>
            );
          })}
        </div>
      )}
      {q.kind === "list" && Array.isArray(value) && (
        <div className="space-y-3">
          <ul className="flex flex-wrap gap-2">
            {value.map((v) => (
              <li key={v} className="flex items-center gap-1 rounded-md bg-accent-tint py-0.5 pl-2.5 pr-1 text-sm text-accent">
                {v}
                <button type="button" className="rounded-md p-0.5 hover:bg-card" onClick={() => onChange(value.filter((x) => x !== v))} aria-label={`Remove ${v}`}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            {/* Leaving the field also adds what was typed, so Continue never drops it. */}
            <input className="input" value={entry} onChange={(e) => setEntry(e.target.value)} onBlur={add} placeholder={resolve(q.placeholder, answers)} maxLength={60} aria-label={resolve(q.label, answers)} />
            <button className="btn-ghost shrink-0 px-3" aria-label="Add"><Plus className="h-4 w-4" /></button>
          </form>
        </div>
      )}
    </fieldset>
  );
}
