"use server";

import { memoryBackend } from "@/agent/memoryBackend";
import { RecordQuery } from "@/schema/records";
import type { SandboxRecord } from "@/sandbox/protocol";
import { bridged } from "@/sandbox/result";
import { startPlan } from "@/server/startPlan";

/** Data for the onboarding preview: the plan's sample records; writes are checked but never saved. */
const view = (r: { id: string; data: Record<string, unknown>; createdAt: string; updatedAt: string }): SandboxRecord => ({ id: r.id, data: r.data, createdAt: r.createdAt, updatedAt: r.updatedAt });
const backend = (plan: string) => memoryBackend(startPlan(plan)).backend;

export async function planList(plan: string, q: unknown) {
  return bridged(async () => {
    const r = await backend(plan).query(RecordQuery.parse(q));
    return { records: r.records.map(view), total: r.total };
  });
}
export async function planGet(plan: string, table: string, id: string) {
  return bridged(async () => view(await backend(plan).getRecord(table, id)));
}
export async function planCreate(plan: string, table: string, data: Record<string, unknown>) {
  return bridged(async () => view(await backend(plan).createRecord(table, data)));
}
export async function planUpdate(plan: string, table: string, id: string, data: Record<string, unknown>) {
  return bridged(async () => view(await backend(plan).updateRecord(table, id, data, { confirmed: true })));
}
export async function planRemove(plan: string, table: string, id: string) {
  return bridged(async () => {
    await backend(plan).getRecord(table, id);
  });
}
