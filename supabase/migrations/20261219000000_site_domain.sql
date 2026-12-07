-- The owner's own domain for the website and landing pages: the website on example.com / www
-- (unless site_domain_root is off because their site lives elsewhere), landing pages on
-- <site_domain_landing>.example.com/<page>. Kept with the booking page, whose slug names the site.
alter table public.booking_pages
  add column site_domain text unique check (site_domain is null or site_domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  add column site_domain_landing text not null default 'go' check (site_domain_landing ~ '^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$' and site_domain_landing <> 'www'),
  add column site_domain_root boolean not null default true,
  add column site_domain_status text check (site_domain_status is null or site_domain_status in ('pending', 'verified'));

-- Which site a request's host belongs to (the app's proxy asks before it serves a custom domain).
-- Only reveals the public site slug, which is in the site's own links anyway.
create function public.site_for_host(p_host text)
returns table (slug text, kind text, domain text, root boolean)
language sql stable security definer set search_path = '' as $$
  select b.slug,
         case when lower(p_host) = b.site_domain_landing || '.' || b.site_domain then 'landing' else 'home' end,
         b.site_domain, b.site_domain_root
  from public.booking_pages b
  where b.site_domain is not null
    and (lower(p_host) = b.site_domain_landing || '.' || b.site_domain
         or (b.site_domain_root and lower(p_host) in (b.site_domain, 'www.' || b.site_domain)))
  limit 1;
$$;
revoke execute on function public.site_for_host(text) from public;
grant execute on function public.site_for_host(text) to anon, authenticated, service_role;
