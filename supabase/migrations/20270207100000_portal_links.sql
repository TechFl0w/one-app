-- Customer portal: one private link per customer record (/c/<token>). Written so it can run twice.
create table if not exists public.portal_links (
  token          text primary key check (length(token) >= 24),
  business_id    uuid not null references public.businesses (id) on delete cascade,
  table_id       text not null,
  record_id      uuid not null,
  created_at     timestamptz not null default now(),
  last_viewed_at timestamptz,
  unique (business_id, table_id, record_id)
);
alter table public.portal_links enable row level security;
drop policy if exists "members read their portal links" on public.portal_links;
create policy "members read their portal links" on public.portal_links
  for select to authenticated using (public.is_member(business_id));
-- Made, replaced and read for customers by the server only (service role).
revoke insert, update, delete on public.portal_links from anon, authenticated;
