-- Control center overview: AI use summed in the database (a month of turns is too many rows to
-- send to the page). Service role only: the control center reads every business.
create function public.control_ai_daily(p_since timestamptz)
returns table (day date, business_id uuid, model text, customer boolean, turns bigint, requests bigint, input_tokens bigint, output_tokens bigint, cache_read_tokens bigint, cache_write_tokens bigint, cost_usd numeric)
language sql stable security definer set search_path = '' as $$
  select (u.created_at at time zone 'UTC')::date, u.business_id, u.model, u.user_id is null, count(*), sum(u.requests), sum(u.input_tokens), sum(u.output_tokens), sum(u.cache_read_tokens), sum(u.cache_write_tokens), sum(u.cost_usd)
  from public.ai_usage u
  where u.created_at >= p_since
  group by 1, 2, 3, 4;
$$;

-- Spend per business per calendar month (UTC), all time: what each business has left of its allowance.
create function public.control_ai_monthly()
returns table (business_id uuid, month date, cost_usd numeric)
language sql stable security definer set search_path = '' as $$
  select u.business_id, date_trunc('month', u.created_at at time zone 'UTC')::date, sum(u.cost_usd)
  from public.ai_usage u
  group by 1, 2;
$$;

revoke execute on function public.control_ai_daily(timestamptz), public.control_ai_monthly() from public, anon, authenticated;
grant execute on function public.control_ai_daily(timestamptz), public.control_ai_monthly() to service_role;
