-- Staff texts (Settings › Team): the mobile numbers a shop texts its own employees on.
-- Each person agrees first by replying YES to an invite text; STOP turns texts off, START back on.
-- user_id links the phone to a team member when they use Tailor Waves (roles and permissions build on it).
-- Server only: personal phone numbers, read and written after the server checks owner/admin.
create table public.staff_phones (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses (id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 1 and 80),
  phone_e164    text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  user_id       text,
  status        text not null default 'invited' check (status in ('invited', 'active', 'opted_out')),
  invited_at    timestamptz,
  confirmed_at  timestamptz,
  opted_out_at  timestamptz,
  created_by    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (business_id, phone_e164)
);
create index staff_phones_phone_idx on public.staff_phones (phone_e164);
alter table public.staff_phones enable row level security;
revoke all on public.staff_phones from anon, authenticated;
