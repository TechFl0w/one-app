-- What owners wanted that the app couldn't do (an integration, a missing building block…), captured
-- by the assistant when it hits the limit, so Tailor Waves can decide what to build next
-- (docs/control-center.md). Owners and admins add and see their own; only the platform (service
-- role, the control center) sets the status.
create table public.feature_requests (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  requested_by text,
  channel      text not null default 'chat' check (channel in ('chat', 'mcp')),
  kind         text not null check (kind in ('integration', 'feature')),
  -- Short and generic, so requests from different businesses group ("Instagram", "Recurring invoices").
  topic        text not null check (char_length(topic) between 2 and 80),
  -- What they wanted to do and why it couldn't be done — no names or other personal details.
  detail       text not null check (char_length(detail) between 1 and 600),
  blocker      text check (blocker is null or char_length(blocker) <= 300),
  status       text not null default 'new' check (status in ('new', 'planned', 'done', 'declined')),
  created_at   timestamptz not null default now()
);
create index feature_requests_business_idx on public.feature_requests (business_id, created_at desc);
create index feature_requests_topic_idx on public.feature_requests (lower(topic));
alter table public.feature_requests enable row level security;
create policy "members read their feature requests" on public.feature_requests
  for select to authenticated using (public.is_member(business_id));
create policy "managers add feature requests" on public.feature_requests
  for insert to authenticated with check (public.has_role(business_id, '{owner,admin}') and status = 'new' and (requested_by is null or requested_by = public.current_user_id()));
