"use client";

import { Sparkles } from "lucide-react";
import { askAssistant, askedMessage } from "@/components/chat/askAssistant";

/** What the owner asked for at sign-up beyond the template ("Other"), with a button that has the assistant build it. */
export function AskedCard({ asked }: { asked: string }) {
  return (
    <section className="card mb-4 flex flex-wrap items-center gap-3 p-4">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">You also asked for</p>
        <p className="mt-0.5 text-sm text-muted">“{asked}”</p>
      </div>
      <button type="button" className="btn-primary" onClick={() => askAssistant({ message: askedMessage(asked), shown: `Add what I asked for: ${asked}` })}>
        <Sparkles className="h-4 w-4" /> Add it with the assistant
      </button>
    </section>
  );
}
