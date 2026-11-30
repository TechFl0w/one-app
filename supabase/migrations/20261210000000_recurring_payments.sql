-- Recurring charges: their state over time, and one row per renewal payment.
alter table public.payments
  add column "interval"          text check ("interval" in ('week', 'month')),
  add column subscription_status text check (subscription_status in ('active', 'past_due', 'canceled')),
  add column current_period_end  timestamptz,
  add column canceled_at         timestamptz,
  -- A renewal payment points at the recurring charge it belongs to.
  add column parent_id           uuid references public.payments (id) on delete cascade,
  add column stripe_invoice_id   text unique;
create index payments_subscription_idx on public.payments (subscription_id) where subscription_id is not null;
