-- Where each website lead and booking came from: the ad's click id and the link's campaign tags,
-- and whether its event reached Meta and TikTok (sent from the server, engine/adEvents.ts). One row
-- per lead or booking record that came from a tagged link or an ad; written by the server only.
-- The user agent is kept only when the event may go to the ad platforms (the visitor said yes, or
-- the owner turned the question off), for a booking whose deposit is paid later.
create table public.ad_sources (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  table_id     text not null check (table_id ~ '^tbl_[a-z0-9_]{1,60}$'),
  record_id    uuid not null references public.records (id) on delete cascade,
  kind         text not null check (kind in ('lead', 'booking')),
  event_id     text not null check (event_id ~ '^[A-Za-z0-9-]{8,64}$'),
  page_id      text,
  page_url     text check (length(page_url) <= 1000),
  utm_source   text check (length(utm_source) <= 100),
  utm_medium   text check (length(utm_medium) <= 100),
  utm_campaign text check (length(utm_campaign) <= 100),
  gclid        text check (length(gclid) <= 500),
  gbraid       text check (length(gbraid) <= 500),
  wbraid       text check (length(wbraid) <= 500),
  fbclid       text check (length(fbclid) <= 500),
  ttclid       text check (length(ttclid) <= 500),
  fbp          text check (length(fbp) <= 100),
  fbc          text check (length(fbc) <= 600),
  ttp          text check (length(ttp) <= 100),
  clicked_at   timestamptz,
  consent      boolean not null default false,
  user_agent   text check (length(user_agent) <= 500),
  -- Per platform: { ok, at, status?, error? } once sent, or { skipped: why }.
  sent         jsonb not null default '{}'::jsonb check (jsonb_typeof(sent) = 'object'),
  created_at   timestamptz not null default now(),
  unique (business_id, event_id)
);
create index ad_sources_record_idx on public.ad_sources (business_id, record_id);
create index ad_sources_created_idx on public.ad_sources (business_id, created_at desc);

alter table public.ad_sources enable row level security;
create policy "owners and admins read ad sources" on public.ad_sources
  for select to authenticated using (public.has_role(business_id, '{owner,admin}'));
