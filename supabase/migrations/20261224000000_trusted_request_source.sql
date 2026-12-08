-- x-one-source is a request header, and anyone with a user token can send any header. Only server
-- code on the service role may label writes as automation ('system': no automations, audited as
-- the system), generated functions or MCP. A user's own token may say 'ai' (the assistant acting
-- for them) or 'import' (they can skip automations through the import screen anyway).
-- PostgREST runs each request as `set local role <jwt role>`; the role setting survives into
-- security-definer triggers, unlike current_user.
create or replace function public.request_source()
returns text language sql stable set search_path = ''
as $$
  select case
    when src in ('ai', 'import') then src
    when coalesce(current_setting('role', true), 'none') in ('authenticated', 'anon') then 'ui'
    when src = 'automation' then 'system'
    when src in ('mcp', 'function') then src
    else 'ui' end
  from (select coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-one-source', 'ui') as src) h;
$$;

-- Chain depth only means something for generated-function writes, which come from the server.
create or replace function public.request_depth()
returns int language sql stable set search_path = ''
as $$
  select case
    when coalesce(current_setting('role', true), 'none') in ('authenticated', 'anon') then 0
    when coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-one-depth', '') ~ '^[0-9]$'
      then (current_setting('request.headers', true)::json ->> 'x-one-depth')::int
    else 0 end;
$$;
