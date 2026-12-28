-- Events from Meta's webhooks (Instagram, Messenger and Facebook Page) for the Tailor Waves Meta app,
-- kept as they arrive. The inbox reads them once Instagram and Facebook can be connected; until then
-- this is where Meta's test events land. Server only (service role).

create table public.meta_webhook_events (
  id           uuid primary key default gen_random_uuid(),
  -- 'instagram' (an Instagram professional account) or 'page' (a Facebook Page, incl. Messenger).
  object       text not null check (object in ('instagram', 'page')),
  -- The Instagram account id or Page id the event is for.
  account_id   text not null,
  fields       text[] not null default '{}',
  payload      jsonb not null,
  received_at  timestamptz not null default now(),
  processed_at timestamptz
);
create index meta_webhook_events_account on public.meta_webhook_events (object, account_id, received_at desc);
create index meta_webhook_events_unprocessed on public.meta_webhook_events (received_at) where processed_at is null;

alter table public.meta_webhook_events enable row level security;
revoke all on public.meta_webhook_events from anon, authenticated;
