/** Whether the live build differs from the one this tab loaded (both known). */
export function isNewerBuild(loaded: string | undefined, live: unknown): boolean {
  return !!loaded && typeof live === "string" && !!live && live !== loaded;
}
