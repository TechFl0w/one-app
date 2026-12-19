-- Super admins: the people who run Tailor Waves itself (control center and platform-level settings).
-- PLATFORM_ADMIN_EMAILS still works; this table lets a super admin be added without a redeploy.
-- Server-only: read with the service key, never by shop owners.
create table public.platform_admins (
  user_id   text primary key check (length(user_id) between 1 and 100),
  email     text check (email is null or length(email) <= 320),
  note      text check (note is null or length(note) <= 200),
  added_at  timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from public, anon, authenticated;
grant all on public.platform_admins to service_role;
