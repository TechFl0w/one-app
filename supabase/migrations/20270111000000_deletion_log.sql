-- Launch plan item 36: what was deleted and when, so we can show it was done and re-apply it after
-- restoring a backup taken before the deletion (docs/backups.md). Ids only, no personal data.
-- Server-only; kept when the business itself is gone (no foreign key).
create table public.deletion_log (
  id               bigint generated always as identity primary key,
  kind             text not null check (kind in ('business', 'account')),
  subject_id       text not null check (length(subject_id) between 1 and 100),
  deleted_at       timestamptz not null default now(),
  -- Backups older than this no longer hold it (backup retention: docs/backups.md).
  gone_from_backups_at timestamptz not null default now() + interval '35 days',
  details          jsonb not null default '{}'::jsonb
);
create index deletion_log_subject_idx on public.deletion_log (subject_id);
alter table public.deletion_log enable row level security;
revoke all on public.deletion_log from public, anon, authenticated;
grant all on public.deletion_log to service_role;

-- Written through this function so a business-scoped server client can record its own deletion.
create function public.log_business_deletion(p_business_id uuid, p_details jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.deletion_log (kind, subject_id, details) values ('business', p_business_id::text, coalesce(p_details, '{}'::jsonb));
$$;
revoke execute on function public.log_business_deletion(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.log_business_deletion(uuid, jsonb) to service_role;
