"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/** The browser's speech recognition (Chrome, Edge and Safari on computers and phones; not Firefox). */
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const noop = () => () => {};

const PROBLEMS: Record<string, string> = {
  "not-allowed": "Allow the microphone for this site to talk to the assistant.",
  "service-not-allowed": "Allow the microphone for this site to talk to the assistant.",
  "audio-capture": "No microphone was found.",
  network: "Talking needs an internet connection.",
  "no-speech": "I didn’t hear anything. Tap the microphone and try again.",
};

/** Joins what was typed before with what was said, with one space between. */
const join = (before: string, said: string) => [before.trimEnd(), said.trim()].filter(Boolean).join(" ");

/**
 * Talking instead of typing: the words appear in the message box as they're said, so the owner can
 * check them and send. `onText` gets the box's whole text each time it changes.
 */
export function useDictation(onText: (text: string) => void) {
  const supported = useSyncExternalStore(noop, () => !!recognitionCtor(), () => false);
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const write = useRef(onText);
  useEffect(() => {
    write.current = onText;
  });
  useEffect(() => () => rec.current?.abort(), []);

  /** Starts listening; what's already in the box stays in front of what's said. */
  const start = (current: string) => {
    const Ctor = recognitionCtor();
    if (!Ctor) {
      setProblem("Talking to the assistant works in Chrome, Edge and Safari. In this browser, your keyboard’s microphone can type for you.");
      return;
    }
    rec.current?.abort();
    const r = new Ctor();
    r.lang = navigator.language || "en-US";
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      let said = "";
      for (let i = 0; i < e.results.length; i++) said += e.results[i][0]?.transcript ?? "";
      write.current(join(current, said));
    };
    r.onerror = (e) => {
      if (e.error !== "aborted") setProblem(PROBLEMS[e.error] ?? "Listening stopped. Tap the microphone to try again.");
    };
    r.onend = () => {
      setListening(false);
      if (rec.current === r) rec.current = null;
    };
    rec.current = r;
    setProblem(null);
    try {
      r.start();
      setListening(true);
    } catch {
      setProblem("Listening stopped. Tap the microphone to try again.");
    }
  };
  /** Stops listening and keeps the words in the box. */
  const stop = () => {
    rec.current?.stop();
    setListening(false);
  };
  return { supported, listening, problem, start, stop, clearProblem: () => setProblem(null) };
}
