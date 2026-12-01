/** True when Clerk keys are set (sign-in works); without them only the demo runs. */
export const isClerkConfigured = () => /^pk_(test|live)_/.test(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "") && !!process.env.CLERK_SECRET_KEY;
