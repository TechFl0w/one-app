import { describe, expect, it } from "vitest";
import { executeOwnerTool } from "./ownerTools";
import { memoryBackend } from "./memoryBackend";
import { demoBlueprint } from "@/demo/salon";
import { defaultSite, newLandingPage } from "@/engine/site";
import type { OwnerBackend } from "./types";

const withSite = { ...demoBlueprint, site: { ...defaultSite(demoBlueprint), enabled: true } };

function run(siteLinks?: OwnerBackend["siteLinks"]) {
  const { backend } = memoryBackend({ blueprint: withSite, records: [] });
  const page = newLandingPage(withSite, { title: "Low Back Pain Assessment", offer: "First visit assessment.", slug: "low-back-pain" });
  return executeOwnerTool("change_setup", { summary: "Low back pain page", ops: [{ op: "putSitePage", page }] }, { ...backend, siteLinks } as OwnerBackend, {}, () => "a1").then((out) => ({ out, page }));
}

describe("landing page links for AI apps", () => {
  it("returns the page's full public address and its editor link; on a published site it works once the preview is published", async () => {
    const { out, page } = await run(async () => ({ home: "https://app.example/s/van", landing: (s) => `https://app.example/s/van/${s}`, edit: (id) => `https://app.example/b/biz/website?page=${id}` }));
    expect(out).toMatchObject({ kind: "result", value: { in_preview: true, landing_pages: [{ id: page.id, link_once_published: "https://app.example/s/van/low-back-pain", edit_in_tailor_waves: `https://app.example/b/biz/website?page=${page.id}` }] } });
  });

  it("doesn't offer the public address as the link while the website is off", async () => {
    const { backend } = memoryBackend({ blueprint: { ...withSite, site: { ...withSite.site, enabled: false } }, records: [] });
    const page = newLandingPage(withSite, { title: "Low Back Pain Assessment", offer: "x", slug: "low-back-pain" });
    const links: OwnerBackend["siteLinks"] = async () => ({ home: "https://app.example/s/van", landing: (s) => `https://app.example/s/van/${s}`, edit: (id) => `https://app.example/b/biz/website?page=${id}` });
    const out = await executeOwnerTool("change_setup", { summary: "x", ops: [{ op: "putSitePage", page }] }, { ...backend, siteLinks: links } as OwnerBackend, {}, () => "a1");
    expect(out).toMatchObject({ kind: "result", value: { landing_pages: [{ link_once_published: "https://app.example/s/van/low-back-pain", edit_in_tailor_waves: `https://app.example/b/biz/website?page=${page.id}` }], not_live_yet: expect.any(String) } });
    expect((out as { value: { landing_pages: Record<string, unknown>[] } }).value.landing_pages[0].link).toBeUndefined();
  });

  it("never hands over a partial address an AI app would go searching for", async () => {
    const { out } = await run(async () => null);
    const v = (out as { value: { landing_pages: Record<string, unknown>[] } }).value;
    expect(v.landing_pages[0].link).toBeUndefined();
    expect(v.landing_pages[0].link_missing).toMatch(/Landing pages/);
    expect(JSON.stringify(v)).not.toContain("<site>");
  });
});
