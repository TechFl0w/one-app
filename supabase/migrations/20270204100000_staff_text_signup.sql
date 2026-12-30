-- Staff texts opt-in on the web (Twilio toll-free verification, codes 30552 and 30555): a person
-- signs up themselves on the shop's sign-up page (/texts/<token>) and ticks the consent box, and
-- only then gets the opt-in confirmation text. No text goes to a number a manager typed in.
-- One sign-up link per business; the manager can replace it (the old link stops working).
-- Server only: the token is looked up by the public page on the server.
create table public.staff_text_links (
  business_id  uuid primary key references public.businesses (id) on delete cascade,
  token        text not null unique check (token ~ '^[A-Za-z0-9_-]{16,64}$'),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
alter table public.staff_text_links enable row level security;
revoke all on public.staff_text_links from anon, authenticated;

-- The record of each person's consent: where they agreed and the exact words they agreed to.
alter table public.staff_phones
  add column consent_source text check (consent_source in ('web_form')),
  add column consent_text   text check (char_length(consent_text) <= 1000);

alter table public.text_consents
  add column consent_text text check (char_length(consent_text) <= 1000);
