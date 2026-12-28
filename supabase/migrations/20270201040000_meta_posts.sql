-- Posts a business made from Tailor Waves to its Facebook Page and/or Instagram account (New post),
-- with what each place answered: { facebook: { ok, id, url } | { ok: false, error }, instagram: … }.
-- Server only (service role), like the other social tables.
create table public.meta_posts (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  message     text not null default '' check (char_length(message) <= 2200),
  link        text check (link is null or (link like 'https://%' and char_length(link) <= 2000)),
  -- The photo in record-files (<business>/social/<id>/<name>).
  photo_path  text,
  targets     text[] not null,
  results     jsonb not null default '{}',
  status      text not null check (status in ('posted', 'partial', 'failed')),
  created_by  text,
  created_at  timestamptz not null default now()
);
create index meta_posts_business on public.meta_posts (business_id, created_at desc);
alter table public.meta_posts enable row level security;
revoke all on public.meta_posts from anon, authenticated;
