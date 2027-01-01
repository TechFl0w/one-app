import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { staffSignupShop } from "@/server/staffSignup";
import { StaffSignupPage } from "@/components/texts/StaffSignupPage";
import { signUpAction } from "./actions";
import { HumanCheckProvider } from "@/components/site/useHumanCheck";
import { humanCheckSiteKey } from "@/server/humanCheck";

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const shop = await staffSignupShop(token);
  return { title: shop ? `Work texts from ${shop.name}` : "Work texts", robots: { index: false } };
}

/** A business's staff sign-up page, found by its sign-up token (/texts/demo is the example, its own route). */
export default async function StaffSignupTokenPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const shop = await staffSignupShop(token);
  if (!shop) notFound();
  return (
    <HumanCheckProvider siteKey={await humanCheckSiteKey()}>
      <StaffSignupPage shop={shop.name} logo={shop.logo} submit={signUpAction.bind(null, token)} />
    </HumanCheckProvider>
  );
}
