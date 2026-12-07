-- Landing pages can live on the connected domain itself (site_domain_landing = ''): e.g.
-- offers.example.com/<page> when the main website lives elsewhere, or example.com/<page> next to it.
alter table public.booking_pages drop constraint if exists booking_pages_site_domain_landing_check;
alter table public.booking_pages add constraint booking_pages_site_domain_landing_check
  check (site_domain_landing = '' or (site_domain_landing ~ '^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$' and site_domain_landing <> 'www'));

create or replace function public.site_for_host(p_host text)
returns table (slug text, kind text, domain text, root boolean)
language sql stable security definer set search_path = '' as $$
  select b.slug,
         case
           when b.site_domain_landing <> '' and lower(p_host) = b.site_domain_landing || '.' || b.site_domain then 'landing'
           when b.site_domain_landing = '' and not b.site_domain_root then 'landing'
           else 'home'
         end,
         b.site_domain, b.site_domain_root
  from public.booking_pages b
  where b.site_domain is not null
    and ((b.site_domain_landing <> '' and lower(p_host) = b.site_domain_landing || '.' || b.site_domain)
         or (b.site_domain_landing = '' and lower(p_host) = b.site_domain)
         or (b.site_domain_root and lower(p_host) in (b.site_domain, 'www.' || b.site_domain)))
  limit 1;
$$;
revoke execute on function public.site_for_host(text) from public;
grant execute on function public.site_for_host(text) to anon, authenticated, service_role;
