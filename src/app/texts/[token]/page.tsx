import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { staffSignupShop } from "@/server/staffSignup";
import { StaffSignupForm } from "@/components/texts/StaffSignupForm";
import { confirmText, SAMPLE_SHOP, signupConsentText, STAFF_TEXT_TOPICS } from "@/engine/staffTexts";
import { signUpAction } from "./actions";

/** /texts/demo is the sample page: the same form as every business's page, for a made-up business. Nothing is saved. */
async function shopFor(token: string) {
  if (token === "demo") return { name: SAMPLE_SHOP, logo: null, demo: true };
  const s = await staffSignupShop(token);
  return s ? { name: s.name, logo: s.logo, demo: false } : null;
}

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const shop = await shopFor(token);
  return { title: shop ? `Work texts from ${shop.name}` : "Work texts", robots: { index: false } };
}

/**
 * A business's staff sign-up page (public, no account): the person types their own name and mobile
 * number and ticks the consent box themselves. This is the opt-in Twilio's toll-free verification
 * checks: business name, what the texts are, frequency, rates, HELP, STOP, and the Terms and Privacy
 * links right next to the box.
 */
export default async function StaffSignupPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const shop = await shopFor(token);
  if (!shop) notFound();
  return (
    <main className="flex flex-1 justify-center bg-ground px-4 py-10">
      <div className="w-full max-w-md">
        {shop.demo && (
          <p className="mb-4 rounded-lg border border-line bg-card px-3 py-2 text-[13px] text-muted">
            Example page. Every business that uses Tailor Waves gets its own page like this, with its own name. This one is for a made-up business, so nothing you type is saved and no text is sent.
          </p>
        )}
        <div className="card px-5 py-6">
          <div className="mb-4 flex items-center gap-3">
            {shop.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={shop.logo} alt="" className="h-12 w-12 rounded-lg object-cover" />
            ) : (
              <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-accent-tint text-lg font-semibold text-accent" aria-hidden>
                {shop.name.slice(0, 1).toUpperCase()}
              </span>
            )}
            <p className="text-lg font-semibold">{shop.name}</p>
          </div>
          <h1 className="text-xl font-semibold">Get work texts from {shop.name}</h1>
          <p className="mt-2 text-sm text-muted">
            Sign up to get text messages from {shop.name} about {STAFF_TEXT_TOPICS}. The texts are sent through Tailor Waves, the app {shop.name} uses to run the business. Signing up is up to you.
          </p>
          <StaffSignupForm shop={shop.name} consent={signupConsentText(shop.name)} confirmation={confirmText(shop.name)} submit={signUpAction.bind(null, token)} />
        </div>
        <p className="mt-4 text-center text-[12px] text-muted">
          Questions about these texts? Reply HELP to any text, or read <a href="/legal/staff-texts" className="underline">how these texts work</a>.
        </p>
      </div>
    </main>
  );
}
