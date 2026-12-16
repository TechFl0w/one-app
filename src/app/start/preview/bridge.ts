import type { Device } from "@/engine/layout";
import { planCreate, planGet, planList, planRemove, planUpdate } from "./actions";

export const planBase = (plan: string) => `/start/preview/${plan}`;

export const planBridge = (plan: string) => ({
  list: planList.bind(null, plan),
  get: planGet.bind(null, plan),
  create: planCreate.bind(null, plan),
  update: planUpdate.bind(null, plan),
  remove: planRemove.bind(null, plan),
});

/** The wizard draws a phone-sized preview on small screens (?view=phone). */
export const planDevice = (view: unknown, fallback: Device): Device => (view === "phone" ? "phone" : view === "desktop" ? "desktop" : fallback);

export const notSaved = () => async () => ({ ok: false as const, error: "This is a preview — nothing is saved." });
