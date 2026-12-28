import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";

/**
 * A video posted from a link goes to YouTube a piece at a time, straight from the link, over several
 * runs of the 5-minute job, without being stored. Real HTTP on both sides: a link host with Range
 * support and a stand-in for YouTube's resumable upload. VIDEO_TEST_MB makes it bigger (default 40).
 */

vi.mock("server-only", () => ({}));
vi.mock("./connectionAlerts", () => ({ alertConnectionBroken: async () => {} }));
vi.mock("@/lib/log", () => ({ log: { error: (...a: unknown[]) => console.error(...a), info: () => {}, warn: () => {} } }));

const MB = 1024 * 1024;
const SIZE = Number(process.env.VIDEO_TEST_MB ?? 40) * MB + 12345;
const block = Buffer.alloc(MB);
for (let i = 0; i < MB; i += 32) createHash("sha256").update(String(i)).digest().copy(block, i);
/** Byte i of the video: a random-looking 1 MiB block, different for every MiB. */
function bytes(start: number, end: number): Buffer {
  const out = Buffer.alloc(end - start + 1);
  for (let i = 0; i < out.length; i++) {
    const at = start + i;
    out[i] = block[at % MB] ^ (Math.floor(at / MB) & 255);
  }
  return out;
}
const head = Buffer.from([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0]);
const videoBytes = (s: number, e: number) => {
  const b = bytes(s, e);
  for (let i = s; i <= Math.min(e, 15); i++) b[i - s] = head[i];
  return b;
};

let linkHost: Server;
let youtube: Server;
let linkPort = 0;
let ytPort = 0;
let rangeRequests = 0;
const yt = { received: 0, hash: createHash("md5"), meta: null as null | Record<string, unknown>, done: false, contentType: "" };

beforeAll(async () => {
  linkHost = createServer((req, res) => {
    rangeRequests++;
    const m = (req.headers.range ?? "").match(/bytes=(\d+)-(\d+)/);
    if (!m) return res.writeHead(200, { "content-type": "video/mp4" }).end();
    const s = Number(m[1]);
    const e = Math.min(Number(m[2]), SIZE - 1);
    res.writeHead(206, { "content-type": "application/octet-stream", "content-range": `bytes ${s}-${e}/${SIZE}`, "content-disposition": 'attachment; filename="Godfather episode.mp4"' }).end(videoBytes(s, e));
  });
  youtube = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on("data", (b) => parts.push(b));
    req.on("end", () => {
      if (req.method === "POST") {
        yt.meta = JSON.parse(Buffer.concat(parts).toString());
        yt.contentType = String(req.headers["x-upload-content-type"]);
        return res.writeHead(200, { location: "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=session1" }).end();
      }
      const cr = String(req.headers["content-range"]);
      const status = cr.match(/^bytes \*\/(\d+)$/);
      if (!status) {
        const [, s, e, t] = cr.match(/^bytes (\d+)-(\d+)\/(\d+)$/)!.map(Number);
        const body = Buffer.concat(parts);
        expect(s).toBe(yt.received);
        expect(body.length).toBe(e - s + 1);
        expect(t).toBe(SIZE);
        yt.hash.update(body);
        yt.received += body.length;
      }
      if (yt.received === SIZE) {
        yt.done = true;
        return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: "vid123" }));
      }
      res.writeHead(308, yt.received ? { range: `bytes=0-${yt.received - 1}` } : {}).end();
    });
  });
  await new Promise<void>((r) => linkHost.listen(0, "127.0.0.1", r));
  await new Promise<void>((r) => youtube.listen(0, "127.0.0.1", r));
  linkPort = (linkHost.address() as { port: number }).port;
  ytPort = (youtube.address() as { port: number }).port;
});
afterAll(() => {
  linkHost?.close();
  youtube?.close();
});

// The link host answers for a public https name; the real checks on every hop still run.
vi.mock("@/integrations/videoLink", async (orig) => {
  const real = await orig<typeof import("@/integrations/videoLink")>();
  const get: import("@/integrations/videoLink").RangeGet = async (url, range, maxBody) => {
    expect(url.startsWith("https://videos.example.com/")).toBe(true);
    const r = await fetch(`http://127.0.0.1:${linkPort}${new URL(url).pathname}`, { headers: { range } });
    const body = new Uint8Array(await r.arrayBuffer()).subarray(0, maxBody);
    return { status: r.status, headers: Object.fromEntries(r.headers.entries()), body };
  };
  return { ...real, probeVideoLink: (u: string) => real.probeVideoLink(u, get), readLinkPiece: (u: string, s: number, e: number, t: number) => real.readLinkPiece(u, s, e, t, get) };
});

// Google's upload address goes to the stand-in.
const realFetch = globalThis.fetch;
vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (url.startsWith("https://www.googleapis.com/upload/youtube/v3/videos")) return realFetch(`http://127.0.0.1:${ytPort}/${url.includes("upload_id=") ? "session" : "upload"}`, init);
  return realFetch(input, init);
});

/** Just enough of Supabase's query builder for the upload path: rows in memory, filters applied. */
function fakeDb(tables: Record<string, Record<string, unknown>[]>) {
  const query = (table: string) => {
    const filters: ((r: Record<string, unknown>) => boolean)[] = [];
    let patch: Record<string, unknown> | null = null;
    let insert: Record<string, unknown> | null = null;
    let single = false;
    let max = Infinity;
    const run = () => {
      const rows = (tables[table] ??= []);
      if (insert) {
        const row = { id: crypto.randomUUID(), status: "queued", uploaded_bytes: 0, attempts: 0, upload_url: null, created_at: new Date().toISOString(), ...insert };
        rows.push(row);
        return { data: row, error: null };
      }
      const hit = rows.filter((r) => filters.every((f) => f(r))).slice(0, max);
      if (patch) for (const r of hit) Object.assign(r, patch);
      return { data: single ? (hit[0] ?? null) : hit.map((r) => ({ ...r })), error: null };
    };
    const q = {
      select: () => q,
      update: (p: Record<string, unknown>) => ((patch = p), q),
      insert: (r: Record<string, unknown>) => ((insert = r), q),
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
      neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), q),
      in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
      order: () => q,
      limit: (n: number) => ((max = n), q),
      maybeSingle: () => ((single = true), q),
      single: () => ((single = true), q),
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, bad),
    };
    return q;
  };
  return { from: query, rpc: async () => ({ data: null, error: null }) };
}

const BIZ = "11111111-1111-4111-8111-111111111111";
const today = new Date().toISOString();
const tables: Record<string, Record<string, unknown>[]> = {
  social_connections: [{ id: "conn1", business_id: BIZ, platform: "youtube", account_id: "UC1", account_name: "History of Anything", details: {}, access_token: "tok", expires_at: new Date(Date.now() + 3600_000).toISOString(), status: "ok", comments_synced_at: today, stats_synced_at: today, updated_at: today }],
  social_posts: [],
};
const db = fakeDb(tables);
vi.mock("@/lib/supabase/tenant", () => ({ tenantDb: () => db }));

describe("YouTube uploads from a link", () => {
  it(`sends a ${Math.round(SIZE / MB)} MB video from a link over several runs, byte for byte`, async () => {
    process.env.GOOGLE_CLIENT_ID = "x";
    process.env.GOOGLE_CLIENT_SECRET = "y";
    process.env.YOUTUBE_ENABLED = "true";
    const yt5 = await import("./youtube");
    const post = await yt5.queueVideoLink(db as never, BIZ, { url: "https://videos.example.com/godfather.mp4", title: "The Godfather, the real story", privacy: "private" });
    expect(post).toMatchObject({ status: "queued", file_name: "Godfather episode.mp4", file_size: SIZE });
    const row = tables.social_posts[0];
    expect(row).toMatchObject({ source_url: "https://videos.example.com/godfather.mp4", file_path: null, file_mime: "video/mp4" });

    // Each run gets about one piece's worth of time, like a short cron run, so the upload has to resume.
    let runs = 0;
    const rss: number[] = [];
    while (row.status !== "uploaded" && runs < 1000) {
      runs++;
      await yt5.youtubeTick(db as never, Date.now() + 30_200);
      rss.push(process.memoryUsage().rss);
      expect(row.error ?? null).toBeNull();
    }
    expect(row).toMatchObject({ status: "uploaded", external_id: "vid123", uploaded_bytes: SIZE, upload_url: null });
    expect(yt.meta).toMatchObject({ snippet: { title: "The Godfather, the real story" }, status: { privacyStatus: "private" } });
    expect(yt.contentType).toBe("video/mp4");
    const want = createHash("md5");
    for (let s = 0; s < SIZE; s += 16 * MB) want.update(videoBytes(s, Math.min(s + 16 * MB, SIZE) - 1));
    expect(yt.hash.digest("hex")).toBe(want.digest("hex"));
    expect(runs).toBeGreaterThan(1);
    console.log(`uploaded ${SIZE} bytes in ${runs} runs, ${rangeRequests} link requests, peak RSS ${Math.round(Math.max(...rss) / MB)} MB`);
  }, 600_000);
});
