-- Mailchimp: one connected account per business, and which audience (list) clients go to.
-- The token is read by the server only (service role); members see status through the app.
create table public.mailchimp_connections (
  business_id     uuid primary key references public.businesses (id) on delete cascade,
  access_token    text not null,
  -- Mailchimp's data centre (e.g. us21) and API base for this account.
  dc              text not null,
  api_endpoint    text not null check (api_endpoint ~ '^https://[a-z0-9-]+\.api\.mailchimp\.com$'),
  account_name    text,
  account_email   text,
  list_id         text,
  list_name       text,
  -- 'consent': only clients who ticked that they agree to marketing; 'everyone': every client with an email.
  audience_mode   text not null default 'consent' check (audience_mode in ('consent', 'everyone')),
  status          text not null default 'ok' check (status in ('ok', 'error')),
  last_error      text,
  last_synced_at  timestamptz,
  last_sync_count int,
  last_sync_error text,
  connected_by    uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
alter table public.mailchimp_connections enable row level security;
revoke all on public.mailchimp_connections from anon, authenticated;
