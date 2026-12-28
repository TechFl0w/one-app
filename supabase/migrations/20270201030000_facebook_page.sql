-- Facebook Pages join social_connections (Tailor Waves Meta app, Facebook Login for Business with
-- the Pages configuration). The Page's own token goes in Vault through set_social_token.
alter table public.social_connections drop constraint social_connections_platform_check;
alter table public.social_connections add constraint social_connections_platform_check check (platform in ('youtube', 'instagram', 'facebook'));

-- A connected Page's latest posts with their counts and stats (views, viewers, reactions, clicks,
-- comments, shares). Copied by the 5-minute social job. Server only (service role).
create table public.facebook_posts (
  id             uuid primary key default gen_random_uuid(),
  business_id    uuid not null references public.businesses (id) on delete cascade,
  connection_id  uuid not null references public.social_connections (id) on delete cascade,
  post_id        text not null,
  message        text,
  permalink      text,
  picture_url    text,
  posted_at      timestamptz,
  -- Short metric name → number (views, viewers, reactions, clicks, comments, shares).
  metrics        jsonb not null default '{}',
  metrics_at     timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (connection_id, post_id)
);
create index facebook_posts_business on public.facebook_posts (business_id, posted_at desc);
alter table public.facebook_posts enable row level security;
revoke all on public.facebook_posts from anon, authenticated;
