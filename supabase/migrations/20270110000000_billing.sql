-- Launch plan items 28 and 31: One App's own billing. One subscription row per business, written
-- only by the server (the Stripe webhook, checkout, the trial start); owners and admins can read
-- theirs. Whether the business is read-only is derived from it on read (src/billing/entitlements.ts).

create table public.subscriptions (
  business_id            uuid primary key references public.businesses (id) on delete cascade,
  status                 text not null check (status in ('trial', 'trialing', 'active', 'past_due', 'unpaid', 'canceled', 'incomplete', 'incomplete_expired', 'paused')),
  plan                   text check (plan is null or plan ~ '^[a-z_]{1,40}$'),
  trial_end              timestamptz,
  current_period_end     timestamptz,
  cancel_at_period_end   boolean not null default false,
  stripe_customer_id     text unique check (stripe_customer_id is null or stripe_customer_id ~ '^cus_[A-Za-z0-9]+$'),
  stripe_subscription_id text unique check (stripe_subscription_id is null or stripe_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  livemode               boolean,
  -- The newest Stripe event applied (events can arrive out of order).
  stripe_event_at        timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
alter table public.subscriptions enable row level security;
create policy "owners and admins read the subscription" on public.subscriptions
  for select to authenticated using (public.has_role(business_id, '{owner,admin}'));
revoke insert, update, delete on public.subscriptions from anon, authenticated;
grant select on public.subscriptions to authenticated;
grant all on public.subscriptions to service_role;

-- Stripe events already handled, so a redelivered event is skipped. Server-only.
create table public.stripe_events (
  id          text primary key check (id ~ '^evt_[A-Za-z0-9]+$'),
  type        text not null,
  business_id uuid references public.businesses (id) on delete set null,
  received_at timestamptz not null default now()
);
create index stripe_events_received_idx on public.stripe_events (received_at);
alter table public.stripe_events enable row level security;
revoke all on public.stripe_events from public, anon, authenticated;
grant all on public.stripe_events to service_role;
