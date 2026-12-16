import type { SiteSetupState } from "@/engine/siteSetupState";

/**
 * The website setup screen and the assistant panel share what's open: the setup registers how to
 * read its current state (sent with each chat message), and the panel hands back the setup as the
 * assistant changed it.
 */
type Read = () => SiteSetupState;
let read: Read | null = null;
const EDITED = "one:site-setup-edited";

/** Called by the setup screen while it's open; returns the clean-up for when it closes. */
export function registerSiteSetup(get: Read): () => void {
  read = get;
  return () => {
    if (read === get) read = null;
  };
}

/** The setup the owner has open, if any. */
export function openSiteSetup(): SiteSetupState | undefined {
  try {
    return read?.() ?? undefined;
  } catch {
    return undefined;
  }
}

/** The assistant changed the setup: the open setup screen takes it over. */
export function setupEditedByAssistant(state: SiteSetupState): void {
  window.dispatchEvent(new CustomEvent(EDITED, { detail: state }));
}

export function onSetupEditedByAssistant(apply: (state: SiteSetupState) => void): () => void {
  const listener = (e: Event) => apply((e as CustomEvent<SiteSetupState>).detail);
  window.addEventListener(EDITED, listener);
  return () => window.removeEventListener(EDITED, listener);
}
