-- Which landing page a landing host's front page opens (offers.example.com → its offer), chosen by
-- the owner. Without a choice (or when the chosen page is gone): the only landing page, if there is one.
alter table public.booking_pages add column if not exists site_domain_front text
  check (site_domain_front is null or site_domain_front ~ '^lp_[a-z0-9_]{1,40}$');

drop function if exists public.site_for_host(text);
create function public.site_for_host(p_host text)
returns table (slug text, kind text, domain text, root boolean, landing_home text)
language sql stable security definer set search_path = '' as $$
  select b.slug,
         case
           when b.site_domain_landing <> '' and lower(p_host) = b.site_domain_landing || '.' || b.site_domain then 'landing'
           when b.site_domain_landing = '' and not b.site_domain_root then 'landing'
           else 'home'
         end,
         b.site_domain, b.site_domain_root,
         (select coalesce(
                   (select p->>'slug' from jsonb_array_elements(c.json->'site'->'pages') p where p->>'id' = b.site_domain_front limit 1),
                   case when jsonb_array_length(c.json->'site'->'pages') = 1 then c.json->'site'->'pages'->0->>'slug' end)
            from public.current_blueprints c
           where c.business_id = b.business_id and jsonb_typeof(c.json->'site'->'pages') = 'array')
  from public.booking_pages b
  where b.site_domain is not null
    and ((b.site_domain_landing <> '' and lower(p_host) = b.site_domain_landing || '.' || b.site_domain)
         or (b.site_domain_landing = '' and lower(p_host) = b.site_domain)
         or (b.site_domain_root and lower(p_host) in (b.site_domain, 'www.' || b.site_domain)))
  limit 1;
$$;
revoke execute on function public.site_for_host(text) from public;
grant execute on function public.site_for_host(text) to anon, authenticated, service_role;
