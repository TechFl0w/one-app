-- Feature requests, part 2: picked up without anyone asking, and owners hear when it's built.
-- source: 'assistant' (it called report_missing_feature) or 'detected' (the turn ended in a "can't"
-- and a check after the turn caught it). When the team marks a topic built, `resolution` is the
-- message owners get, `decided_at` when; `told_at` is when the assistant told the owner in a chat.
alter table public.feature_requests
  add column source text not null default 'assistant' check (source in ('assistant', 'detected')),
  add column resolution text check (resolution is null or char_length(resolution) <= 300),
  add column decided_at timestamptz,
  add column told_at timestamptz;

-- Owners insert only fresh requests (status 'new' already checked): no team fields.
drop policy "managers add feature requests" on public.feature_requests;
create policy "managers add feature requests" on public.feature_requests
  for insert to authenticated with check (
    public.has_role(business_id, '{owner,admin}') and status = 'new' and resolution is null and decided_at is null and told_at is null
    and (requested_by is null or requested_by = public.current_user_id())
  );
