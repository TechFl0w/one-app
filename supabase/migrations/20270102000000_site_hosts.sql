-- Custom domains: one row per served host (old landing addresses that forward stay in
-- booking_pages.site_domain_forwards, written only here too), routed only once the business proved it controls the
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
-- (site_domain_front and site_domain_forwards: through connect_site_domain / drop_site_forward.)

-- Same for the test flag (it lets the test API delete the business and captures its messages).
revoke update on public.businesses from authenticated;
grant update (name, ai_model) on public.businesses to authenticated;

-- Connects (or changes) the business's domain. p_hosts is what the server worked out from the
-- domain (src/engine/siteAddress.ts domainHosts); each must be the domain or a subdomain of it.
-- p_forwards: old landing addresses to keep forwarding (src/engine/siteAddress.ts forwardedHosts);
-- only hosts this business served (verified) or already forwarded are accepted, so nobody can
-- route someone else's host by calling it a forward. p_front: the landing page the landing
-- address's front page opens.
-- Returns the hosts this business stopped claiming or forwarding that no other business claims,
-- so the server can take them off the hosting project.
create function public.connect_site_domain(p_business_id uuid, p_domain text, p_landing text, p_root boolean, p_hosts jsonb,
                                           p_forwards text[] default '{}', p_front text default null)
returns setof text
language plpgsql security definer set search_path = '' as $$
declare
  h jsonb;
  f text;
  dropped text[];
  old_forwards text[];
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
  if p_front is not null and p_front !~ '^lp_[a-z0-9_]{1,40}$' then
    raise exception 'invalid front page' using errcode = '22023';
  end if;
  select site_domain_forwards into old_forwards from public.booking_pages where business_id = p_business_id;
  if not found then raise exception 'no booking page' using errcode = 'P0002'; end if;
  foreach f in array coalesce(p_forwards, '{}') loop
    if not (f = any (old_forwards)
            or exists (select 1 from public.site_hosts s where s.business_id = p_business_id and s.host = f and s.verified_at is not null)) then
      raise exception 'host % was never live for this business', f using errcode = '22023';
    end if;
  end loop;

  update public.booking_pages
     set site_domain = p_domain, site_domain_landing = p_landing, site_domain_root = p_root,
         site_domain_front = p_front,
         site_domain_forwards = array(select distinct x from unnest(coalesce(p_forwards, '{}')) x
                                       where x not in (select y->>'host' from jsonb_array_elements(p_hosts) y)),
         site_domain_status = 'pending', updated_at = now()
   where business_id = p_business_id;

  select coalesce(array_agg(host), '{}') into dropped from (
    select host from public.site_hosts where business_id = p_business_id
    union select unnest(old_forwards)
  ) o
   where host not in (select x->>'host' from jsonb_array_elements(p_hosts) x)
     and not (host = any (coalesce(p_forwards, '{}')));
  delete from public.site_hosts where business_id = p_business_id;
  insert into public.site_hosts (host, business_id, kind)
  select x->>'host', p_business_id, x->>'kind' from jsonb_array_elements(p_hosts) x;

  return query select d from unnest(dropped) d
   where not exists (select 1 from public.site_hosts s where s.host = d)
     and not exists (select 1 from public.booking_pages b where d = any (b.site_domain_forwards));
end;
$$;
revoke execute on function public.connect_site_domain(uuid, text, text, boolean, jsonb, text[], text) from public, anon;
grant execute on function public.connect_site_domain(uuid, text, text, boolean, jsonb, text[], text) to authenticated, service_role;

-- Removes the domain and its old forwarding addresses. Returns the hosts no other business
-- claims (to take off the hosting project).
create function public.disconnect_site_domain(p_business_id uuid)
returns setof text
language plpgsql security definer set search_path = '' as $$
declare
  dropped text[];
begin
  if not public.has_role(p_business_id, '{owner,admin}') then
    raise exception 'Only owners and admins can disconnect a domain' using errcode = '42501';
  end if;
  select coalesce(array_agg(host), '{}') into dropped from (
    select host from public.site_hosts where business_id = p_business_id
    union select unnest(site_domain_forwards) from public.booking_pages where business_id = p_business_id
  ) o;
  delete from public.site_hosts where business_id = p_business_id;
  update public.booking_pages set site_domain = null, site_domain_status = null, site_domain_forwards = '{}', updated_at = now()
   where business_id = p_business_id;
  return query select d from unnest(dropped) d
   where not exists (select 1 from public.site_hosts s where s.host = d)
     and not exists (select 1 from public.booking_pages b where d = any (b.site_domain_forwards));
end;
$$;
revoke execute on function public.disconnect_site_domain(uuid) from public, anon;
grant execute on function public.disconnect_site_domain(uuid) to authenticated, service_role;

-- Stops forwarding one old landing address. Returns it when no business uses it any more.
create function public.drop_site_forward(p_business_id uuid, p_host text)
returns setof text
language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_role(p_business_id, '{owner,admin}') then
    raise exception 'Only owners and admins can change the domain' using errcode = '42501';
  end if;
  update public.booking_pages set site_domain_forwards = array_remove(site_domain_forwards, lower(p_host)), updated_at = now()
   where business_id = p_business_id and lower(p_host) = any (site_domain_forwards);
  if not found then return; end if;
  return query select lower(p_host)
   where not exists (select 1 from public.site_hosts s where s.host = lower(p_host))
     and not exists (select 1 from public.booking_pages b where lower(p_host) = any (b.site_domain_forwards));
end;
$$;
revoke execute on function public.drop_site_forward(uuid, text) from public, anon;
grant execute on function public.drop_site_forward(uuid, text) to authenticated, service_role;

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

-- Which site a request's host belongs to. A verified host of the business using it now wins;
-- otherwise an old landing address of a business (src/proxy.ts): it forwards once the current
-- address is live (status verified) and shows the pages until then. A host has at most one site.
drop function if exists public.site_for_host(text);
create function public.site_for_host(p_host text)
returns table (slug text, kind text, domain text, root boolean, landing_home text, forward_to text)
language sql stable security definer set search_path = '' as $$
  select s.slug, s.kind, s.domain, s.root,
         (select coalesce(
                   (select p->>'slug' from jsonb_array_elements(c.json->'site'->'pages') p where p->>'id' = s.front limit 1),
                   case when jsonb_array_length(c.json->'site'->'pages') = 1 then c.json->'site'->'pages'->0->>'slug' end)
            from public.current_blueprints c
           where c.business_id = s.business_id and jsonb_typeof(c.json->'site'->'pages') = 'array'),
         s.forward_to
    from (
      select b.business_id, b.slug, h.kind, b.site_domain as domain, b.site_domain_root as root, b.site_domain_front as front,
             null::text as forward_to, 0 as rank
        from public.site_hosts h
        join public.booking_pages b on b.business_id = h.business_id
       where h.host = lower(p_host) and h.verified_at is not null and b.site_domain is not null
      union all
      select b.business_id, b.slug, case when b.site_domain_status = 'verified' then 'forward' else 'landing' end,
             b.site_domain, b.site_domain_root, b.site_domain_front,
             case when b.site_domain_landing <> '' then b.site_domain_landing || '.' || b.site_domain else b.site_domain end, 1
        from public.booking_pages b
       where b.site_domain is not null and lower(p_host) = any (b.site_domain_forwards)
    ) s
   order by s.rank
   limit 1;
$$;
revoke execute on function public.site_for_host(text) from public;
grant execute on function public.site_for_host(text) to anon, authenticated, service_role;
