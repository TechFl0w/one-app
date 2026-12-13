"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { ArrowLeft, Check, Plus, Sparkles, X } from "lucide-react";
import { StitchLoader } from "@/components/brand/Brand";
import { TEMPLATES, templateById, type Answers, type Question } from "@/templates";
import { initialValue, resolve } from "@/templates/types";
import { HoursEditor } from "./HoursEditor";
import { guessName, guessTemplate } from "@/templates/guess";

const EXAMPLES = [
  "I run a hair salon and want online booking",
  "I'm a landscaper and need quotes and invoices",
  "We repair cars and need a workshop board",
  "I make candles and sell online",
];
import { AssistantBuildPreview, BuildPreview } from "./BuildPreview";
import { pickTemplateFromWords } from "@/app/onboarding-actions";
import { SignUpToBuild } from "@/components/auth/SignUpToBuild";

/** The interview's answers, kept in this browser while the owner signs up (so nothing is asked twice). */
const DRAFT_KEY = "one-onboarding-draft";
type Draft = { templateId: string; name: string; answers: Answers; known: string[]; about?: string; hidePages?: string[]; at: number };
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
const clearDraft = () => {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {}
};

type BuildAction = (input: { templateId: string; name: string; timezone: string; answers: Answers; about?: string; hidePages?: string[] }) => Promise<{ error?: string }>;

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
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const resumed = useRef(false);
  // While coming back from sign-up there's nothing to ask: show the build happening instead.
  const [resuming, setResuming] = useState(resume && !!build);

  const template = templateId ? templateById(templateId) : undefined;
  // At most three follow-up questions; anything after that starts from its default (changeable later).
  // Tick-boxes (extras like reminders) aren't a step of their own: they're switches on the preview,
  // next to what they change.
  const questions = (template?.questions ?? []).filter((q) => !known.includes(q.id) && q.kind !== "multi").slice(0, 3);
  const switches = (template?.questions ?? []).filter((q): q is Question & { kind: "multi" } => q.kind === "multi");
  const lastStep = questions.length + 1; // 0 = type+name, 1..n = questions, n+1 = preview
  // "Something else": the assistant builds it from the owner's description after sign-up.
  const blank = template?.id === "blank";
  const preview = template && !blank && step === lastStep ? template.build({ name: name.trim() || "Your business", timezone: "UTC" }, answers) : null;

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
  const next = async () => {
    setError(null);
    if (step === 0) {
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
          const merged = { ...(kw?.templateId === pick.templateId ? kw.answers : {}), ...pick.answers };
          setTemplateId(pick.templateId);
          setAnswers(merged);
          setKnown(Object.keys(merged));
          if (pick.name && !nm.trim()) setName((nm = pick.name));
        }
      }
      if (!tid) {
        setPicking(true);
        return setError("Tell me a bit more, or pick the closest below.");
      }
      if (!nm.trim()) return setError("Give your business a name.");
      if (tid === "blank" && words.length < 15) return setError("Tell me in a sentence or two what you need — the assistant builds it from that.");
      return setStep(1);
    }
    setStep((s) => Math.min(s + 1, lastStep));
  };

  const buildFrom = (d: { templateId: string; name: string; answers: Answers; about?: string; hidePages?: string[] }) =>
    startTransition(async () => {
      if (!build) return;
      // The answers are in memory now; a successful build navigates away before anything after it runs.
      clearDraft();
      const r = await build({ templateId: d.templateId, name: d.name, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", answers: d.answers, about: d.about, hidePages: d.hidePages });
      // On success build() redirects to the new app; only errors come back.
      if (r?.error) setError(r.error);
    });
  const submit = () => template && buildFrom({ templateId: template.id, name, answers, about, hidePages });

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
    buildFrom(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, [resume, build]);

  const q = step >= 1 && step <= questions.length ? questions[step - 1] : null;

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
    <div className="card w-full max-w-xl p-5 sm:p-6">
      <div className="mb-5 flex items-center gap-3">
        {step > 0 && (
          <button type="button" className="rounded-md p-1.5 hover:bg-ground" onClick={() => setStep((s) => s - 1)} aria-label="Back">
            <ArrowLeft className="h-4 w-4" />
          </button>
        )}
        {/* How many steps depends on the app picked, so the count shows once that's settled. */}
        <div className="flex flex-1 gap-1.5" aria-hidden>
          {Array.from({ length: step === 0 ? 1 : lastStep + 1 }, (_, i) => (
            <span key={i} className={`h-1 flex-1 rounded-full ${i <= step ? "bg-accent" : "bg-line"}`} />
          ))}
        </div>
        {step > 0 && (
          <span className="num text-xs text-muted">
            {step + 1} / {lastStep + 1}
          </span>
        )}
      </div>

      {step === 0 && (
        <div className="space-y-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-[-0.02em]">What business do you run, and what do you need help with?</h1>
            <p className="mt-1 text-sm text-muted">In your own words. I’ll ask two or three things, show you the plan, then build it.</p>
          </div>
          <textarea
            className="input min-h-28"
            value={about}
            onChange={(e) => describe(e.target.value)}
            placeholder="I run a hair salon with 3 stylists and want online booking and fewer no-shows"
            maxLength={600}
            autoFocus
            aria-label="Your business, in your own words"
          />
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((ex) => (
              <button key={ex} type="button" className="rounded-md border border-line bg-ground px-2.5 py-1 text-left text-xs text-muted hover:border-transparent hover:bg-accent-tint hover:text-accent" onClick={() => describe(ex)}>
                {ex}
              </button>
            ))}
          </div>
          <div>
            <label className="label" htmlFor="biz-name">Business name</label>
            <input id="biz-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Studio Mila" maxLength={80} />
          </div>
          {template && !picking ? (
            <p className="rounded-md bg-accent-tint px-3 py-2.5 text-sm text-accent">
              I’ll start from <b className="font-semibold">{template.label.toLowerCase()}</b> — {template.description.charAt(0).toLowerCase() + template.description.slice(1)}{" "}
              <button type="button" className="font-medium underline" onClick={() => setPicking(true)}>Not quite?</button>
            </p>
          ) : (
            <fieldset>
              <legend className="label">Pick the closest</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {TEMPLATES.map((t) => (
                  <label key={t.id} className={`cursor-pointer rounded-lg border p-3 ${templateId === t.id ? "border-accent bg-accent-tint" : "border-line hover:bg-ground"}`}>
                    <input type="radio" name="template" className="sr-only" checked={templateId === t.id} onChange={() => { setTemplateId(t.id); setAnswers({}); setKnown([]); setHidePages([]); setPicking(true); }} />
                    <span className={`block text-sm font-semibold ${templateId === t.id ? "text-accent" : ""}`}>{t.label}</span>
                    <span className="mt-1 block text-xs text-muted">{t.description}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      )}

      {q && <QuestionStep key={q.id} question={q} answers={answers} value={answers[q.id] ?? initialValue(q, answers)} onChange={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))} />}

      {step === lastStep && template && (
        <div className="space-y-5">
          <div>
            <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Here’s what I’ll build</h1>
            <p className="mt-1 text-sm text-muted">
              For {name.trim()}.{" "}
              {blank ? "Nothing prebuilt — your assistant makes it from what you wrote." : "Tap a page to see it. Rename, move or remove anything later — by clicking or by asking the assistant."}
            </p>
          </div>
          {blank ? <AssistantBuildPreview about={about} /> : preview && (
            <BuildPreview
              built={preview}
              hidden={hidePages}
              onHiddenChange={setHidePages}
              switches={switches.map((sq) => ({
                question: sq,
                label: resolve(sq.label, answers),
                value: Array.isArray(answers[sq.id]) ? (answers[sq.id] as string[]) : sq.default,
                onChange: (v: string[]) => setAnswers((a) => ({ ...a, [sq.id]: v })),
              }))}
            />
          )}
        </div>
      )}

      {error && <p className="mt-4 text-sm text-red-700" role="alert">{error}</p>}

      <div className="mt-6 flex justify-end">
        {step < lastStep ? (
          <button type="button" className="btn-primary" onClick={() => void next()} disabled={reading}>{reading ? "Reading what you wrote…" : "Continue"}</button>
        ) : build ? (
          <button type="button" className="btn-primary" onClick={submit} disabled={pending}>
            <Sparkles className="h-4 w-4" /> {pending ? "Building…" : "Build it"}
          </button>
        ) : (
          <SignUpToBuild
            withClerk={signUp}
            beforeOpen={() => template && saveDraft({ templateId: template.id, name: name.trim(), answers, known, about, hidePages })}
          />
        )}
      </div>
    </div>
  );
}

function QuestionStep({ question: q, answers, value, onChange }: { question: Question; answers: Answers; value: string | string[]; onChange: (v: string | string[]) => void }) {
  const [entry, setEntry] = useState("");
  const add = () => {
    const v = entry.trim();
    if (q.kind === "list" && Array.isArray(value) && v && !value.includes(v) && value.length < q.max) onChange([...value, v]);
    setEntry("");
  };
  return (
    <fieldset className="space-y-4">
      <legend className="text-lg font-semibold tracking-[-0.015em]">{resolve(q.label, answers)}</legend>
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
