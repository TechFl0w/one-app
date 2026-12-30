import { describe, expect, it, vi } from "vitest";
import { batched } from "./batching";
import type { SandboxBridge } from "@/sandbox/protocol";

const ok = <T,>(value: T) => ({ ok: true as const, value });

function fake() {
  const list = vi.fn(async (q: { table: string }) => ok({ records: [{ id: q.table, data: {}, createdAt: "", updatedAt: "" }], total: 1 }));
  const listMany = vi.fn(async (qs: { table: string }[]) => ok(qs.map((q) => ok({ records: [{ id: q.table, data: {}, createdAt: "", updatedAt: "" }], total: 1 }))));
  const fileUrl = vi.fn(async (p: string) => ok(`https://x/${p}`));
  const fileUrls = vi.fn(async (ps: string[]) => ok(ps.map((p) => (p === "gone" ? null : `https://x/${p}`))));
  const bridge = { list, listMany, fileUrl, fileUrls, get: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() } as unknown as SandboxBridge;
  return { bridge, list, listMany, fileUrl, fileUrls };
}

describe("batched bridge", () => {
  it("sends lists asked for together in one trip, each with its own result", async () => {
    const f = fake();
    const b = batched(f.bridge);
    const [a, c] = await Promise.all([b.list({ table: "tbl_a" } as never), b.list({ table: "tbl_c" } as never)]);
    expect(f.listMany).toHaveBeenCalledTimes(1);
    expect(f.list).not.toHaveBeenCalled();
    expect(a.ok && a.value.records[0].id).toBe("tbl_a");
    expect(c.ok && c.value.records[0].id).toBe("tbl_c");
  });

  it("uses the single call for a lone list", async () => {
    const f = fake();
    await batched(f.bridge).list({ table: "tbl_a" } as never);
    expect(f.list).toHaveBeenCalledTimes(1);
    expect(f.listMany).not.toHaveBeenCalled();
  });

  it("batches file links, keeps them, and reports a missing file on its own", async () => {
    const f = fake();
    const b = batched(f.bridge);
    const [x, gone] = await Promise.all([b.fileUrl!("x"), b.fileUrl!("gone")]);
    expect(f.fileUrls).toHaveBeenCalledTimes(1);
    expect(x).toEqual(ok("https://x/x"));
    expect(gone.ok).toBe(false);
    await b.fileUrl!("x");
    expect(f.fileUrls).toHaveBeenCalledTimes(1);
    expect(f.fileUrl).not.toHaveBeenCalled();
  });

  it("returns the same wrapper for the same bridge, and leaves bridges without batch calls alone", async () => {
    const f = fake();
    expect(batched(f.bridge)).toBe(batched(f.bridge));
    expect(batched(batched(f.bridge))).toBe(batched(f.bridge));
    const plain = { list: f.list, get: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() } as unknown as SandboxBridge;
    await Promise.all([batched(plain).list({ table: "tbl_a" } as never), batched(plain).list({ table: "tbl_b" } as never)]);
    expect(f.list).toHaveBeenCalledTimes(2);
  });

  it("asks for each list or file on its own when the whole batch fails", async () => {
    const f = fake();
    f.listMany.mockResolvedValueOnce({ ok: false, code: "error", error: "down" } as never);
    f.fileUrls.mockRejectedValueOnce(new Error("network"));
    const b = batched(f.bridge);
    const rs = await Promise.all([b.list({ table: "tbl_a" } as never), b.list({ table: "tbl_b" } as never)]);
    expect(rs.every((r) => r.ok)).toBe(true);
    expect(f.list).toHaveBeenCalledTimes(2);
    const us = await Promise.all([b.fileUrl!("p1"), b.fileUrl!("p2")]);
    expect(us).toEqual([ok("https://x/p1"), ok("https://x/p2")]);
    expect(f.fileUrl).toHaveBeenCalledTimes(2);
  });
});
