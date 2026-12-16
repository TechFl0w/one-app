-- AI spend tracking. A request can be answered by a fallback model when the asked model declines;
-- cost_usd already counts that attempt at the fallback model's prices, and this column says how
-- many of the turn's requests it happened to.
alter table public.ai_usage add column fallback_requests int not null default 0 check (fallback_requests >= 0);

-- For platform-wide sums by date (the control center reads every business at once).
create index ai_usage_created_idx on public.ai_usage (created_at);

-- AI spend per business, model and kind of turn (owner or customer) from p_since up to p_until,
-- for the control center. Sums only, never a conversation; server only (service role).
create function public.platform_ai_spend(p_since timestamptz, p_until timestamptz)
returns table (
  business_id uuid, model text, customer boolean, turns bigint, requests bigint, fallback_requests bigint,
  input_tokens bigint, output_tokens bigint, cache_read_tokens bigint, cache_write_tokens bigint, cost_usd numeric
)
language sql stable security definer set search_path = ''
as $$
  select u.business_id, u.model, u.user_id is null, count(*), sum(u.requests), sum(u.fallback_requests),
         sum(u.input_tokens), sum(u.output_tokens), sum(u.cache_read_tokens), sum(u.cache_write_tokens), sum(u.cost_usd)
  from public.ai_usage u
  where u.created_at >= p_since and u.created_at < p_until
  group by u.business_id, u.model, u.user_id is null
$$;
revoke all on function public.platform_ai_spend(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.platform_ai_spend(timestamptz, timestamptz) to service_role;
