-- Old landing addresses keep working after the landing address changes (headaches.example.com →
-- go.example.com): while the new one isn't live yet they still show the pages; once it is, they
-- forward each visit to the same page there, so ads and printed links never break.
alter table public.booking_pages add column if not exists site_domain_forwards text[] not null default '{}'
  check (cardinality(site_domain_forwards) <= 10);
create index if not exists booking_pages_site_domain_forwards_idx on public.booking_pages using gin (site_domain_forwards);

drop function if exists public.site_for_host(text);
create function public.site_for_host(p_host text)
returns table (slug text, kind text, domain text, root boolean, landing_home text, forward_to text)
language sql stable security definer set search_path = '' as $$
  select s.slug, s.kind, s.domain, s.root, s.landing_home, s.forward_to
  from (
    select b.slug,
           case
             when cur.hit then
               case
                 when b.site_domain_landing <> '' and lower(p_host) = b.site_domain_landing || '.' || b.site_domain then 'landing'
                 when b.site_domain_landing = '' and not b.site_domain_root then 'landing'
                 else 'home'
               end
             when b.site_domain_status = 'verified' then 'forward'
             else 'landing'
           end as kind,
           b.site_domain as domain, b.site_domain_root as root,
           (select coalesce(
                     (select p->>'slug' from jsonb_array_elements(c.json->'site'->'pages') p where p->>'id' = b.site_domain_front limit 1),
                     case when jsonb_array_length(c.json->'site'->'pages') = 1 then c.json->'site'->'pages'->0->>'slug' end)
              from public.current_blueprints c
             where c.business_id = b.business_id and jsonb_typeof(c.json->'site'->'pages') = 'array') as landing_home,
           case when b.site_domain_landing <> '' then b.site_domain_landing || '.' || b.site_domain else b.site_domain end as forward_to,
           cur.hit
    from public.booking_pages b
    cross join lateral (select ((b.site_domain_landing <> '' and lower(p_host) = b.site_domain_landing || '.' || b.site_domain)
                                or (b.site_domain_landing = '' and lower(p_host) = b.site_domain)
                                or (b.site_domain_root and lower(p_host) in (b.site_domain, 'www.' || b.site_domain))) as hit) cur
    where b.site_domain is not null
      and (cur.hit or lower(p_host) = any (b.site_domain_forwards))
  ) s
  -- A business using the address now wins over one that used to.
  order by s.hit desc
  limit 1;
$$;
revoke execute on function public.site_for_host(text) from public;
grant execute on function public.site_for_host(text) to anon, authenticated, service_role;
