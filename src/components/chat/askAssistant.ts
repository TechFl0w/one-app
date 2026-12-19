/**
 * Lets a screen hand the assistant a message (e.g. the website editor's comments). The chat panel
 * listens, opens and sends it — or, while it's busy, puts it in the message box to send next.
 * Returns false when no assistant is listening on this page.
 */
export const ASK_ASSISTANT = "one:ask-assistant";

export interface AskAssistant {
  /** What the assistant gets. Empty only opens the assistant. */
  message: string;
  /** What the owner sees in the chat (defaults to the message). */
  shown?: string;
  /** Put the message in the box for the owner to finish (and attach a picture) instead of sending it. */
  draft?: boolean;
}

export function askAssistant(ask: AskAssistant): boolean {
  if (typeof window === "undefined") return false;
  // The panel calls preventDefault() when it takes the message.
  return !window.dispatchEvent(new CustomEvent<AskAssistant>(ASK_ASSISTANT, { detail: ask, cancelable: true }));
}

/**
 * Lets a screen give the assistant a column of its own (the website review): the chat is drawn in
 * `el` instead of floating over the screen, with the screen's own title, first message and
 * suggestions. `null` puts it back. Returns false when no assistant is listening yet.
 */
export const DOCK_ASSISTANT = "one:dock-assistant";

export interface AssistantDock {
  el: HTMLElement;
  title: string;
  subtitle?: string;
  /** The assistant's first message, before anything is asked. */
  intro?: string;
  suggestions?: string[];
}

export function dockAssistant(dock: AssistantDock | null): boolean {
  if (typeof window === "undefined") return false;
  return !window.dispatchEvent(new CustomEvent<AssistantDock | null>(DOCK_ASSISTANT, { detail: dock, cancelable: true }));
}

/** The assistant's task for what the owner asked for at sign-up beyond the template ("Other"). */
export function askedMessage(asked: string): string {
  return `When I signed up I also asked for this, which the setup didn't cover:\n\n"${asked.slice(0, 300)}"\n\nAdd it to my app with the standard building blocks (tables, fields, pages, views, automations) — no custom components unless something can't be done with blocks — fitting it into what's already there. Then clear it from my setup with updateBusiness clear ["asked"], and tell me briefly what you added.`;
}
