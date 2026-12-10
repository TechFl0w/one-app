-- What visitors do on the website and landing pages: clicks per page per day, by kind (booking,
-- call, email, text, directions, social, other link, on-page jump, the page's own events) and the
-- text they clicked ("Book with Jane", "Quiz started"). Counted once per visitor session per
-- button (the browser dedupes); written only by the server.
create table public.site_page_clicks (
  business_id uuid not null references public.businesses (id) on delete cascade,
  page_id     text not null check (page_id = 'home' or page_id = 'book' or page_id ~ '^lp_[a-z0-9_]{1,40}$'),
  day         date not null,
  kind        text not null check (kind in ('book', 'call', 'email', 'text', 'directions', 'social', 'outbound', 'section', 'event')),
  label       text not null check (length(label) between 1 and 80),
  clicks      integer not null default 0,
  primary key (business_id, page_id, day, kind, label)
);
alter table public.site_page_clicks enable row level security;
create policy "owners and admins read site clicks" on public.site_page_clicks
  for select to authenticated using (public.has_role(business_id, '{owner,admin}'));

-- One click. A page keeps at most 100 different labels a day; more land under "Other".
create function public.count_site_click(p_business uuid, p_page text, p_kind text, p_label text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d date := (now() at time zone 'utc')::date;
  l text := left(btrim(regexp_replace(coalesce(p_label, ''), '\s+', ' ', 'g')), 80);
begin
  if l = '' then l := 'Other'; end if;
  if not exists (select 1 from public.site_page_clicks where business_id = p_business and page_id = p_page and day = d and kind = p_kind and label = l)
     and (select count(*) from public.site_page_clicks where business_id = p_business and page_id = p_page and day = d) >= 100 then
    l := 'Other';
  end if;
  insert into public.site_page_clicks (business_id, page_id, day, kind, label, clicks)
  values (p_business, p_page, d, p_kind, l, 1)
  on conflict (business_id, page_id, day, kind, label) do update set clicks = public.site_page_clicks.clicks + 1;
end;
$$;
revoke execute on function public.count_site_click(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.count_site_click(uuid, text, text, text) to service_role;
