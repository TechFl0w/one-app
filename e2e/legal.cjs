/**
 * Legal pages and the security contact are public: signed out, each page renders with its tabs.
 *   BASE_URL=http://localhost:3123 node e2e/legal.cjs
 */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const BASE = process.env.BASE_URL ?? "http://localhost:3123";
const log = (...a) => console.log("•", ...a);

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  for (const [path, heading] of [["/legal/terms", /Terms/], ["/legal/privacy", /Privacy/], ["/legal/data-deletion", /Delete your data/], ["/legal/dpa", /Data processing/], ["/legal/subprocessors", /Sub-processors/], ["/legal/security", /Security/]]) {
    const r = await p.goto(BASE + path);
    assert.equal(r.status(), 200, path);
    assert.match(p.url(), new RegExp(path.replace(/\//g, "\\/") + "$"), `${path} redirected to ${p.url()}`);
    assert.match(await p.locator("h1").first().innerText(), heading, path);
    log("ok", path);
  }
  await p.goto(BASE + "/legal");
  assert.match(p.url(), /\/legal\/terms$/);
  // Always served (falls back to the support address), never a sign-in redirect.
  const sec = await fetch(BASE + "/.well-known/security.txt", { redirect: "manual" });
  assert.equal(sec.status, 200, "security.txt");
  assert.match(await sec.text(), /^Contact: mailto:/m);
  log("ok security.txt", sec.status);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
