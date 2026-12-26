-- AI markup (Control center › AI spend): what a shop is charged for each $1 of AI cost.
-- One setting for all shops, and an optional markup per shop. Server-only: shop owners never read
-- or change these; the server reads them with the service key.

create table public.platform_settings (
  key         text primary key check (key in ('ai_markup')),
  value       jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  text check (updated_by is null or length(updated_by) <= 320)
);
alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from public, anon, authenticated;
grant all on public.platform_settings to service_role;

create table public.ai_markups (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  markup      numeric(4, 2) not null check (markup >= 1 and markup <= 10),
  updated_at  timestamptz not null default now(),
  updated_by  text check (updated_by is null or length(updated_by) <= 320)
);
alter table public.ai_markups enable row level security;
revoke all on public.ai_markups from public, anon, authenticated;
grant all on public.ai_markups to service_role;

-- The markup set for a shop, else the one for all shops, else null (the app then uses its default).
create function public.ai_markup_for(p_business_id uuid)
returns numeric language sql stable set search_path = '' as $$
  select coalesce(
    (select m.markup from public.ai_markups m where m.business_id = p_business_id),
    (select (s.value #>> '{}')::numeric from public.platform_settings s where s.key = 'ai_markup' and jsonb_typeof(s.value) = 'number')
  );
$$;
revoke execute on function public.ai_markup_for(uuid) from public, anon, authenticated;
grant execute on function public.ai_markup_for(uuid) to service_role;
