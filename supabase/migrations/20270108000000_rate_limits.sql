-- Launch plan item 26: abuse limits. A fixed-window counter per business and key (e.g.
-- "booking:ip:<hash>", "mcp", "email:day"). Called by server code with the service role
-- (tenantDb); returns whether this hit is within the limit. Old windows are swept as it goes.

create table public.rate_limits (
  business_id  uuid not null references public.businesses (id) on delete cascade,
  key          text not null,
  window_start timestamptz not null,
  hits         int not null default 0,
  primary key (business_id, key, window_start)
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from public, anon, authenticated;
grant all on public.rate_limits to service_role;

create function public.hit_rate_limit(p_business_id uuid, p_key text, p_limit int, p_window_seconds int)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  n int;
begin
  if p_limit < 1 or p_window_seconds < 1 or length(p_key) > 200 then
    raise exception 'bad rate limit' using errcode = '22023';
  end if;
  insert into public.rate_limits as r (business_id, key, window_start, hits)
    values (p_business_id, p_key, w, 1)
    on conflict (business_id, key, window_start) do update set hits = r.hits + 1
    returning hits into n;
  -- Now and then, forget windows older than two days.
  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '2 days';
  end if;
  return n <= p_limit;
end;
$$;
revoke execute on function public.hit_rate_limit(uuid, text, int, int) from public, anon, authenticated;
grant execute on function public.hit_rate_limit(uuid, text, int, int) to service_role;
