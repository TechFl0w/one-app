"use client";

import type { RecordQuery } from "@/schema/records";
import type { SandboxBridge, SandboxRecord } from "@/sandbox/protocol";
import type { BridgeResult } from "@/sandbox/result";

/**
 * The browser sends server actions one at a time, so a screen that reads ten tables and shows a few
 * photos used to wait for each trip in turn. This wraps a bridge so reads asked for together (within
 * a few milliseconds, as a screen does when it opens) go to the server in one trip, and file links
 * are kept for most of their hour. Bridges without the batch calls (the demo) work as before.
 */
const WINDOW_MS = 8;
const MAX_BATCH = 50;
const LINK_MS = 50 * 60_000;

type ListResult = BridgeResult<{ records: SandboxRecord[]; total: number }>;

/** Collects calls for a moment, then sends them as one batch; each caller gets its own result. */
function batcher<A, R>(send: (args: A[]) => Promise<R[]>, max: number) {
  let queue: { arg: A; resolve: (r: R) => void; reject: (e: unknown) => void }[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    timer = null;
    const items = queue;
    queue = [];
    for (let i = 0; i < items.length; i += max) {
      const chunk = items.slice(i, i + max);
      send(chunk.map((c) => c.arg)).then(
        (results) => chunk.forEach((c, n) => c.resolve(results[n])),
        (e) => chunk.forEach((c) => c.reject(e)),
      );
    }
  };
  return (arg: A) =>
    new Promise<R>((resolve, reject) => {
      queue.push({ arg, resolve, reject });
      if (!timer) timer = setTimeout(flush, WINDOW_MS);
    });
}

const wrapped = new WeakMap<SandboxBridge, SandboxBridge>();
const isWrapped = new WeakSet<SandboxBridge>();

export function batched(bridge: SandboxBridge): SandboxBridge {
  if (isWrapped.has(bridge)) return bridge;
  const known = wrapped.get(bridge);
  if (known) return known;
  const { listMany, fileUrls, fileUrl } = bridge;
  const out: SandboxBridge = { ...bridge };
  if (listMany) {
    out.list = batcher<RecordQuery, ListResult>(async (qs) => {
      if (qs.length === 1) return [await bridge.list(qs[0])];
      // If the batch itself fails (an older server, a hiccup), each list is asked for on its own.
      const r = await listMany(qs).catch(() => null);
      return r?.ok ? r.value : Promise.all(qs.map((q) => bridge.list(q)));
    }, MAX_BATCH);
  }
  if (fileUrl) {
    const one = fileUrls
      ? batcher<string, BridgeResult<string>>(async (paths) => {
          if (paths.length === 1) return [await fileUrl(paths[0])];
          const r = await fileUrls(paths).catch(() => null);
          if (!r?.ok) return Promise.all(paths.map((p) => fileUrl(p)));
          return r.value.map((u) => (u ? { ok: true as const, value: u } : { ok: false as const, code: "not_found", error: "Couldn’t open the file" }));
        }, MAX_BATCH * 2)
      : fileUrl;
    const links = new Map<string, { at: number; link: Promise<BridgeResult<string>> }>();
    out.fileUrl = (path: string) => {
      const hit = links.get(path);
      if (hit && Date.now() - hit.at < LINK_MS) return hit.link;
      const link = one(path);
      links.set(path, { at: Date.now(), link });
      link.then((r) => { if (!r.ok) links.delete(path); }, () => links.delete(path));
      return link;
    };
  }
  isWrapped.add(out);
  wrapped.set(bridge, out);
  return out;
}
