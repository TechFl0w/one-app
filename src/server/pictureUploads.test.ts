import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const pages: Record<string, { status: number; type: string; bytes: Buffer; cut?: boolean }> = {};
vi.mock("./seoFetch", () => ({
  getPublicBytes: async (url: string) => {
    if (url.includes("10.0.0.1")) throw new Error("Only public websites can be checked.");
    const p = pages[url];
    if (!p) throw new Error("NO_ANSWER");
    return { ...p, cut: !!p.cut, finalUrl: url };
  },
}));
import { storePictures } from "./pictureUploads";

const BIZ = "11111111-1111-4111-8111-111111111111";
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30, 8, 6, 0, 0, 0]);

function fakeDb() {
  const saved: { path: string; type?: string; size: number }[] = [];
  const db = { storage: { from: (bucket: string) => ({ upload: async (path: string, bytes: Uint8Array, o: { contentType?: string }) => (expect(bucket).toBe("record-files"), saved.push({ path, type: o.contentType, size: bytes.length }), { error: null }) }) } };
  return { db: db as never, saved };
}

describe("storePictures", () => {
  it("stores links and data in the business's folder, typed by their bytes", async () => {
    pages["https://cdn.example.com/shots/Opening%20shot.png"] = { status: 200, type: "image/png", bytes: png };
    pages["https://drive.example.com/share"] = { status: 200, type: "text/html; charset=utf-8", bytes: Buffer.from("<!doctype html><html>…</html>") };
    pages["https://cdn.example.com/locked.png"] = { status: 403, type: "text/html", bytes: Buffer.from("no") };
    pages["https://cdn.example.com/huge.png"] = { status: 200, type: "image/png", bytes: png, cut: true };
    pages["https://cdn.example.com/evil.png"] = { status: 200, type: "image/png", bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') };
    const { db, saved } = fakeDb();
    const out = await storePictures(db, BIZ, [
      { url: "https://cdn.example.com/shots/Opening%20shot.png", folder: "tbl_shots" },
      { data: `data:image/jpeg;base64,${png.toString("base64")}`, name: "bunker.jpg", folder: "tbl_shots" },
      { url: "https://drive.example.com/share", folder: "files" },
      { url: "https://cdn.example.com/locked.png", folder: "files" },
      { url: "https://cdn.example.com/huge.png", folder: "files" },
      { url: "https://cdn.example.com/evil.png", folder: "files" },
      { url: "http://10.0.0.1/x.png", folder: "files" },
      { data: "%%%", folder: "files" },
    ]);
    expect(out[0]).toEqual({ file: { path: expect.stringMatching(new RegExp(`^${BIZ}/tbl_shots/[0-9a-f-]{36}/Opening-shot\\.png$`)), name: "Opening-shot.png", size: png.length, mime: "image/png", width: 40, height: 30 } });
    // The bytes are a PNG, so it's named and typed as one whatever the data: URL said.
    expect(out[1]).toMatchObject({ file: { name: "bunker.png", mime: "image/png" } });
    expect(out[2]).toEqual({ error: expect.stringMatching(/web page, not a picture/) });
    expect(out[3]).toEqual({ error: expect.stringMatching(/403 \(it needs a sign-in/) });
    expect(out[4]).toEqual({ error: expect.stringMatching(/over 15 MB/) });
    expect(out[5]).toEqual({ error: expect.stringMatching(/isn’t a picture/) });
    expect(out[6]).toEqual({ error: "The picture couldn’t be fetched: Only public websites can be used." });
    expect(out[7]).toEqual({ error: expect.stringMatching(/isn’t base64/) });
    expect(saved).toHaveLength(2);
    expect(saved.every((s) => s.path.startsWith(`${BIZ}/`) && s.type === "image/png")).toBe(true);
  });
});
