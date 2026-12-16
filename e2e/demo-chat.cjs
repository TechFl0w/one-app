/**
 * Drives the assistant panel on /demo against e2e/fake-anthropic.cjs (see that file).
 *   BASE_URL=http://localhost:3123 node e2e/demo-chat.cjs
 */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const BASE = process.env.BASE_URL ?? "http://localhost:3123";
const log = (...a) => console.log("•", ...a);

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1360, height: 900 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(BASE + "/demo/p/pg_today");
  await p.getByRole("button", { name: "Ask the assistant" }).click();
  const ask = async (q) => {
    const before = await p.locator("aside[aria-label=Assistant] [data-role=assistant-text]").count();
    await p.getByLabel("Message").fill(q);
    await p.getByLabel("Message").press("Enter");
    await p.waitForFunction((n) => document.querySelectorAll("aside[aria-label=Assistant] [data-role=assistant-text]").length > n, before);
    return p.locator("aside[aria-label=Assistant] [data-role=assistant-text]").last().textContent();
  };

  const a1 = await ask("how many bookings today?");
  log("read:", a1);
  assert.match(a1, /You have \d+ bookings today/);

  const a2 = await ask("rename clients to guests");
  log("change:", a2);
  assert.equal(a2, "Done — take a look.");
  await p.waitForSelector("text=Rename page “Clients” to “Guests”");
  assert.equal(await p.locator("aside nav >> text=Guests").count(), 1, "sidebar shows the renamed page");
  await p.getByRole("button", { name: "Undo" }).click();
  await p.waitForSelector("text=Undone");
  assert.equal(await p.locator("aside nav >> text=Clients").count(), 1, "undo restored the label");
  log("undo ok");

  const a3 = await ask("pause the reminders");
  log("risky:", a3);
  await p.waitForSelector("text=Needs your OK");
  await p.screenshot({ path: (process.env.SCREENSHOTS ?? require("node:os").tmpdir()) + "/chat-confirm.png" });
  await p.getByRole("button", { name: "Confirm" }).click();
  await p.waitForSelector("text=Done");
  log("confirm ok");

  // The platform's AI account runs out of credit: a calm note, never the raw error, and the
  // message kept to send again (once, not twice).
  const asked = "make the header blue (out of credit)";
  await p.getByLabel("Message").fill(asked);
  await p.getByLabel("Message").press("Enter");
  const paused = p.locator("aside[aria-label=Assistant] [data-role=assistant-paused]");
  await paused.waitFor();
  const note = await paused.textContent();
  log("paused:", note);
  assert.match(note, /paused for a moment on our side/);
  assert.doesNotMatch(note, /credit balance|Plans & Billing|\{|400/);
  await p.screenshot({ path: (process.env.SCREENSHOTS ?? require("node:os").tmpdir()) + "/chat-paused.png" });
  await p.getByRole("button", { name: "Send again" }).click();
  await paused.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
  await paused.waitFor();
  assert.equal(await p.locator(`aside[aria-label=Assistant] p:text-is("${asked}")`).count(), 1, "the kept message shows once");
  log("paused ok");

  assert.deepEqual(errors, []);
  log("ok");
  await b.close();
})().catch((e) => {
  console.error("FAILED:", e.message);
  process.exit(1);
});
