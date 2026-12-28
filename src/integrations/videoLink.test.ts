import { describe, expect, it } from "vitest";
import { createServer } from "node:https";
import { isPublicAddress, LinkError, probeVideoLink, readLinkPiece, sniffVideo, videoLinkSource, httpsRangeGet, type RangeGet } from "./videoLink";

const mp4Head = new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0]);

/** A fake link host: a file of `size` bytes whose byte i is i % 251, with Range support and optional redirects. */
function host(opts: { size: number; head?: Uint8Array; type?: string; redirects?: Record<string, string>; status?: number; name?: string; ignoreRange?: boolean }): { get: RangeGet; seen: string[] } {
  const seen: string[] = [];
  const byte = (i: number) => (opts.head && i < opts.head.length ? opts.head[i] : i % 251);
  const get: RangeGet = async (url, range, maxBody) => {
    seen.push(url);
    if (opts.redirects?.[url]) return { status: 302, headers: { location: opts.redirects[url] }, body: new Uint8Array() };
    if (opts.status) return { status: opts.status, headers: { "content-type": opts.type ?? "text/plain" }, body: new Uint8Array() };
    const m = range.match(/bytes=(\d+)-(\d+)/)!;
    const start = Number(m[1]);
    const end = Math.min(Number(m[2]), opts.size - 1);
    const headers: Record<string, string> = { "content-type": opts.type ?? "video/mp4" };
    if (opts.name) headers["content-disposition"] = `attachment; filename="${opts.name}"`;
    if (opts.ignoreRange) return { status: 200, headers, body: Uint8Array.from({ length: Math.min(maxBody, opts.size) }, (_, i) => byte(i)) };
    headers["content-range"] = `bytes ${start}-${end}/${opts.size}`;
    return { status: 206, headers, body: Uint8Array.from({ length: end - start + 1 }, (_, i) => byte(start + i)) };
  };
  return { get, seen };
}

describe("videoLinkSource", () => {
  it("turns Google Drive share links into their download link", () => {
    const want = "https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMnOp&export=download&confirm=t";
    expect(videoLinkSource("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing")).toBe(want);
    expect(videoLinkSource("https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp")).toBe(want);
    expect(videoLinkSource("https://drive.google.com/uc?id=1AbCdEfGhIjKlMnOp&export=download")).toBe(want);
    expect(videoLinkSource(" https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMnOp ")).toBe(want);
  });
  it("makes Dropbox links download, keeping their key", () => {
    expect(videoLinkSource("https://www.dropbox.com/scl/fi/abc/rome.mp4?rlkey=xyz&dl=0")).toBe("https://www.dropbox.com/scl/fi/abc/rome.mp4?rlkey=xyz&dl=1");
    expect(videoLinkSource("https://www.dropbox.com/s/abc/rome.mp4?raw=1")).toBe("https://www.dropbox.com/s/abc/rome.mp4?dl=1");
  });
  it("refuses links that can't work", () => {
    for (const bad of ["ftp://x.com/a.mp4", "http://x.com/a.mp4", "https://u:p@x.com/a.mp4", "https://x.com:8443/a.mp4", "not a link", "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp", "https://www.dropbox.com/home/Videos"]) {
      expect(() => videoLinkSource(bad), bad).toThrow(LinkError);
    }
  });
});

describe("isPublicAddress", () => {
  it("only lets public addresses through", () => {
    for (const ok of ["8.8.8.8", "142.250.72.14", "2607:f8b0:4005:80b::200e"]) expect(isPublicAddress(ok), ok).toBe(true);
    for (const bad of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:a9fe:a9fe", "64:ff9b::10.0.0.1", "nonsense"]) expect(isPublicAddress(bad), bad).toBe(false);
  });
});

describe("sniffVideo", () => {
  it("knows common video files by their first bytes", () => {
    expect(sniffVideo(mp4Head)).toBe("video/mp4");
    expect(sniffVideo(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2]))).toBe("video/webm");
    expect(sniffVideo(new TextEncoder().encode("RIFF....AVI LIST"))).toBe("video/x-msvideo");
    expect(sniffVideo(new TextEncoder().encode("<!DOCTYPE html>"))).toBeNull();
  });
});

describe("probeVideoLink", () => {
  it("reads name, size and type, following redirects", async () => {
    const h = host({ size: 3 * 1024 ** 3, head: mp4Head, name: "The fall of Rome.mp4", redirects: { "https://www.dropbox.com/s/abc/rome.mp4?dl=1": "https://dl.dropboxusercontent.com/s/abc/rome.mp4" } });
    const v = await probeVideoLink("https://www.dropbox.com/s/abc/rome.mp4?dl=0", h.get);
    expect(v).toEqual({ url: "https://www.dropbox.com/s/abc/rome.mp4?dl=1", name: "The fall of Rome.mp4", size: 3 * 1024 ** 3, mime: "video/mp4" });
    expect(h.seen).toEqual(["https://www.dropbox.com/s/abc/rome.mp4?dl=1", "https://dl.dropboxusercontent.com/s/abc/rome.mp4"]);
  });
  it("takes octet-stream files that look like video", async () => {
    const v = await probeVideoLink("https://files.example.com/x", host({ size: 5000, head: mp4Head, type: "application/octet-stream" }).get);
    expect(v.mime).toBe("video/mp4");
    expect(v.name).toBe("x");
  });
  it("explains what's wrong with a link", async () => {
    await expect(probeVideoLink("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view", host({ size: 10, type: "text/html" }).get)).rejects.toThrow(/Anyone with the link/);
    await expect(probeVideoLink("https://x.com/a.mp4", host({ size: 10, status: 403 }).get)).rejects.toThrow(/sign-in/);
    await expect(probeVideoLink("https://x.com/a.mp4", host({ size: 10, status: 404 }).get)).rejects.toThrow(/Nothing is at that link/);
    await expect(probeVideoLink("https://x.com/a.mp4", host({ size: 5000, head: mp4Head, ignoreRange: true }).get)).rejects.toThrow(/a piece at a time/);
    await expect(probeVideoLink("https://x.com/notes.txt", host({ size: 5000, type: "application/octet-stream" }).get)).rejects.toThrow(/doesn’t look like a video/);
    await expect(probeVideoLink("https://x.com/a.mp4", host({ size: 300 * 1024 ** 3, head: mp4Head }).get)).rejects.toThrow(/256 GB/);
  });
  it("won't follow a redirect to a private address or plain http", async () => {
    await expect(probeVideoLink("https://x.com/a.mp4", host({ size: 10, redirects: { "https://x.com/a.mp4": "https://169.254.169.254/latest/meta-data" } }).get)).rejects.toThrow(/private network/);
    await expect(probeVideoLink("https://x.com/a.mp4", host({ size: 10, redirects: { "https://x.com/a.mp4": "http://x.com/a.mp4" } }).get)).rejects.toThrow(/isn’t https/);
    await expect(probeVideoLink("https://localhost/a.mp4", host({ size: 10 }).get)).rejects.toThrow(/private network/);
    await expect(probeVideoLink("https://[::1]/a.mp4", host({ size: 10 }).get)).rejects.toThrow(/private network/);
  });
});

describe("readLinkPiece", () => {
  it("returns exactly the piece asked for", async () => {
    const h = host({ size: 1000 });
    const b = await readLinkPiece("https://x.com/a.mp4", 500, 999, 1000, h.get);
    expect(b.byteLength).toBe(500);
    expect(b[0]).toBe(500 % 251);
  });
  it("stops the upload when the file is gone or changed", async () => {
    await expect(readLinkPiece("https://x.com/a.mp4", 0, 9, 1000, host({ size: 10, status: 404 }).get)).rejects.toMatchObject({ gone: true });
    await expect(readLinkPiece("https://x.com/a.mp4", 0, 9, 1000, host({ size: 2000 }).get)).rejects.toMatchObject({ gone: true });
  });
  it("retries (not gone) when a server sends the wrong thing once", async () => {
    const e = await readLinkPiece("https://x.com/a.mp4", 0, 9, 10, host({ size: 10, ignoreRange: true }).get).catch((x) => x);
    expect(e).toBeInstanceOf(Error);
    expect((e as LinkError).gone).toBeFalsy();
  });
});

describe("httpsRangeGet", () => {
  it("refuses to connect to a name that resolves to a private address", async () => {
    const server = createServer((_req, res) => res.end("secret"));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as { port: number }).port;
    try {
      await expect(httpsRangeGet(`https://localhost:${port}/`, "bytes=0-1", 2)).rejects.toThrow(/private network/);
    } finally {
      server.close();
    }
  });
});
