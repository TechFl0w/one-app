import type { SocialProvider } from "@/integrations/social/types";

/** Names, colours-free marks and one-line "what you get" for each network, shared by the UI. */
export const NETWORKS: Record<SocialProvider, { name: string; short: string; what: string; mark: string }> = {
  google: { name: "Google Business Profile", short: "Google", what: "Post updates to your profile on Search and Maps, see views, calls, direction requests and reviews, and add a Book button.", mark: "G" },
  instagram: { name: "Instagram", short: "Instagram", what: "Post photos, carousels and reels; see followers, reach and profile visits. Needs a business or creator account.", mark: "IG" },
  facebook: { name: "Facebook Page", short: "Facebook", what: "Post to your Page; see followers, reach and engagement.", mark: "f" },
  tiktok: { name: "TikTok", short: "TikTok", what: "Post videos and photo posts; see followers, likes and views.", mark: "TT" },
  linkedin: { name: "LinkedIn", short: "LinkedIn", what: "Post to your profile (and company page once approved); page followers and impressions.", mark: "in" },
};

export function NetworkMark({ provider, picture, size = 32 }: { provider: SocialProvider; picture?: string | null; size?: number }) {
  const n = NETWORKS[provider];
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {picture ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={picture} alt="" className="h-full w-full rounded-md border border-line object-cover" referrerPolicy="no-referrer" />
      ) : (
        <span className="flex h-full w-full items-center justify-center rounded-md border border-line bg-ground font-mono text-[11px] font-semibold text-muted">{n.mark}</span>
      )}
      {picture && <span className="absolute -bottom-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-[4px] border border-line bg-card px-0.5 font-mono text-[8px] font-semibold text-muted">{n.mark}</span>}
    </span>
  );
}

export const BADGE = "inline-flex items-center gap-1.5 rounded px-1.5 text-xs font-medium leading-[18px] whitespace-nowrap";
export const DOT = <span aria-hidden className="h-1.5 w-1.5 rounded-[2px] bg-current" />;
export const TONE = {
  ok: "bg-[color-mix(in_srgb,var(--ok)_11%,var(--card))] text-[color-mix(in_srgb,var(--ok)_85%,var(--ink))]",
  warn: "bg-[color-mix(in_srgb,var(--warn)_13%,var(--card))] text-[color-mix(in_srgb,var(--warn)_85%,var(--ink))]",
  bad: "bg-[color-mix(in_srgb,var(--bad)_11%,var(--card))] text-[color-mix(in_srgb,var(--bad)_85%,var(--ink))]",
  off: "bg-line-soft text-muted",
};
