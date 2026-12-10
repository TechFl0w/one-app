-- Launch plan item 25: what /api/health reports. Each cron job stamps a heartbeat when it finishes
-- (so a stalled job shows as lag), and the database says which migration it's at (so an app
-- deployed ahead of its migrations shows). Server-only.

create table public.system_heartbeats (
  name    text primary key,
  at      timestamptz not null,
  details jsonb
);
alter table public.system_heartbeats enable row level security;
revoke all on public.system_heartbeats from public, anon, authenticated;
grant all on public.system_heartbeats to service_role;

-- The newest migration applied by the Supabase CLI (null where the CLI didn't apply them, e.g. tests).
create function public.schema_version()
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  v text;
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then return null; end if;
  execute 'select max(version) from supabase_migrations.schema_migrations' into v;
  return v;
end;
$$;
revoke execute on function public.schema_version() from public, anon, authenticated;
grant execute on function public.schema_version() to service_role;
