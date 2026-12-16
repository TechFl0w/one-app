/**
 * Comment mode on an app page (/demo): point at a standard block, at something inside a custom
 * screen, and draw a box; the comments go to the assistant as one message.
 *   BASE_URL=http://localhost:3123 node e2e/demo-comments.cjs   (with e2e/fake-anthropic.cjs running)
 */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const BASE = process.env.BASE_URL ?? "http://localhost:3123";
const S = process.env.SCREENSHOTS ?? require("node:os").tmpdir();
const log = (...a) => console.log("•", ...a);

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1360, height: 900 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(BASE + "/demo/p/pg_bookings");
  const add = async (text) => {
    await p.getByLabel("Comment", { exact: true }).fill(text);
    await p.getByRole("button", { name: "Add comment" }).click();
  };
  // 1. A standard block: the board's first card. A click picks it instead of opening it.
  await p.getByRole("button", { name: "Page options" }).click();
  await p.getByRole("menuitem", { name: /Comment on this page/ }).click();
  const card = p.locator("[data-board-column] article").first();
  await card.waitFor();
  const url = p.url();
  await card.click();
  assert.equal(p.url(), url, "a click in comment mode doesn't open the card");
  await p.getByText(/^Board “Bookings by status” · /).first().waitFor();
  await add("Show the client's phone here");
  log("pinned a comment on a board card");
  // A box around part of the board.
  await p.getByRole("radio", { name: "Box" }).click();
  const col = await p.locator("[data-board-column]").nth(1).boundingBox();
  await p.mouse.move(col.x + 5, col.y + 5);
  await p.mouse.down();
  await p.mouse.move(col.x + col.width / 2, col.y + 120, { steps: 6 });
  await p.mouse.move(col.x + col.width - 5, col.y + 200, { steps: 6 });
  await p.mouse.up();
  await p.getByText(/^Area · Board/).first().waitFor();
  await add("Too much empty space");
  log("drew a box and commented");
  await p.screenshot({ path: `${S}/page-comments.png` });
  await p.getByRole("button", { name: /Send 2 to assistant/ }).click();
  await p.getByText("Comments on Bookings:").first().waitFor({ timeout: 10000 });
  await p.getByText(/2\. Area · Board.* — Too much empty space/).first().waitFor();
  assert.equal(await p.getByRole("button", { name: /to assistant/ }).count(), 0, "comment mode ends");
  log("the comments went to the assistant");
  await p.getByLabel("Close assistant").click().catch(() => {});

  // 2. Inside a custom screen (the fake assistant writes "Bookings hub"): the frame reports the click.
  await p.goto(BASE + "/demo/p/pg_bookings");
  await p.getByRole("button", { name: "Ask the assistant" }).click();
  await p.getByLabel("Message").fill("make the new booking form collapsible with a chevron");
  await p.getByLabel("Message").press("Enter");
  await p.waitForSelector("text=Add screen “Bookings hub”");
  await p.getByLabel("Close assistant").click().catch(() => {});
  const frame = p.frameLocator('iframe[title="Bookings hub"]');
  await frame.getByText("New booking").waitFor();
  await p.getByRole("button", { name: "Page options" }).click();
  await p.getByRole("menuitem", { name: /Comment on this page/ }).click();
  await p.waitForTimeout(300);
  await frame.getByRole("button", { name: /New booking/ }).click();
  await p.getByText(/^Screen “Bookings hub” · /).first().waitFor();
  assert.equal(await frame.getByText("Client").count(), 0, "the click didn't open the form");
  await add("Make this button green");
  log("pinned a comment inside the screen");
  // A box drawn over the screen (the frame doesn't swallow the drag).
  await p.getByRole("radio", { name: "Box" }).click();
  const fb = await p.locator('iframe[title="Bookings hub"]').boundingBox();
  await p.mouse.move(fb.x + 20, fb.y + 20);
  await p.mouse.down();
  await p.mouse.move(fb.x + 300, fb.y + 150, { steps: 8 });
  await p.mouse.up();
  await p.getByText(/^Area · Screen “Bookings hub”/).first().waitFor();
  await add("Tighter spacing here");
  await p.screenshot({ path: `${S}/page-comments-screen.png` });
  await p.getByRole("button", { name: /Send 2 to assistant/ }).click();
  await p.getByText(/1\. Screen “Bookings hub” · button/).first().waitFor({ timeout: 10000 });
  log("screen comments went to the assistant");
  assert.deepEqual(errors, []);
  await b.close();
  log("page comments OK");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
