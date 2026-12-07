-- Visits and leads per website page per day ('home' or a landing page id), so owners see which
-- post or ad brings people in. Counted by the server (service role) only.
create table public.site_page_stats (
  business_id uuid not null references public.businesses (id) on delete cascade,
  page_id     text not null check (page_id = 'home' or page_id ~ '^lp_[a-z0-9_]{1,40}$'),
  day         date not null,
  views       integer not null default 0,
  leads       integer not null default 0,
  primary key (business_id, page_id, day)
);
alter table public.site_page_stats enable row level security;
create policy "owners and admins read site stats" on public.site_page_stats
  for select to authenticated using (public.has_role(business_id, '{owner,admin}'));

create function public.count_site_event(p_business uuid, p_page text, p_kind text)
returns void language sql security definer set search_path = '' as $$
  insert into public.site_page_stats (business_id, page_id, day, views, leads)
  values (p_business, p_page, (now() at time zone 'utc')::date, (p_kind = 'view')::int, (p_kind = 'lead')::int)
  on conflict (business_id, page_id, day) do update
    set views = public.site_page_stats.views + excluded.views,
        leads = public.site_page_stats.leads + excluded.leads;
$$;
revoke execute on function public.count_site_event(uuid, text, text) from public, anon, authenticated;
grant execute on function public.count_site_event(uuid, text, text) to service_role;
