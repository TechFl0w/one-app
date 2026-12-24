import { describe, expect, it } from "vitest";
import { GoogleError } from "./googleCalendar";
import { channelDays, checkVideoMeta, commentThreads, myChannel, QuotaError, replyToComment, sendChunk, startUpload, UploadExpired, uploadProgress, videoResource } from "./youtube";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const NOW = Date.parse("2026-12-12T12:00:00Z");

describe("youtube", () => {
  it("reads the signed-in channel, or says there is none", async () => {
    const fetcher = (async () => json(200, { items: [{ id: "UC1", snippet: { title: "History Bites", customUrl: "@history-b1tes" }, statistics: { subscriberCount: "1200", viewCount: "50000", videoCount: "40" }, contentDetails: { relatedPlaylists: { uploads: "UU1" } } }] })) as unknown as typeof fetch;
    expect(await myChannel("t", fetcher)).toEqual({ id: "UC1", title: "History Bites", handle: "@history-b1tes", uploads: "UU1", subscribers: 1200, views: 50000, videos: 40 });
    const none = (async () => json(200, { items: [] })) as unknown as typeof fetch;
    await expect(myChannel("t", none)).rejects.toThrow(/no YouTube channel/);
  });

  it("catches what YouTube would refuse before uploading", () => {
    expect(checkVideoMeta({ title: "The fall of Rome", privacy: "public" }, NOW)).toEqual([]);
    expect(checkVideoMeta({ title: " ", privacy: "public" }, NOW)).toEqual(["The title is empty."]);
    expect(checkVideoMeta({ title: "x".repeat(101), privacy: "public" }, NOW)).toEqual(["The title is longer than 100 characters."]);
    expect(checkVideoMeta({ title: "Rome <3", privacy: "public" }, NOW)[0]).toMatch(/< or >/);
    expect(checkVideoMeta({ title: "Rome", privacy: "public", tags: Array.from({ length: 60 }, () => "ancient rome") }, NOW)[0]).toMatch(/tags/);
    expect(checkVideoMeta({ title: "Rome", privacy: "public", publishAt: "2026-12-11T12:00:00Z" }, NOW)).toEqual(["The publish time is in the past."]);
  });

  it("a scheduled video goes up private with YouTube's publish time", () => {
    expect(videoResource({ title: "Rome", privacy: "public", publishAt: "2026-12-20T17:00:00Z" }, NOW).status).toEqual({ privacyStatus: "private", publishAt: "2026-12-20T17:00:00.000Z" });
    expect(videoResource({ title: "Rome", privacy: "unlisted" }, NOW).status).toEqual({ privacyStatus: "unlisted" });
    // Made-for-kids is only sent when the owner said so.
    expect(videoResource({ title: "Rome", privacy: "public", madeForKids: false }, NOW).status).toEqual({ privacyStatus: "public", selfDeclaredMadeForKids: false });
  });

  it("starts a resumable upload and follows YouTube's progress", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const start = (async (url: string, init?: RequestInit) => {
      seen.push({ url, headers: init?.headers as Record<string, string> });
      return new Response(null, { status: 200, headers: { location: "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=abc" } });
    }) as unknown as typeof fetch;
    expect(await startUpload("t", { title: "Rome", privacy: "public" }, 1000, "video/mp4", start)).toBe("https://www.googleapis.com/upload/youtube/v3/videos?upload_id=abc");
    expect(seen[0].url).toContain("uploadType=resumable");
    expect(seen[0].headers["x-upload-content-length"]).toBe("1000");

    let range = "";
    const more = (async (_u: string, init?: RequestInit) => {
      range = (init?.headers as Record<string, string>)["content-range"];
      return new Response(null, { status: 308, headers: { range: "bytes=0-499" } });
    }) as unknown as typeof fetch;
    expect(await sendChunk("https://u", new Uint8Array(500), 0, 1000, more)).toEqual({ done: false, next: 500 });
    expect(range).toBe("bytes 0-499/1000");
    const done = (async () => json(201, { id: "vid1" })) as unknown as typeof fetch;
    expect(await sendChunk("https://u", new Uint8Array(500), 500, 1000, done)).toEqual({ done: true, videoId: "vid1" });
    // Nothing received yet: start from 0. A gone session: start again.
    const nothing = (async () => new Response(null, { status: 308 })) as unknown as typeof fetch;
    expect(await uploadProgress("https://u", 1000, nothing)).toEqual({ done: false, next: 0 });
    const gone = (async () => new Response(null, { status: 404 })) as unknown as typeof fetch;
    await expect(uploadProgress("https://u", 1000, gone)).rejects.toBeInstanceOf(UploadExpired);
  });

  it("tells a used-up daily limit and removed access apart from other errors", async () => {
    const quota = (async () => json(403, { error: { message: "quota", errors: [{ reason: "quotaExceeded" }] } })) as unknown as typeof fetch;
    await expect(replyToComment("t", "c1", "Thanks!", quota)).rejects.toBeInstanceOf(QuotaError);
    const removed = (async () => json(401, { error: { message: "Invalid Credentials" } })) as unknown as typeof fetch;
    await expect(replyToComment("t", "c1", "Thanks!", removed)).rejects.toMatchObject({ revoked: true });
    const other = (async () => json(400, { error: { message: "Bad comment" } })) as unknown as typeof fetch;
    const e = await replyToComment("t", "c1", "Thanks!", other).catch((x) => x);
    expect(e).toBeInstanceOf(GoogleError);
    expect(e.message).toBe("Couldn’t post the reply: 400 Bad comment");
  });

  it("flattens comment threads and spots the channel's own replies", async () => {
    const fetcher = (async () =>
      json(200, {
        nextPageToken: "p2",
        items: [
          {
            id: "t1",
            snippet: { videoId: "v1", totalReplyCount: 1, topLevelComment: { id: "t1", snippet: { authorDisplayName: "Ana", authorChannelId: { value: "UCana" }, textOriginal: "Loved it", likeCount: 3, publishedAt: "2026-12-11T10:00:00Z" } } },
            replies: { comments: [{ id: "t1.r1", snippet: { parentId: "t1", authorDisplayName: "History Bites", authorChannelId: { value: "UC1" }, textOriginal: "Thank you!" } }] },
          },
        ],
      })) as unknown as typeof fetch;
    const r = await commentThreads("t", "UC1", undefined, fetcher);
    expect(r.next).toBe("p2");
    expect(r.comments.map((c) => [c.id, c.threadId, c.parentId, c.videoId, c.own, c.replies])).toEqual([
      ["t1", "t1", null, "v1", false, 1],
      ["t1.r1", "t1", "t1", "v1", true, 0],
    ]);
  });

  it("reads YouTube Analytics rows by column name", async () => {
    const fetcher = (async () =>
      json(200, {
        columnHeaders: [{ name: "day" }, { name: "views" }, { name: "estimatedMinutesWatched" }, { name: "likes" }, { name: "comments" }, { name: "subscribersGained" }, { name: "subscribersLost" }],
        rows: [["2026-12-10", 120, 300, 9, 2, 5, 1]],
      })) as unknown as typeof fetch;
    expect(await channelDays("t", "2026-12-05", "2026-12-11", fetcher)).toEqual([{ day: "2026-12-10", views: 120, watchMinutes: 300, likes: 9, comments: 2, subscribersGained: 5, subscribersLost: 1 }]);
  });
});
