/**
 * Google Analytics on Tailor Waves' own pages: built with NEXT_PUBLIC_GA_MEASUREMENT_ID=G-E2ETEST01
 * (CI's e2e job). Google's script is stubbed, so nothing leaves the machine; the commands the page
 * queues for it (window.dataLayer) are what's checked.
 *   BASE_URL=http://localhost:3123 node e2e/analytics.cjs
 */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const BASE = process.env.BASE_URL ?? "http://localhost:3123";
const ID = "G-E2ETEST01";
const log = (...a) => console.log("•", ...a);

/** The queued gtag commands, as plain arrays. */
const commands = (p) => p.evaluate(() => (window.dataLayer ?? []).map((a) => Array.from(a)));
const pageViews = async (p) => (await commands(p)).filter((c) => c[0] === "event" && c[1] === "page_view");
const lastSet = async (p) => (await commands(p)).filter((c) => c[0] === "set").at(-1)?.[1];
const banner = (p) => p.getByRole("dialog", { name: "Cookies" });

async function fresh(b) {
  const ctx = await b.newContext();
  const loads = [];
  await ctx.route(/googletagmanager\.com\/gtag\/js/, (r) => {
    loads.push(r.request().url());
    return r.fulfill({ status: 200, contentType: "text/javascript", body: "" });
  });
  await ctx.route(/google-analytics\.com/, (r) => r.fulfill({ status: 204, body: "" }));
  return { ctx, page: await ctx.newPage(), loads };
}

(async () => {
  const b = await chromium.launch();

  // The landing page: Google's tag loads with analytics cookies off, and the visitor is asked.
  {
    const { ctx, page: p, loads } = await fresh(b);
    await p.goto(BASE + "/welcome?utm_source=e2e&utm_campaign=launch&q=jane+smith");
    await banner(p).waitFor();
    await p.waitForFunction(() => (window.dataLayer ?? []).some((a) => a[0] === "event" && a[1] === "page_view"));
    assert.equal(loads.length, 1, "gtag.js loaded once");
    assert.match(loads[0], new RegExp(`id=${ID}`));
    const cmds = await commands(p);
    const consent = cmds.find((c) => c[0] === "consent" && c[1] === "default");
    assert.equal(consent?.[2]?.analytics_storage, "denied", "no analytics cookies before a yes");
    assert.equal(consent?.[2]?.ad_storage, "denied");
    const config = cmds.find((c) => c[0] === "config");
    assert.deepEqual(config?.slice(1), [ID, { send_page_view: false }]);
    const at = await lastSet(p);
    assert.equal(at.page_location, BASE + "/welcome?utm_source=e2e&utm_campaign=launch", "only campaign parameters are sent");
    assert.deepEqual((await pageViews(p)).at(-1)[2], { send_to: ID });
    log("ok landing page: tag, consent default, clean address");

    await p.getByRole("button", { name: "Accept" }).click();
    await banner(p).waitFor({ state: "detached" });
    const update = (await commands(p)).filter((c) => c[0] === "consent" && c[1] === "update").at(-1);
    assert.equal(update?.[2]?.analytics_storage, "granted");
    assert.ok((await ctx.cookies()).some((c) => c.name === "tw_analytics" && c.value === "yes"), "choice kept");
    log("ok accept: analytics cookies allowed, choice kept");

    // The privacy page: counted, no question again, and "Cookie settings" asks again.
    await p.goto(BASE + "/legal/privacy");
    await p.waitForFunction(() => (window.dataLayer ?? []).some((a) => a[0] === "event" && a[1] === "page_view"));
    assert.equal((await lastSet(p)).page_location, BASE + "/legal/privacy");
    assert.equal(await banner(p).count(), 0, "not asked twice");
    assert.match(await p.locator("#cookies + p").innerText(), /Google Analytics/);
    await p.locator("#cookies + p").getByRole("button", { name: "Cookie settings" }).click();
    await banner(p).waitFor();
    await p.getByRole("button", { name: "No thanks" }).click();
    await banner(p).waitFor({ state: "detached" });
    const back = (await commands(p)).filter((c) => c[0] === "consent" && c[1] === "update").at(-1);
    assert.equal(back?.[2]?.analytics_storage, "denied");
    assert.ok((await ctx.cookies()).some((c) => c.name === "tw_analytics" && c.value === "no"));
    log("ok privacy page: counted, cookie settings changes the choice");

    // A reload starts with the stored "no".
    await p.reload();
    await p.waitForFunction(() => (window.dataLayer ?? []).some((a) => a[0] === "consent"));
    assert.equal((await commands(p)).find((c) => c[0] === "consent")?.[2]?.analytics_storage, "denied");
    assert.equal(await banner(p).count(), 0);
    log("ok reload keeps the no");
    await ctx.close();
  }

  // The demo: counted, but no question over the full-screen app; moving between screens counts each.
  {
    const { ctx, page: p } = await fresh(b);
    await p.goto(BASE + "/demo/p/pg_today");
    await p.waitForFunction(() => (window.dataLayer ?? []).some((a) => a[0] === "event" && a[1] === "page_view"));
    assert.equal(await banner(p).count(), 0, "no banner on the demo");
    assert.equal((await lastSet(p)).page_location, BASE + "/demo/p/pg_today");
    log("ok demo: counted without a banner");
    await ctx.close();
  }

  // A business's pages (here the payment return its customers see): nothing loads at all.
  {
    const { ctx, page: p, loads } = await fresh(b);
    await p.goto(BASE + "/paid");
    await p.waitForTimeout(1500);
    assert.equal(loads.length, 0, "no Google tag on a business's pages");
    assert.equal(await p.evaluate(() => window.dataLayer === undefined), true);
    assert.equal(await banner(p).count(), 0);
    log("ok business pages: no tag, no banner");
    await ctx.close();
  }

  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
