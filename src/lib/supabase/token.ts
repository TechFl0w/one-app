/** Seconds until a JWT's `exp` (0 if it is unreadable or has none). Does not verify the token. */
export function tokenSecondsLeft(jwt: string, now = Date.now()): number {
  try {
    const payload = JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString("utf8"));
    return typeof payload.exp === "number" ? payload.exp - now / 1000 : 0;
  } catch {
    return 0;
  }
}
