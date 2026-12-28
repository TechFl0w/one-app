/**
 * Videos from a link (Google Drive, Dropbox or any direct download link), read a piece at a time
 * so a video of any size goes to YouTube without being stored in the app first.
 *
 * The server fetches what the link points to, so every hop is checked: https only, port 443, and
 * the address it actually connects to must be a public one (checked at connect time, not just
 * before, so a name that changes its answer can't reach a private network).
 */
import https from "node:https";
import dns from "node:dns";
import net from "node:net";

/** YouTube's own limit for one video. */
export const MAX_LINK_VIDEO_BYTES = 256 * 1024 ** 3;

/** A link that can't be used. `gone`: it worked before and doesn't now (the upload stops). */
export class LinkError extends Error {
  constructor(
    message: string,
    readonly gone = false,
  ) {
    super(message);
  }
}

export interface RangeAnswer {
  status: number;
  headers: Record<string, string>;
  body: Uint8Array;
}
/** One GET with a Range header and no redirects followed; the body is read up to maxBody bytes. */
export type RangeGet = (url: string, range: string, maxBody: number) => Promise<RangeAnswer>;

// ---------- Which links ----------

const driveId = (u: URL): string | null => {
  const m = u.pathname.match(/\/file\/d\/([\w-]{10,})/);
  if (m) return m[1];
  const q = u.searchParams.get("id");
  return q && /^[\w-]{10,}$/.test(q) ? q : null;
};

/**
 * The address to read the file from: a Drive or Dropbox share link becomes its download link,
 * anything else stays as it is. Throws for links that can't work (not https, a folder…).
 */
export function videoLinkSource(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new LinkError("That isn’t a web link.");
  }
  if (u.protocol !== "https:") throw new LinkError("The link has to start with https://.");
  if (u.username || u.password) throw new LinkError("The link can’t carry a user name or password.");
  if (u.port && u.port !== "443") throw new LinkError("The link has to use the normal https port.");
  const host = u.hostname.toLowerCase();
  if (host === "drive.google.com" || host === "docs.google.com") {
    if (/\/(drive\/)?folders\//.test(u.pathname)) throw new LinkError("That’s a Google Drive folder. Share the video file itself.");
    const id = driveId(u);
    if (!id) throw new LinkError("That Google Drive link doesn’t name a file. Use the file’s Share › Copy link.");
    return `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;
  }
  if (host === "drive.usercontent.google.com") {
    const id = u.searchParams.get("id");
    if (!id) throw new LinkError("That Google Drive link doesn’t name a file. Use the file’s Share › Copy link.");
    return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`;
  }
  if (host === "dropbox.com" || host === "www.dropbox.com") {
    if (/^\/(home|sh)\b/.test(u.pathname)) throw new LinkError("That’s a Dropbox folder. Share the video file itself.");
    u.searchParams.delete("raw");
    u.searchParams.set("dl", "1");
    return u.toString();
  }
  return u.toString();
}

// ---------- Only public addresses ----------

const blocked = new net.BlockList();
for (const [a, p] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(a, p, "ipv4");
for (const [a, p] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["2001:db8::", 32], ["100::", 64]] as const) blocked.addSubnet(a, p, "ipv6");

/** False for loopback, private, link-local, shared, documentation and multicast addresses. */
export function isPublicAddress(ip: string): boolean {
  const v = net.isIP(ip);
  if (v === 4) return !blocked.check(ip, "ipv4");
  if (v !== 6) return false;
  const lower = ip.toLowerCase();
  // An IPv4 address written as IPv6 (::ffff:10.0.0.1, 64:ff9b::a00:1) is judged as IPv4.
  const mapped = lower.match(/^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPublicAddress(mapped[1]);
  const hex = lower.match(/^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) {
    const n = (parseInt(hex[1], 16) << 16) | parseInt(hex[2], 16);
    return isPublicAddress([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join("."));
  }
  return !blocked.check(ip, "ipv6");
}

const publicLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 4);
    const list = addresses as unknown as dns.LookupAddress[];
    if (!list.length || list.some((a) => !isPublicAddress(a.address))) {
      return callback(Object.assign(new Error("private address"), { code: "EPRIVATE" }) as NodeJS.ErrnoException, "", 4);
    }
    if ((options as dns.LookupOptions).all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

/** The real getter: Node's https with the public-only lookup, a time limit and a body limit. */
export const httpsRangeGet: RangeGet = (url, range, maxBody) =>
  new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { range, "user-agent": "TailorWaves/1.0 (+https://tailorwaves.com)", accept: "*/*" }, lookup: publicLookup, timeout: 60_000 }, (res) => {
      const parts: Buffer[] = [];
      let size = 0;
      res.on("data", (b: Buffer) => {
        size += b.length;
        if (size > maxBody) {
          // More than asked for (a server ignoring Range): keep only what fits, stop reading.
          parts.push(b.subarray(0, b.length - (size - maxBody)));
          size = maxBody;
          res.destroy();
          finish();
          return;
        }
        parts.push(b);
      });
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) headers[k] = Array.isArray(v) ? v.join(", ") : v;
        resolve({ status: res.statusCode ?? 0, headers, body: new Uint8Array(Buffer.concat(parts, size)) });
      };
      res.on("end", finish);
      res.on("error", (e) => (done ? undefined : reject(e)));
    });
    req.on("timeout", () => req.destroy(new Error("The link took too long to answer")));
    req.on("error", (e: NodeJS.ErrnoException) => reject(e.code === "EPRIVATE" ? new LinkError("That link points to a private network address.") : e));
  });

// ---------- Reading ----------

function checkHop(raw: string): URL {
  const u = new URL(raw);
  if (u.protocol !== "https:") throw new LinkError("The link sends the download somewhere that isn’t https.");
  if (u.username || u.password || (u.port && u.port !== "443")) throw new LinkError("The link sends the download somewhere it can’t be read from.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && !isPublicAddress(host)) throw new LinkError("That link points to a private network address.");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) throw new LinkError("That link points to a private network address.");
  return u;
}

/** Follows up to 6 redirects itself, checking each address. */
async function rangeGet(url: string, range: string, maxBody: number, get: RangeGet): Promise<RangeAnswer> {
  let at = checkHop(url).toString();
  for (let hop = 0; hop < 7; hop++) {
    const r = await get(at, range, maxBody);
    if (r.status >= 300 && r.status < 400 && r.headers.location) {
      at = checkHop(new URL(r.headers.location, at).toString()).toString();
      continue;
    }
    return r;
  }
  throw new LinkError("The link redirects too many times.");
}

const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv|avi|wmv|flv|mpe?g|3gp|ts|mts|m2ts)$/i;

/** What the first bytes say the file is (null when they don't look like a video). */
export function sniffVideo(b: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 12 && ascii(4, 8) === "ftyp") return ascii(8, 10) === "qt" ? "video/quicktime" : "video/mp4";
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "AVI ") return "video/x-msvideo";
  if (b.length >= 4 && b[0] === 0x30 && b[1] === 0x26 && b[2] === 0xb2 && b[3] === 0x75) return "video/x-ms-wmv";
  if (b.length >= 3 && ascii(0, 3) === "FLV") return "video/x-flv";
  if (b.length >= 4 && b[0] === 0 && b[1] === 0 && b[2] === 1 && (b[3] === 0xba || b[3] === 0xb3)) return "video/mpeg";
  if (b.length >= 1 && b[0] === 0x47) return "video/mp2t";
  return null;
}

function fileName(headers: Record<string, string>, url: string): string {
  const cd = headers["content-disposition"] ?? "";
  const star = cd.match(/filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/);
  const plain = cd.match(/filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;]+)/);
  let name = "";
  try {
    name = star ? decodeURIComponent(star[1].trim()) : (plain?.[1] ?? plain?.[2] ?? "").trim();
    if (!name) name = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
  } catch {
    name = "";
  }
  name = name.replace(/[\u0000-\u001f<>]/g, "").slice(-200);
  return name && name !== "download" && name !== "uc" ? name : "video";
}

const total = (contentRange: string | undefined): number | null => {
  const m = contentRange?.match(/^bytes\s+(\d+)-(\d+)\/(\d+)$/i);
  return m ? Number(m[3]) : null;
};

const refused = (status: number) =>
  status === 401 || status === 403
    ? "The link asks for a sign-in. Share the file so anyone with the link can view it (in Google Drive: Share › General access › Anyone with the link)."
    : status === 404 || status === 410
      ? "Nothing is at that link (it may have been deleted or moved)."
      : `The link answered with an error (${status}).`;

export interface LinkedVideo {
  /** What to read the pieces from (the share link turned into its download link). */
  url: string;
  name: string;
  size: number;
  mime: string;
}

/** Opens the link and checks it: a video, its size known, readable a piece at a time. */
export async function probeVideoLink(raw: string, get: RangeGet = httpsRangeGet): Promise<LinkedVideo> {
  const url = videoLinkSource(raw);
  const r = await rangeGet(url, "bytes=0-15", 16, get);
  const type = (r.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
  if (r.status >= 400) throw new LinkError(refused(r.status));
  if (type === "text/html") {
    throw new LinkError(
      url.includes("drive.usercontent.google.com")
        ? "Google Drive showed a page instead of the video: the file isn’t shared with anyone who has the link (Share › General access › Anyone with the link), or Drive is limiting downloads of it right now."
        : "That link opens a web page, not the video file. Use the file’s download link.",
    );
  }
  if (r.status === 200) throw new LinkError("That link doesn’t let the video be read a piece at a time, so it can’t be sent to YouTube. Share it from Google Drive or Dropbox, or use a direct download link.");
  if (r.status !== 206) throw new LinkError(`The link answered with ${r.status}.`);
  const size = total(r.headers["content-range"]);
  if (!size) throw new LinkError("The link doesn’t say how big the file is, so it can’t be sent to YouTube.");
  if (size > MAX_LINK_VIDEO_BYTES) throw new LinkError("The video is bigger than YouTube allows (256 GB).");
  const name = fileName(r.headers, url);
  const sniffed = sniffVideo(r.body);
  if (!sniffed && !type.startsWith("video/") && !VIDEO_EXT.test(name)) throw new LinkError("The file at that link doesn’t look like a video.");
  return { url, name, size, mime: type.startsWith("video/") ? type : (sniffed ?? "application/octet-stream") };
}

/** Bytes [start, end] of the video behind the link, checked against the size it had when queued. */
export async function readLinkPiece(url: string, start: number, end: number, size: number, get: RangeGet = httpsRangeGet): Promise<Uint8Array> {
  const want = end - start + 1;
  const r = await rangeGet(url, `bytes=${start}-${end}`, want, get);
  if (r.status === 401 || r.status === 403 || r.status === 404 || r.status === 410) throw new LinkError(`The video link doesn’t open any more: ${refused(r.status)}`, true);
  if ((r.headers["content-type"] ?? "").startsWith("text/html")) throw new LinkError("The video link opens a web page now instead of the file (its sharing may have changed).", true);
  if (r.status !== 206) throw new Error(`Couldn’t read the video from its link (${r.status})`);
  const m = r.headers["content-range"]?.match(/^bytes\s+(\d+)-(\d+)\/(\d+)$/i);
  if (!m) throw new Error("The video link didn’t say which piece it sent");
  if (Number(m[3]) !== size) throw new LinkError("The file behind the link changed while it was uploading. Post it again.", true);
  if (Number(m[1]) !== start || r.body.byteLength !== want) throw new Error("The video link sent a different piece than asked for");
  return r.body;
}
