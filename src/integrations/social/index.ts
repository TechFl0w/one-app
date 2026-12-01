import { google } from "./google";
import { facebook, instagram } from "./meta";
import { tiktok } from "./tiktok";
import { linkedin } from "./linkedin";
import { SOCIAL_PROVIDERS, type SocialProvider, type SocialProviderDef } from "./types";

export * from "./types";

export const PROVIDERS: Record<SocialProvider, SocialProviderDef> = { google, facebook, instagram, tiktok, linkedin };
export const provider = (id: string): SocialProviderDef | undefined => (SOCIAL_PROVIDERS as string[]).includes(id) ? PROVIDERS[id as SocialProvider] : undefined;
export const socialConfigured = () => SOCIAL_PROVIDERS.some((p) => PROVIDERS[p].configured());

export { postProblems, type DraftMedia } from "./limits";
