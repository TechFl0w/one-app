import Link from "next/link";
import { SewingButton } from "@/components/brand/SewingIcons";
import type { Block, Blueprint, Field } from "@/schema/blueprint";
import { singular } from "@/lib/words";
import { AddRecordButton } from "./RecordOpener";
import { formatMoney, valueText, type FormatCtx } from "./format";
import { TONE, toneOf } from "./tone";
import { FabricBanner } from "@/components/brand/Brand";

type Stat = { label: string; value: number | null; field?: Field; tone?: string };

/** "drop-off today|drop-offs today" picks by the number; a plain label is used as is. */
const plural = (label: string, n: number | null) => (label.includes("|") ? label.split("|")[n === 1 ? 0 : 1] : label);

function greeting(now: Date, timezone: string) {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: timezone }).format(now));
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

/**
 * The top of a page: who and when ("Good morning · Wednesday, 25 November"), a line of live
 * counts ("4 cars in the shop · 1 job late"), and New buttons. Options: title, text, stats, add.
 * With Tailor Waves' own look (no accent of the business's) it sits on the teal and sand fabric.
 */
/** bookingHref: where the owner finds their public booking link (shown when online booking is set up). */
export function HeaderBlock({ block, blueprint, stats, ctx, now = new Date(), bookingHref }: { block: Block; blueprint: Blueprint; stats: Stat[]; ctx: FormatCtx; now?: Date; bookingHref?: string }) {
  const o = block.options ?? {};
  const name = blueprint.business.name;
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  const date = new Intl.DateTimeFormat(ctx.locale ?? "en-CA", { weekday: "long", day: "numeric", month: "long", timeZone: ctx.timezone }).format(now);
  const add = (Array.isArray(o.add) ? o.add : []).map((id) => blueprint.tables.find((t) => t.id === id)).filter((t) => !!t).slice(0, 3);
  const num = (s: Stat) => (s.value === null ? "—" : s.field?.type === "money" ? formatMoney(s.value, s.field.currency ?? ctx.currency, ctx.locale) : s.field ? valueText(s.field, s.value, {}, ctx) : String(s.value));
  const fabric = !blueprint.theme?.colors?.accent;
  const body = (
    <>
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-sm font-semibold tracking-tight sm:h-12 sm:w-12 sm:text-base ${fabric ? "bg-on-fabric/15 text-on-fabric" : "bg-ink text-ground"}`}>{initials || "•"}</div>
      <div className="min-w-0 flex-[1_1_10rem]">
        <p className={`text-xs sm:text-[13px] ${fabric ? "opacity-85" : "text-muted"}`}>{typeof o.title === "string" && o.title ? o.title : `${greeting(now, ctx.timezone)}, ${name}`}</p>
        <h1 className={`mt-0.5 text-[22px] font-semibold leading-tight tracking-[-0.02em] ${fabric ? "font-display" : ""}`}>{date}</h1>
        {(stats.length > 0 || typeof o.text === "string") && (
          <p className={`mt-1 text-[13px] ${fabric ? "opacity-85" : "text-muted"}`}>
            {typeof o.text === "string" && o.text}
            {stats.map((s, i) => {
              const hot = s.tone && s.value ? TONE[toneOf(s.tone)].color : undefined;
              return (
                <span key={i}>
                  {(i > 0 || typeof o.text === "string") && <span className={`mx-1.5 ${fabric ? "" : "text-faint"}`}>·</span>}
                  {fabric ? (
                    // On the fabric, text stays light: a hot figure gets weight and a dot in its tone.
                    <span className="whitespace-nowrap" style={hot ? { fontWeight: 600 } : undefined}>
                      {hot && <span className="mr-1 inline-block h-1.5 w-1.5 rounded-[1px] align-middle" style={{ background: hot }} aria-hidden />}
                      <span className="num">{num(s)}</span> {plural(s.label, s.value)}
                    </span>
                  ) : (
                    <span className="whitespace-nowrap" style={hot ? { color: hot, fontWeight: 500 } : undefined}>
                      <span className="num text-ink" style={hot ? { color: hot } : undefined}>{num(s)}</span> {plural(s.label, s.value)}
                    </span>
                  )}
                </span>
              );
            })}
          </p>
        )}
      </div>
      {(add.length > 0 || bookingHref) && (
        <div className="flex flex-wrap gap-2">
          {bookingHref && (
            <Link href={bookingHref} className="btn-ghost" title="Your public booking link — share it with clients">
              <SewingButton className="h-4 w-4" />
              Booking page
            </Link>
          )}
          {add.map((t) => (
            <AddRecordButton key={t.id} table={t.id} label={singular(t.label).toLowerCase()} big />
          ))}
        </div>
      )}
    </>
  );
  // Room at the bottom for the sand strip sewn along the fabric's edge.
  return fabric ? (
    <FabricBanner className="h-full">
      <div className="flex h-full flex-wrap items-center gap-4 px-5 pt-4 pb-9">{body}</div>
    </FabricBanner>
  ) : (
    <section className="card flex h-full flex-wrap items-center gap-4 px-5 py-4">{body}</section>
  );
}
