"use client";

import type { ComponentProps } from "react";
import { SignIn, SignUp } from "@clerk/nextjs";
import { useDarkMode } from "@/theme/useMode";
import { clerkAppearance } from "./clerkAppearance";

/** Clerk's sign-in and sign-up, in the light or dark Ledger palette to match the app. */
export function ThemedSignIn(props: ComponentProps<typeof SignIn>) {
  return <SignIn {...props} appearance={clerkAppearance(useDarkMode())} />;
}
export function ThemedSignUp(props: ComponentProps<typeof SignUp>) {
  return <SignUp {...props} appearance={clerkAppearance(useDarkMode())} />;
}
