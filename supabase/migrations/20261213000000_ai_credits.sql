-- AI spend a business may use on top of the free allowance (ONE_FREE_AI_USD, default $5):
-- one row per purchase or grant. Written only by the server (service role: payments, control
-- center); owners can read their own, never write, so the allowance can't be raised from the app.
create table public.ai_credits (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  amount_usd  numeric(10, 2) not null check (amount_usd > 0),
  note        text,
  created_at  timestamptz not null default now()
);
create index ai_credits_business_idx on public.ai_credits (business_id);

alter table public.ai_credits enable row level security;
create policy "owners and admins read ai credits" on public.ai_credits
  for select to authenticated using (public.has_role(business_id, '{owner,admin}'));
revoke insert, update, delete on public.ai_credits from anon, authenticated;
