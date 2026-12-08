-- Custom domains: one row per served host, routed only once the business proved it controls the
-- domain (a TXT record `_one-verify.<domain>` holding its token, checked by the server).
--
-- Before this, site_for_host matched several booking_pages rows with `limit 1` and ignored the status,
-- so a business could connect www./go. of someone else's domain and receive its traffic; and the
-- first business to type a domain kept it, even one it doesn't own.

-- The token a business puts in its TXT record. Never written by owners (see the column grants below).
alter table public.booking_pages
  add column site_domain_token text not null default replace(gen_random_uuid()::text, '-', '');

-- Several businesses may *claim* the same domain; only the one that verifies it is routed.
alter table public.booking_pages drop constraint if exists booking_pages_site_domain_key;

create table public.site_hosts (
  host        text not null check (host ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  business_id uuid not null references public.businesses (id) on delete cascade,
  kind        text not null check (kind in ('home', 'landing')),
  verified_at timestamptz,
  primary key (host, business_id)
);
-- At most one business serves a host.
create unique index site_hosts_verified_host on public.site_hosts (host) where verified_at is not null;
alter table public.site_hosts enable row level security;
revoke all on public.site_hosts from public, anon, authenticated;
grant all on public.site_hosts to service_role;

-- Owners keep editing their booking page, but the slug and domain columns are written only
-- through the functions below (or the service role). Owners can't mark a domain verified,
-- point it at someone else's host, or swap their verification token.
revoke insert, update on public.booking_pages from authenticated;
grant insert (business_id, slug, enabled, intro) on public.booking_pages to authenticated;
grant update (enabled, intro, updated_at) on public.booking_pages to authenticated;

-- Same for the test flag (it lets the test API delete the business and captures its messages).
revoke update on public.businesses from authenticated;
grant update (name, ai_model) on public.businesses to authenticated;

-- Connects (or changes) the business's domain. p_hosts is what the server worked out from the
-- domain (src/engine/siteAddress.ts domainHosts); each must be the domain or a subdomain of it.
-- Returns the hosts this business stopped claiming that no other business claims, so the server
-- can take them off the hosting project.
create function public.connect_site_domain(p_business_id uuid, p_domain text, p_landing text, p_root boolean, p_hosts jsonb)
returns setof text
language plpgsql security definer set search_path = '' as $$
declare
  h jsonb;
  dropped text[];
begin
  if not public.has_role(p_business_id, '{owner,admin}') then
    raise exception 'Only owners and admins can connect a domain' using errcode = '42501';
  end if;
  if jsonb_typeof(p_hosts) <> 'array' or jsonb_array_length(p_hosts) = 0 or jsonb_array_length(p_hosts) > 4 then
    raise exception 'invalid hosts' using errcode = '22023';
  end if;
  for h in select * from jsonb_array_elements(p_hosts) loop
    if not (h->>'host' = p_domain or (h->>'host') like '%.' || p_domain) then
      raise exception 'host % is not on %', h->>'host', p_domain using errcode = '22023';
    end if;
  end loop;

  update public.booking_pages
     set site_domain = p_domain, site_domain_landing = p_landing, site_domain_root = p_root,
         site_domain_status = 'pending', updated_at = now()
   where business_id = p_business_id;
  if not found then raise exception 'no booking page' using errcode = 'P0002'; end if;

  select coalesce(array_agg(host), '{}') into dropped from public.site_hosts
   where business_id = p_business_id
     and host not in (select x->>'host' from jsonb_array_elements(p_hosts) x);
  delete from public.site_hosts where business_id = p_business_id;
  insert into public.site_hosts (host, business_id, kind)
  select x->>'host', p_business_id, x->>'kind' from jsonb_array_elements(p_hosts) x;

  return query select d from unnest(dropped) d
   where not exists (select 1 from public.site_hosts s where s.host = d);
end;
$$;
revoke execute on function public.connect_site_domain(uuid, text, text, boolean, jsonb) from public, anon;
grant execute on function public.connect_site_domain(uuid, text, text, boolean, jsonb) to authenticated, service_role;

-- Removes the domain. Returns the hosts no other business claims (to take off the hosting project).
create function public.disconnect_site_domain(p_business_id uuid)
returns setof text
language plpgsql security definer set search_path = '' as $$
declare
  dropped text[];
begin
  if not public.has_role(p_business_id, '{owner,admin}') then
    raise exception 'Only owners and admins can disconnect a domain' using errcode = '42501';
  end if;
  select coalesce(array_agg(host), '{}') into dropped from public.site_hosts where business_id = p_business_id;
  delete from public.site_hosts where business_id = p_business_id;
  update public.booking_pages set site_domain = null, site_domain_status = null, updated_at = now()
   where business_id = p_business_id;
  return query select d from unnest(dropped) d
   where not exists (select 1 from public.site_hosts s where s.host = d);
end;
$$;
revoke execute on function public.disconnect_site_domain(uuid) from public, anon;
grant execute on function public.disconnect_site_domain(uuid) to authenticated, service_role;

-- The server calls this after it found the business's token in the domain's TXT record.
-- Fails (unique violation) when another business already serves one of the hosts.
create function public.verify_site_domain(p_business_id uuid)
returns void
language sql security definer set search_path = '' as $$
  update public.site_hosts set verified_at = now() where business_id = p_business_id and verified_at is null;
$$;
revoke execute on function public.verify_site_domain(uuid) from public, anon, authenticated;
grant execute on function public.verify_site_domain(uuid) to service_role;

-- Domains already live keep working: their hosts are recorded as verified (Vercel had verified them
-- and their DNS points here). Where two rows would serve the same host, neither is verified.
insert into public.site_hosts (host, business_id, kind, verified_at)
select h.host, b.business_id, h.kind, case when b.site_domain_status = 'verified' then now() end
  from public.booking_pages b
  cross join lateral (
    select b.site_domain_landing || '.' || b.site_domain as host, 'landing' as kind where b.site_domain_landing <> ''
    union all select b.site_domain, 'landing' where b.site_domain_landing = '' and not b.site_domain_root
    union all select b.site_domain, 'home' where b.site_domain_root
    -- www only on a registered domain, as domainHosts() does (vanchiro.com, vanchiro.co.uk)
    union all select 'www.' || b.site_domain, 'home' where b.site_domain_root
      and (b.site_domain ~ '^[^.]+\.[^.]+$' or b.site_domain ~ '^[^.]+\.(co|com|org|net|ac|gov|ltd|plc|me|edu)\.[a-z]{2}$')
  ) h
 where b.site_domain is not null
on conflict do nothing;
update public.site_hosts s set verified_at = null
 where verified_at is not null
   and exists (select 1 from public.site_hosts o where o.host = s.host and o.business_id <> s.business_id);

-- Which site a request's host belongs to. Only verified hosts are served, and a host has at most one.
drop function if exists public.site_for_host(text);
create function public.site_for_host(p_host text)
returns table (slug text, kind text, domain text, root boolean, landing_home text)
language sql stable security definer set search_path = '' as $$
  select b.slug, h.kind, b.site_domain, b.site_domain_root,
         (select case when jsonb_array_length(c.json->'site'->'pages') = 1 then c.json->'site'->'pages'->0->>'slug' end
            from public.current_blueprints c
           where c.business_id = b.business_id and jsonb_typeof(c.json->'site'->'pages') = 'array')
    from public.site_hosts h
    join public.booking_pages b on b.business_id = h.business_id
   where h.host = lower(p_host) and h.verified_at is not null and b.site_domain is not null;
$$;
revoke execute on function public.site_for_host(text) from public;
grant execute on function public.site_for_host(text) to anon, authenticated, service_role;
