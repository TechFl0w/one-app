-- AI spend by people who aren't signed in (the demo assistant, onboarding's template picking),
-- per day and per visitor (a hashed address, never the address itself). Server only: the app
-- checks it before each call so a busy day or one visitor can't run up the bill.
create table public.public_ai_usage (
  day       date not null,
  visitor   text not null,
  kind      text not null check (kind in ('demo', 'pick')),
  cost_usd  numeric(12, 6) not null default 0,
  calls     int not null default 0,
  primary key (day, visitor, kind)
);
alter table public.public_ai_usage enable row level security;
revoke all on public.public_ai_usage from anon, authenticated;

-- Adds one call's cost (concurrent calls add up correctly).
create or replace function public.add_public_ai_usage(p_day date, p_visitor text, p_kind text, p_cost numeric)
returns void language sql security definer set search_path = ''
as $$
  insert into public.public_ai_usage (day, visitor, kind, cost_usd, calls) values (p_day, p_visitor, p_kind, greatest(p_cost, 0), 1)
  on conflict (day, visitor, kind) do update
    set cost_usd = public.public_ai_usage.cost_usd + excluded.cost_usd, calls = public.public_ai_usage.calls + 1;
$$;
revoke execute on function public.add_public_ai_usage(date, text, text, numeric) from public, anon, authenticated;
grant execute on function public.add_public_ai_usage(date, text, text, numeric) to service_role;
