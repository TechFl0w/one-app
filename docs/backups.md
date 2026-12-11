# Backups and restore

Two layers (launch plan item 24):

1. **Supabase point-in-time recovery (PITR)** on production — the first thing to reach for. Restores
   the whole project to any second in the retention window (Dashboard → Database → Backups).
   Needs the PITR add-on (Pro plan or higher). Keep at least 7 days.
2. **Nightly logical dump** (`.github/workflows/backup.yml`, 07:41 UTC) — encrypted with
   [age](https://age-encryption.org) and copied to storage outside Supabase (Cloudflare R2, Backblaze
   B2 or AWS S3). Covers losing the Supabase project or account, and lets us restore one business
   without rolling everyone back. Uploaded files (`record-files` bucket) are copied too when the
   `SUPABASE_S3_*` secrets are set.

The dump holds `public`, `one_private`, `storage` (file metadata) and `supabase_migrations`. Sign-in
lives in Clerk, so there is no `auth` schema to keep.

## Setting it up (once)
1. Make a key pair on your own computer: `age-keygen -o one-app-backup.key`. It prints the public key
   (`age1…`). Store the **private key file offline** (password manager + a second copy). Without it the
   backups can't be opened; with it, anyone can — never put it in GitHub, Vercel or Supabase.
2. Create a bucket (e.g. R2 `one-app-backups`) with an **object lifecycle rule**: delete after 35 days.
   Turn on object lock / versioning if offered, so a leaked key can't delete history. Make an API key
   that can only write to this bucket.
3. GitHub → Settings → Environments → `production` → secrets: `BACKUP_AGE_RECIPIENT` (the `age1…` key),
   `BACKUP_S3_URI` (`s3://one-app-backups/prod`), `BACKUP_S3_ENDPOINT` (R2/B2 endpoint URL; empty for
   AWS), `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`. `SUPABASE_DB_URL` is already there for migrations.
4. Files: Supabase → Storage → Settings → **S3 connection**: enable, create an access key, then add
   `SUPABASE_S3_ENDPOINT`, `SUPABASE_S3_ACCESS_KEY_ID`, `SUPABASE_S3_SECRET_ACCESS_KEY`.
5. Actions → Nightly backup → **Run workflow**, and check both files appear in the bucket.

## Restore drill (do it before launch, then every quarter)
Restore into a **scratch** Supabase project (or local Postgres 17), never into production:

```bash
aws s3 cp --endpoint-url "$BACKUP_S3_ENDPOINT" s3://one-app-backups/prod/db/db-<stamp>.dump.age .
age --decrypt --identity one-app-backup.key --output db.dump db-<stamp>.dump.age
pg_restore --list db.dump | head
pg_restore --dbname "$SCRATCH_DB_URL" --no-owner --no-privileges --clean --if-exists \
  --schema=public --schema=one_private db.dump
```

Then check:
- `select count(*) from public.businesses;` and `select count(*) from public.records;` match production
  (roughly — the dump is up to a day old).
- `select public.schema_version();` — the restored database is at the same migration as the dump.
- Point a local app at the scratch project (`.env.local`) and open one business: pages load, records
  show, an uploaded file opens (after restoring files).
- Write down how long it took. Delete the scratch project afterwards — it holds real customer data.

## Deleted data and restores
Deleting a business or an account is logged in `deletion_log` (ids only). Backups keep deleted data
until they expire: 7 days of PITR, 35 days of nightly dumps — after that it's gone everywhere
(`gone_from_backups_at`). **After any restore**, first copy `deletion_log` from the current database,
then delete again in the restored one every business and account logged after the backup was taken.

## Restoring one business
Restore the dump into a scratch database as above, then copy that business's rows across with
`business_id = '<id>'` filters (records, blueprints, automations, …), in the same order as the
isolation test's table list (`src/db/isolation.dbtest.ts`). Do it with two people looking, and only
for the business that asked.

## Real incident
1. Stop writes if data is being damaged: Vercel → set the deployment to maintenance or roll back.
2. PITR to just before the damage (whole project), **or** restore the affected business from the dump.
3. Tell affected businesses what was lost (time window) — see the incident section in `docs/go-live.md`.
