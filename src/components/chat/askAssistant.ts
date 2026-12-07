/**
 * Lets a screen hand the assistant a message (e.g. the website editor's comments). The chat panel
 * listens, opens and sends it — or, while it's busy, puts it in the message box to send next.
 * Returns false when no assistant is listening on this page.
 */
export const ASK_ASSISTANT = "one:ask-assistant";

export interface AskAssistant {
  /** What the assistant gets. */
  message: string;
  /** What the owner sees in the chat (defaults to the message). */
  shown?: string;
}

export function askAssistant(ask: AskAssistant): boolean {
  if (typeof window === "undefined") return false;
  // The panel calls preventDefault() when it takes the message.
  return !window.dispatchEvent(new CustomEvent<AskAssistant>(ASK_ASSISTANT, { detail: ask, cancelable: true }));
}
