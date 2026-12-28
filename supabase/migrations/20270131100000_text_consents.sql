-- Appointment reminder texts: a business's own customers agree by ticking the box on the booking
-- form (unticked by default). One row per business and mobile number; STOP opts out, START back in.
-- Server only (phone numbers and consent records).
create table public.text_consents (
  business_id   uuid not null references public.businesses (id) on delete cascade,
  phone_e164    text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  status        text not null default 'active' check (status in ('active', 'opted_out')),
  source        text not null default 'booking' check (source in ('booking')),
  consented_at  timestamptz not null default now(),
  opted_out_at  timestamptz,
  updated_at    timestamptz not null default now(),
  primary key (business_id, phone_e164)
);
create index text_consents_phone_idx on public.text_consents (phone_e164);
alter table public.text_consents enable row level security;
revoke all on public.text_consents from anon, authenticated;
