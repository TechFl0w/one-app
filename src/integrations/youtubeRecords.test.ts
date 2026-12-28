import { describe, expect, it } from "vitest";
import type { Blueprint } from "@/schema/blueprint";
import { isoSeconds, videoIdFrom, type VideoStats } from "./youtube";
import { findChannelRecord, planPosts, youtubePostTables, type Rec } from "./youtubeRecords";

// The shape History of Anything built with the assistant: nothing in it is named for YouTube.
const bp = {
  tables: [
    {
      id: "tbl_channels",
      label: "Channels",
      primaryField: "fld_ch_name",
      fields: [
        { id: "fld_ch_name", label: "Channel", type: "text" },
        { id: "fld_ch_platform", label: "Platform", type: "choice", options: [{ id: "opt_youtube", label: "YouTube" }, { id: "opt_tiktok", label: "TikTok" }] },
        { id: "fld_ch_url", label: "Link", type: "text" },
        { id: "fld_ch_followers", label: "Followers", type: "number" },
      ],
    },
    {
      id: "tbl_content",
      label: "Content",
      primaryField: "fld_title",
      fields: [
        { id: "fld_title", label: "Title", type: "text" },
        { id: "fld_stage", label: "Stage", type: "status", options: [{ id: "opt_idea", label: "Idea" }, { id: "opt_scheduled", label: "Scheduled" }, { id: "opt_published", label: "Published" }] },
        { id: "fld_format", label: "Format", type: "choice", options: [{ id: "opt_short", label: "Short video" }, { id: "opt_long", label: "Long video" }, { id: "opt_reel", label: "Reel" }] },
        { id: "fld_channels", label: "Channels", type: "link", to: "tbl_channels", multiple: true },
        { id: "fld_publish_at", label: "Publish at", type: "datetime" },
        { id: "fld_post_url", label: "Live link", type: "text" },
        { id: "fld_views", label: "Views", type: "number" },
        { id: "fld_likes", label: "Likes", type: "number" },
        { id: "fld_comments", label: "Comments", type: "number" },
      ],
    },
  ],
} as unknown as Blueprint;

const video = (id: string, o: Partial<VideoStats> = {}): VideoStats => ({ id, title: `Video ${id}`, publishedAt: "2026-12-20T17:00:00Z", views: 100, likes: 5, comments: 2, seconds: 50, privacy: "public", ...o });

describe("youtube into the business's own posts", () => {
  it("recognises posts and channels by what they hold", () => {
    expect(youtubePostTables(bp)).toEqual({
      posts: {
        table: "tbl_content",
        title: "fld_title",
        url: "fld_post_url",
        views: "fld_views",
        likes: "fld_likes",
        comments: "fld_comments",
        published: "fld_publish_at",
        publishedType: "datetime",
        stage: { field: "fld_stage", option: "opt_published" },
        format: { field: "fld_format", short: "opt_short", long: "opt_long" },
        channels: { field: "fld_channels", multiple: true },
      },
      channels: { table: "tbl_channels", name: "fld_ch_name", followers: "fld_ch_followers", platform: { field: "fld_ch_platform", option: "opt_youtube", multiple: false }, text: ["fld_ch_name", "fld_ch_url"] },
    });
    // A business without a views number has nothing to fill.
    expect(youtubePostTables({ tables: [{ id: "tbl_clients", label: "Clients", fields: [{ id: "fld_name", label: "Name", type: "text" }, { id: "fld_site", label: "Website link", type: "text" }] }] } as unknown as Blueprint)).toBeNull();
  });

  it("reads video ids and lengths", () => {
    expect(videoIdFrom("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3")).toBe("dQw4w9WgXcQ");
    expect(videoIdFrom("https://youtube.com/shorts/abcdefghijk?feature=share")).toBe("abcdefghijk");
    expect(videoIdFrom("youtu.be/abcdefghijk")).toBe("abcdefghijk");
    expect(videoIdFrom("https://www.youtube.com/@history_of_anythin")).toBeNull();
    expect(videoIdFrom(42)).toBeNull();
    expect(isoSeconds("PT1H2M3S")).toBe(3723);
    expect(isoSeconds("PT58S")).toBe(58);
    expect(isoSeconds("P0D")).toBe(0);
    expect(isoSeconds("nonsense")).toBeNull();
  });

  it("finds the YouTube channel record", () => {
    const t = youtubePostTables(bp)!.channels!;
    const ch = { title: "History of Anything", handle: "@history_of_anythin", id: "UC1", subscribers: 140 };
    const tiktok = { id: "r1", data: { fld_ch_name: "History of Anything", fld_ch_platform: "opt_tiktok" } };
    const yt = { id: "r2", data: { fld_ch_name: "HoA", fld_ch_platform: "opt_youtube" } };
    expect(findChannelRecord(t, [tiktok, yt], ch)?.id).toBe("r2");
    // Two YouTube channels: the one whose link names this channel.
    const other = { id: "r3", data: { fld_ch_name: "Second channel", fld_ch_platform: "opt_youtube", fld_ch_url: "https://youtube.com/@someone_else" } };
    const mine = { id: "r4", data: { fld_ch_name: "Main", fld_ch_platform: "opt_youtube", fld_ch_url: "https://youtube.com/@History_of_Anythin" } };
    expect(findChannelRecord(t, [other, mine], ch)?.id).toBe("r4");
    expect(findChannelRecord(t, [other, { ...yt, id: "r5" }], ch)).toBeNull();
  });

  it("updates numbers that changed and adds posts for new public videos", () => {
    const t = youtubePostTables(bp)!;
    const records: Rec[] = [
      // Already synced and unchanged: left alone.
      { id: "p1", data: { fld_title: "Old", fld_post_url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", fld_stage: "opt_published", fld_publish_at: "2026-12-01T00:00:00Z", fld_format: "opt_short", fld_channels: ["ch1"], fld_views: 100, fld_likes: 5, fld_comments: 2 } },
      // Numbers moved on.
      { id: "p2", data: { fld_title: "Cannon", fld_post_url: "https://youtube.com/shorts/bbbbbbbbbbb", fld_stage: "opt_published", fld_publish_at: "2026-12-11T00:00:00Z", fld_format: "opt_short", fld_channels: ["ch1"], fld_views: 1566 } },
      // Planned by hand, no link yet: the video with the same title fills it.
      { id: "p3", data: { fld_title: "The Fall of  Rome", fld_stage: "opt_scheduled" } },
    ];
    const plan = planPosts(t, records, [
      video("aaaaaaaaaaa"),
      video("bbbbbbbbbbb", { views: 2000, likes: 40, comments: 9 }),
      video("ccccccccccc", { title: "the fall of rome", seconds: 900 }),
      video("ddddddddddd", { title: "Brand new" }),
      video("eeeeeeeeeee", { title: "Scheduled one", privacy: "private" }),
    ], { channelRecord: "ch1" });
    expect(plan.update).toEqual([
      { id: "p2", data: { fld_views: 2000, fld_likes: 40, fld_comments: 9 } },
      { id: "p3", data: { fld_publish_at: "2026-12-20T17:00:00Z", fld_stage: "opt_published", fld_format: "opt_long", fld_channels: ["ch1"], fld_views: 100, fld_likes: 5, fld_comments: 2, fld_post_url: "https://www.youtube.com/watch?v=ccccccccccc" } },
    ]);
    // The private (scheduled) video gets no post until it's public.
    expect(plan.create).toEqual([
      { fld_title: "Brand new", fld_post_url: "https://www.youtube.com/watch?v=ddddddddddd", fld_publish_at: "2026-12-20T17:00:00Z", fld_stage: "opt_published", fld_format: "opt_short", fld_channels: ["ch1"], fld_views: 100, fld_likes: 5, fld_comments: 2 },
    ]);
  });

  it("a video sent from a post fills that post, and a scheduled one keeps its stage", () => {
    const t = youtubePostTables(bp)!;
    const records: Rec[] = [{ id: "p9", data: { fld_title: "Working title", fld_stage: "opt_scheduled" } }];
    const plan = planPosts(t, records, [video("fffffffffff", { title: "Final title", privacy: "private" })], { uploadedFrom: new Map([["fffffffffff", "p9"]]) });
    expect(plan.create).toEqual([]);
    expect(plan.update).toEqual([{ id: "p9", data: { fld_publish_at: "2026-12-20T17:00:00Z", fld_format: "opt_short", fld_views: 100, fld_likes: 5, fld_comments: 2, fld_post_url: "https://www.youtube.com/watch?v=fffffffffff" } }]);
  });
});
