"use client";

import { useActionState, useCallback, useEffect, useState, useTransition } from "react";
import { useParams } from "next/navigation";
import type { SiteTracking } from "@/schema/blueprint";
import type { AdPlatform } from "@/engine/adEvents";
import { removeServerToken, saveServerToken, serverTokenStatus } from "@/app/b/[businessId]/website/tracking-actions";

const PLATFORMS: { id: AdPlatform; pixel: keyof SiteTracking; label: string; where: string }[] = [
  { id: "meta", pixel: "metaPixel", label: "Meta Conversions API token", where: "Meta Events Manager › your pixel › Settings › Conversions API › Generate access token." },
  { id: "tiktok", pixel: "tiktokPixel", label: "TikTok Events API token", where: "TikTok Events Manager › your pixel › Settings › Events API › Generate access token." },
];

function TokenRow({ businessId, platform, saved, onChange }: { businessId: string; platform: (typeof PLATFORMS)[number]; saved: boolean; onChange: () => void }) {
  const [state, submit, pending] = useActionState(saveServerToken.bind(null, businessId, platform.id), {});
  const [removing, startRemove] = useTransition();
  useEffect(() => {
    if (state.ok) onChange();
  }, [state, onChange]);
  return (
    <form action={submit} className="grid gap-1">
      <label className="label" htmlFor={`tok-${platform.id}`}>
        {platform.label} {saved && <span className="ml-1 text-[12px] font-normal text-accent">saved</span>}
      </label>
      <div className="flex gap-2">
        <input id={`tok-${platform.id}`} name="token" type="password" className="input num flex-1" placeholder={saved ? "Paste a new token to replace it" : "Paste the access token"} autoComplete="off" spellCheck={false} />
        <button className="btn-ghost shrink-0" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        {saved && (
          <button type="button" className="btn-ghost shrink-0" disabled={removing} onClick={() => startRemove(async () => { await removeServerToken(businessId, platform.id); onChange(); })}>
            Remove
          </button>
        )}
      </div>
      <p className="text-[12px] text-faint">{platform.where}</p>
      {state.message && <p role={state.ok ? "status" : "alert"} className={`text-[12px] ${state.ok ? "text-accent" : "text-bad"}`}>{state.message}</p>}
    </form>
  );
}

/**
 * Settings › Website › Ads & tracking › Server events: Meta and TikTok tokens, so leads and bookings
 * also reach them from the server (counted once with the browser pixel's event). Shown for the
 * pixels that are set.
 */
export function ServerEventsSettings({ tracking }: { tracking?: SiteTracking }) {
  const { businessId } = useParams<{ businessId: string }>();
  const [saved, setSaved] = useState<Record<AdPlatform, boolean> | null>(null);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    if (!businessId) return;
    let live = true;
    serverTokenStatus(businessId).then((s) => live && setSaved(s), () => live && setSaved({ meta: false, tiktok: false }));
    return () => {
      live = false;
    };
  }, [businessId, version]);
  const shown = PLATFORMS.filter((p) => tracking?.[p.pixel]);
  if (!businessId || !shown.length) return null;
  return (
    <section className="card">
      <div className="border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold">Server events (optional)</h2>
        <p className="mt-0.5 text-[13px] text-muted">
          Ad blockers and private browsing stop many pixel events. With a token, each lead and booking is also sent from our server, and the ad platform counts it once. It goes only for visitors who accepted cookies (or when you turned the question off), with the ad’s click id, the browser and the page — never names, emails or phone numbers.
        </p>
      </div>
      <div className="grid gap-4 p-5">
        {shown.map((p) => (
          <TokenRow key={p.id} businessId={businessId} platform={p} saved={!!saved?.[p.id]} onChange={refresh} />
        ))}
      </div>
    </section>
  );
}
