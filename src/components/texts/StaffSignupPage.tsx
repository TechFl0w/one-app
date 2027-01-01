import { StaffSignupForm } from "@/components/texts/StaffSignupForm";
import { confirmText, signupConsentText, STAFF_TEXT_TOPICS } from "@/engine/staffTexts";

type Submit = (input: { name: string; phone: string; agreed: boolean; human?: string }) => Promise<{ ok: true; already: boolean; demo?: boolean } | { ok: false; error: string }>;

/**
 * A business's staff sign-up page (public, no account): the person types their own name and mobile
 * number and ticks the consent box themselves. Used by /texts/<token> (a real business) and
 * /texts/demo (the made-up example). This is the opt-in Twilio's toll-free verification checks:
 * business name, what the texts are, frequency, rates, HELP, STOP, and Terms and Privacy by the box.
 */
export function StaffSignupPage({ shop, logo, demo, submit }: { shop: string; logo: string | null; demo?: boolean; submit: Submit }) {
  return (
    <main className="flex flex-1 justify-center bg-ground px-4 py-10">
      <div className="w-full max-w-md">
        {demo && (
          <p className="mb-4 rounded-lg border border-line bg-card px-3 py-2 text-[13px] text-muted">
            Example page. Every business that uses Tailor Waves gets its own page like this, with its own name. This one is for a made-up business, so nothing you type is saved and no text is sent.
          </p>
        )}
        <div className="card px-5 py-6">
          <div className="mb-4 flex items-center gap-3">
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logo} alt="" className="h-12 w-12 rounded-lg object-cover" />
            ) : (
              <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-accent-tint text-lg font-semibold text-accent" aria-hidden>
                {shop.slice(0, 1).toUpperCase()}
              </span>
            )}
            <p className="text-lg font-semibold">{shop}</p>
          </div>
          <h1 className="text-xl font-semibold">Get work texts from {shop}</h1>
          <p className="mt-2 text-sm text-muted">
            Sign up to get text messages from {shop} about {STAFF_TEXT_TOPICS}. The texts are sent through Tailor Waves, the app {shop} uses to run the business. Signing up is up to you.
          </p>
          <StaffSignupForm shop={shop} consent={signupConsentText(shop)} confirmation={confirmText(shop)} submit={submit} />
        </div>
        <p className="mt-4 text-center text-[12px] text-muted">
          Questions about these texts? Reply HELP to any text, or read <a href="/legal/staff-texts" className="underline">how these texts work</a>.
        </p>
      </div>
    </main>
  );
}
