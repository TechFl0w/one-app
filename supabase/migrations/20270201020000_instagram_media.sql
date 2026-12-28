-- Instagram posts, Reels and stories of a connected account, with their latest stats
-- (instagram_manage_insights). Copied by the 5-minute social job; a story's final numbers also
-- arrive by the story_insights webhook when it expires (Meta keeps story stats for 24 hours only).
-- Server only (service role), like the other social tables.

create table public.instagram_media (
  id             uuid primary key default gen_random_uuid(),
  business_id    uuid not null references public.businesses (id) on delete cascade,
  connection_id  uuid not null references public.social_connections (id) on delete cascade,
  media_id       text not null,
  -- 'post', 'reel' or 'story'.
  kind           text not null check (kind in ('post', 'reel', 'story')),
  media_type     text,
  caption        text,
  permalink      text,
  thumbnail_url  text,
  posted_at      timestamptz,
  -- Metric name → number, as Meta named it (views, reach, likes, replies, …).
  metrics        jsonb not null default '{}',
  metrics_at     timestamptz,
  -- A story's numbers are final once it expired (webhook or the last read before it did).
  final          boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (connection_id, media_id)
);
create index instagram_media_business on public.instagram_media (business_id, posted_at desc);
alter table public.instagram_media enable row level security;
revoke all on public.instagram_media from anon, authenticated;
