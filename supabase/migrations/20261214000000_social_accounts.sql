-- Social accounts: the owner signs in once to Google Business Profile, Instagram, Facebook,
-- TikTok or LinkedIn, then posts and reads stats from the app. Tokens are server-only.
create table public.social_accounts (
  id                 uuid primary key default gen_random_uuid(),
  business_id        uuid not null references public.businesses (id) on delete cascade,
  provider           text not null check (provider in ('google', 'facebook', 'instagram', 'tiktok', 'linkedin')),
  -- The network's id: a Page id, an Instagram user id, "accounts/1/locations/2", "urn:li:organization:9"…
  external_id        text not null,
  name               text not null,
  handle             text,
  picture_url        text,
  url                text,
  access_token       text not null,
  refresh_token      text,
  expires_at         timestamptz,
  refresh_expires_at timestamptz,
  meta               jsonb not null default '{}',
  status             text not null default 'ok' check (status in ('ok', 'error')),
  last_error         text,
  connected_by       text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (business_id, provider, external_id)
);
alter table public.social_accounts enable row level security;
revoke all on public.social_accounts from anon, authenticated;

-- Posts written in the app, and how each network took them.
create table public.social_posts (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  text         text not null default '',
  link         text,
  -- [{path, mime, name}] in the record-files bucket (the business's own folder).
  media        jsonb not null default '[]',
  account_ids  uuid[] not null,
  scheduled_at timestamptz,
  status       text not null default 'scheduled' check (status in ('scheduled', 'publishing', 'done', 'partly', 'failed', 'cancelled')),
  -- {account id: {status: done|processing|failed, id, url, ref, error, note, at}}
  results      jsonb not null default '{}',
  created_by   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index social_posts_business on public.social_posts (business_id, created_at desc);
create index social_posts_due on public.social_posts (status, scheduled_at) where status in ('scheduled', 'publishing');
alter table public.social_posts enable row level security;
revoke all on public.social_posts from anon, authenticated;

-- A daily snapshot of each account's numbers, so followers can be compared over time.
create table public.social_stats (
  account_id  uuid not null references public.social_accounts (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  day         date not null,
  followers   int,
  metrics     jsonb not null default '[]',
  note        text,
  fetched_at  timestamptz not null default now(),
  primary key (account_id, day)
);
alter table public.social_stats enable row level security;
revoke all on public.social_stats from anon, authenticated;
