-- Bug fix requests for the control center: problems owners ran into (their chats with the assistant,
-- problems the assistant filed itself, failed automations and server code), sorted by Claude Code
-- into real bugs, feature requests, template ideas and noise, with the fix PR when there is one.
-- Platform-wide, server only (service role), like platform_learnings.
create table public.platform_bug_reports (
  id            uuid primary key default gen_random_uuid(),
  -- Where it came from, and a key so the same message or error is never filed twice.
  source        text not null check (source in ('chat', 'assistant', 'automation', 'function', 'undo')),
  source_key    text not null unique check (length(source_key) between 1 and 300),
  business_id   uuid references public.businesses (id) on delete set null,
  business_name text check (business_name is null or length(business_name) <= 200),
  title         text not null check (length(title) between 1 and 200),
  -- The owner's own words (or the error), and what the assistant answered / what was going on.
  detail        text not null check (length(detail) between 1 and 4000),
  context       text check (context is null or length(context) <= 4000),
  occurred_at   timestamptz not null,
  -- Triage (Claude Code): new until it has looked.
  status        text not null default 'new' check (status in ('new', 'bug', 'feature', 'template', 'noise', 'fixed', 'duplicate')),
  severity      text check (severity is null or severity in ('high', 'medium', 'low')),
  reason        text check (reason is null or length(reason) <= 2000),
  duplicate_of  uuid references public.platform_bug_reports (id) on delete set null,
  triaged_at    timestamptz,
  -- The fix: queued (a super admin asked, or it's a clear bug) → working → pr (a PR into staging) or failed.
  fix_status    text not null default 'none' check (fix_status in ('none', 'queued', 'working', 'pr', 'failed', 'skipped')),
  fix_note      text check (fix_note is null or length(fix_note) <= 2000),
  pr_url        text check (pr_url is null or pr_url ~ '^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/pull/[0-9]+$'),
  -- A super admin's own call overrides the triage (not a bug, reopen).
  decided_by    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index platform_bug_reports_status_idx on public.platform_bug_reports (status, occurred_at desc);
alter table public.platform_bug_reports enable row level security;
revoke all on public.platform_bug_reports from public, anon, authenticated;
grant all on public.platform_bug_reports to service_role;
