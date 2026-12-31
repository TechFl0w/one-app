import type { Metadata } from "next";
import { StaffSignupPage } from "@/components/texts/StaffSignupPage";
import { SAMPLE_SHOP } from "@/engine/staffTexts";
import { demoSignUpAction } from "./actions";

export const metadata: Metadata = { title: `Work texts from ${SAMPLE_SHOP} (example)` };

/** The example staff sign-up page (/texts/demo): the same form every business gets, for a made-up business. Nothing is saved. */
export default function DemoStaffSignupPage() {
  return <StaffSignupPage shop={SAMPLE_SHOP} logo={null} demo submit={demoSignUpAction} />;
}
