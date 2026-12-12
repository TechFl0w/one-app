-- Social accounts for creators, YouTube first (Instagram, Facebook and TikTok later): connect a
-- channel, post videos, read and answer comments, keep daily stats. Server only (service role),
-- like the other connections; members see it through the app after a role check.
-- The refresh token is kept in Vault (encrypted at rest); the short-lived access token stays here.

create table public.social_connections (
  id                 uuid primary key default gen_random_uuid(),
  business_id        uuid not null references public.businesses (id) on delete cascade,
  platform           text not null check (platform in ('youtube')),
  -- The channel (or account) on the platform.
  account_id         text not null,
  account_name       text,
  account_handle     text,
  account_email      text,
  -- Platform details we need often (YouTube: the uploads playlist).
  details            jsonb not null default '{}',
  token_vault_id     uuid,
  access_token       text,
  expires_at         timestamptz,
  status             text not null default 'ok' check (status in ('ok', 'error')),
  last_error         text,
  comments_synced_at timestamptz,
  stats_synced_at    timestamptz,
  last_sync_error    text,
  connected_by       text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  -- One account per platform per business: connecting another channel replaces it.
  unique (business_id, platform)
);
alter table public.social_connections enable row level security;
revoke all on public.social_connections from anon, authenticated;

-- Videos waiting to go up, going up (resumable upload, a chunk at a time) and done.
create table public.social_posts (
  id             uuid primary key default gen_random_uuid(),
  business_id    uuid not null references public.businesses (id) on delete cascade,
  connection_id  uuid not null references public.social_connections (id) on delete cascade,
  platform       text not null check (platform in ('youtube')),
  status         text not null default 'queued' check (status in ('queued', 'uploading', 'uploaded', 'failed', 'cancelled')),
  title          text not null check (char_length(title) between 1 and 100),
  description    text not null default '' check (char_length(description) <= 5000),
  tags           text[] not null default '{}',
  privacy        text not null default 'public' check (privacy in ('public', 'unlisted', 'private')),
  -- Null: public as soon as YouTube has it. Otherwise YouTube publishes it at this time.
  publish_at     timestamptz,
  made_for_kids  boolean,
  -- The video in record-files (<business>/<table>/<id>/<name>), and where it came from.
  file_path      text not null,
  file_name      text not null,
  file_size      bigint not null check (file_size > 0),
  file_mime      text not null default 'video/mp4',
  record_table   text,
  record_id      uuid,
  upload_url     text,
  uploaded_bytes bigint not null default 0,
  external_id    text,
  external_url   text,
  error          text,
  attempts       int not null default 0,
  uploaded_at    timestamptz,
  created_by     text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index social_posts_waiting on public.social_posts (connection_id, created_at) where status in ('queued', 'uploading');
alter table public.social_posts enable row level security;
revoke all on public.social_posts from anon, authenticated;

-- Comments on the channel's videos (copied every few minutes; the platform has no webhook).
create table public.social_comments (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null references public.businesses (id) on delete cascade,
  connection_id     uuid not null references public.social_connections (id) on delete cascade,
  platform          text not null check (platform in ('youtube')),
  external_id       text not null,
  -- The thread's top comment (itself for a top comment); parent_id is null for a top comment.
  thread_id         text,
  parent_id         text,
  video_id          text,
  video_title       text,
  author_name       text,
  author_channel_id text,
  -- Written by the connected channel itself.
  is_own            boolean not null default false,
  body              text not null default '',
  like_count        int not null default 0,
  reply_count       int not null default 0,
  published_at      timestamptz,
  -- new: waiting for the owner; answered: the channel replied; hidden: held for review; done: handled.
  status            text not null default 'new' check (status in ('new', 'answered', 'hidden', 'done')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (connection_id, external_id)
);
create index social_comments_inbox on public.social_comments (business_id, status, published_at desc);
alter table public.social_comments enable row level security;
revoke all on public.social_comments from anon, authenticated;

-- Daily numbers. subject 'channel' or a video id. Daily counts (views, watch_minutes, likes,
-- comments, subscribers_gained/lost) come from YouTube Analytics; totals are that day's snapshot.
create table public.social_stats (
  business_id        uuid not null references public.businesses (id) on delete cascade,
  connection_id      uuid not null references public.social_connections (id) on delete cascade,
  platform           text not null check (platform in ('youtube')),
  day                date not null,
  subject            text not null,
  title              text,
  views              bigint,
  watch_minutes      bigint,
  likes              bigint,
  comments           bigint,
  subscribers_gained bigint,
  subscribers_lost   bigint,
  subscribers        bigint,
  total_views        bigint,
  total_likes        bigint,
  total_comments     bigint,
  updated_at         timestamptz not null default now(),
  primary key (connection_id, day, subject)
);
create index social_stats_business on public.social_stats (business_id, day desc);
alter table public.social_stats enable row level security;
revoke all on public.social_stats from anon, authenticated;

-- Keeping and reading the refresh token: server only.
create function public.set_social_token(p_business_id uuid, p_connection uuid, p_token text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  existing uuid;
begin
  if length(coalesce(p_token, '')) not between 1 and 4000 then raise exception 'token must be 1-4000 characters'; end if;
  select token_vault_id into existing from public.social_connections where id = p_connection and business_id = p_business_id;
  if not found then raise exception 'no such connection'; end if;
  if existing is not null then
    perform vault.update_secret(existing, p_token);
  else
    update public.social_connections
      set token_vault_id = vault.create_secret(p_token, 'one-app/social/' || p_connection || '/' || gen_random_uuid(), 'Social account refresh token')
      where id = p_connection and business_id = p_business_id;
  end if;
end;
$$;

create function public.social_token(p_business_id uuid, p_connection uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select d.decrypted_secret
  from public.social_connections c join vault.decrypted_secrets d on d.id = c.token_vault_id
  where c.id = p_connection and c.business_id = p_business_id;
$$;

-- Removing a connection (or its whole business) also removes the encrypted token.
create function public.drop_social_token()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if old.token_vault_id is not null then delete from vault.secrets where id = old.token_vault_id; end if;
  return old;
end;
$$;
create trigger social_connections_vault after delete on public.social_connections
  for each row execute function public.drop_social_token();

revoke execute on function public.set_social_token(uuid, uuid, text), public.social_token(uuid, uuid), public.drop_social_token() from public, anon, authenticated;
grant execute on function public.set_social_token(uuid, uuid, text), public.social_token(uuid, uuid) to service_role;
