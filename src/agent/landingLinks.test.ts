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
  it("returns the page's full public address and its editor link", async () => {
    const { out, page } = await run(async () => ({ home: "https://app.example/s/van", landing: (s) => `https://app.example/s/van/${s}`, edit: (id) => `https://app.example/b/biz/website?page=${id}` }));
    expect(out).toMatchObject({ kind: "result", value: { landing_pages: [{ id: page.id, link: "https://app.example/s/van/low-back-pain", edit_in_tailor_waves: `https://app.example/b/biz/website?page=${page.id}` }] } });
  });

  it("never hands over a partial address an AI app would go searching for", async () => {
    const { out } = await run(async () => null);
    const v = (out as { value: { landing_pages: Record<string, unknown>[] } }).value;
    expect(v.landing_pages[0].link).toBeUndefined();
    expect(v.landing_pages[0].link_missing).toMatch(/Landing pages/);
    expect(JSON.stringify(v)).not.toContain("<site>");
  });
});
