#!/usr/bin/env node
/**
 * Copies one business from one Tailor Waves database to another (staging → production): the
 * business, its current setup (blueprint: pages, website, design), its records, booking page,
 * website snapshots and files (photos, logo). Ids stay the same, so links between them keep working.
 *
 * Not copied: change history, AI usage and chats, messages, audit log, billing (production starts
 * its own trial), and the booking page's custom domain. The owner is a production user, given by id.
 *
 *   FROM_SUPABASE_URL=https://<staging>.supabase.co FROM_SERVICE_ROLE_KEY=… \
 *   TO_SUPABASE_URL=https://<production>.supabase.co TO_SERVICE_ROLE_KEY=… \
 *   node scripts/copy-business.mjs --business <id> --owner <production user id>          # shows what it would copy
 *   node scripts/copy-business.mjs --business <id> --owner <production user id> --apply  # copies it
 *
 * Safe to stop: it refuses when the business (or its booking page address) is already there, and if
 * a step fails it takes back what it added.
 */
import { createClient } from "@supabase/supabase-js";

const BUCKET = "record-files";
const argv = process.argv.slice(2);
const arg = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const apply = argv.includes("--apply");
const businessId = arg("business");
const owner = arg("owner");

const need = (v, what) => {
  if (!v) {
    console.error(`Missing ${what}. See the top of scripts/copy-business.mjs for how to run it.`);
    process.exit(1);
  }
  return v;
};
need(businessId && /^[0-9a-f-]{36}$/.test(businessId) ? businessId : "", "--business <business id>");
need(owner, "--owner <production user id>");
const fromUrl = need(process.env.FROM_SUPABASE_URL, "FROM_SUPABASE_URL");
const toUrl = need(process.env.TO_SUPABASE_URL, "TO_SUPABASE_URL");
if (fromUrl.replace(/\/$/, "") === toUrl.replace(/\/$/, "")) need("", "two different databases (FROM and TO are the same)");
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const from = createClient(fromUrl, need(process.env.FROM_SERVICE_ROLE_KEY, "FROM_SERVICE_ROLE_KEY"), opts);
const to = createClient(toUrl, need(process.env.TO_SERVICE_ROLE_KEY, "TO_SERVICE_ROLE_KEY"), opts);

const must = (what, { data, error }) => {
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
};

/** Every file under a folder, at any depth. */
async function listFiles(db, prefix) {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const items = must(`listing ${prefix}`, await db.storage.from(BUCKET).list(prefix, { limit: 1000, offset }));
    for (const it of items) {
      const path = `${prefix}/${it.name}`;
      if (it.id === null) out.push(...(await listFiles(db, path)));
      else out.push({ path, size: it.metadata?.size ?? 0, type: it.metadata?.mimetype ?? "application/octet-stream" });
    }
    if (items.length < 1000) break;
  }
  return out;
}

async function allRecords(db) {
  const out = [];
  for (let at = 0; ; at += 1000) {
    const rows = must("reading records", await db.from("records").select("*").eq("business_id", businessId).order("id").range(at, at + 999));
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

// ---------- 1. What there is to copy ----------
const business = must("reading the business", await from.from("businesses").select("*").eq("id", businessId).maybeSingle());
if (!business) need("", `a business ${businessId} in the FROM database`);
const blueprint = must("reading the setup", await from.from("current_blueprints").select("version, json").eq("business_id", businessId).maybeSingle());
if (!blueprint) need("", "the business's setup (blueprint) in the FROM database");
const records = await allRecords(from);
const bookingPage = must("reading the booking page", await from.from("booking_pages").select("slug, enabled, intro").eq("business_id", businessId).maybeSingle());
const snapshots = must("reading website snapshots", await from.from("site_snapshots").select("section_id, key, html, updated_at").eq("business_id", businessId));
const files = await listFiles(from, businessId);

// ---------- 2. Nothing in the way ----------
const already = must("checking the target", await to.from("businesses").select("id").eq("id", businessId).maybeSingle());
if (already) need("", "a target without this business (it's already there; nothing was changed)");
if (bookingPage) {
  const taken = must("checking the booking page address", await to.from("booking_pages").select("business_id").eq("slug", bookingPage.slug).maybeSingle());
  if (taken) need("", `a free booking page address (/${bookingPage.slug} is taken in the target; nothing was changed)`);
}

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;
console.log(`From ${fromUrl}\nTo   ${toUrl}\n`);
console.log(`Business: ${business.name} (${businessId}), owner in the target: ${owner}`);
console.log(`Setup:    version ${blueprint.version} (${(blueprint.json.tables ?? []).length} tables, ${(blueprint.json.site?.pages ?? []).length} website pages)`);
console.log(`Records:  ${records.length}${records.length ? ` (${Object.entries(records.reduce((a, r) => ((a[r.table_id] = (a[r.table_id] ?? 0) + 1), a), {})).map(([t, n]) => `${t} ${n}`).join(", ")})` : ""}`);
console.log(`Booking:  ${bookingPage ? `/${bookingPage.slug}${bookingPage.enabled ? "" : " (off)"}` : "none"}`);
console.log(`Website snapshots: ${snapshots.length}`);
console.log(`Files:    ${files.length} (${mb(files.reduce((n, f) => n + f.size, 0))})`);
if (!apply) {
  console.log("\nNothing copied yet. Run again with --apply to copy.");
  process.exit(0);
}

// ---------- 3. Copy ----------
const uploaded = [];
let created = false;
async function undo(e) {
  console.error(`\nStopped: ${e.message}\nTaking back what was added…`);
  if (uploaded.length) await to.storage.from(BUCKET).remove(uploaded).catch(() => {});
  // Everything else hangs off the business and goes with it.
  if (created) await to.from("businesses").delete().eq("id", businessId);
  console.error("Done: the target is as it was.");
  process.exit(1);
}

try {
  const now = new Date().toISOString();
  must("adding the business", await to.from("businesses").insert({ id: businessId, name: business.name, type: business.type, timezone: business.timezone, created_by: owner, created_at: business.created_at, ai_model: business.ai_model, is_test: business.is_test }));
  created = true;
  must("adding the owner", await to.from("memberships").insert({ business_id: businessId, user_id: owner, role: "owner" }));
  // The setup first: the database keeps each table's fields from it, and checks records against them.
  must("adding the setup", await to.from("blueprints").insert({ business_id: businessId, version: blueprint.version, json: blueprint.json, created_by: owner, created_at: now }));
  for (let i = 0; i < records.length; i += 500) {
    const batch = records.slice(i, i + 500).map((r) => ({ id: r.id, business_id: businessId, table_id: r.table_id, data: r.data, created_by: owner, updated_by: owner, created_at: r.created_at, updated_at: r.updated_at }));
    must("adding records", await to.from("records").insert(batch));
  }
  console.log(`Copied the business, its setup and ${records.length} records.`);
  if (bookingPage) must("adding the booking page", await to.from("booking_pages").insert({ business_id: businessId, slug: bookingPage.slug, enabled: bookingPage.enabled, intro: bookingPage.intro }));
  if (snapshots.length) must("adding website snapshots", await to.from("site_snapshots").insert(snapshots.map((s) => ({ ...s, business_id: businessId }))));
  for (const [i, f] of files.entries()) {
    const blob = must(`downloading ${f.path}`, await from.storage.from(BUCKET).download(f.path));
    must(`uploading ${f.path}`, await to.storage.from(BUCKET).upload(f.path, blob, { contentType: f.type, upsert: false }));
    uploaded.push(f.path);
    if ((i + 1) % 10 === 0 || i === files.length - 1) console.log(`Files: ${i + 1} of ${files.length}`);
  }
} catch (e) {
  await undo(e);
}
console.log(`\nDone. ${business.name} is in the target, owned by ${owner}.`);
