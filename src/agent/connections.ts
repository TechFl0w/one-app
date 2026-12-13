import type { Connections } from "./types";

/** Turns stored connection state into what the assistant's setup note says. */
export function connectionsFrom(
  available: { stripe: boolean; twilio: boolean },
  account: { chargesEnabled: boolean } | null,
  line: { phone: string | null; status: string } | null,
  aiAppsPage?: string,
): Connections {
  return {
    ...(aiAppsPage ? { aiAppsPage } : {}),
    stripe: !available.stripe ? "unavailable" : account?.chargesEnabled ? "connected" : account ? "unfinished" : "not_connected",
    messaging: !available.twilio ? "unavailable" : line?.status === "online" ? "whatsapp" : line?.phone ? "sms_only" : "not_connected",
  };
}
