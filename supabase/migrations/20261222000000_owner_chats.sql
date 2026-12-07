-- Owner chat: several conversations per person and business (a chat about content ideas apart
-- from the one about a landing page), each with a title. RLS is unchanged: own rows only.

alter table public.owner_conversations drop constraint if exists owner_conversations_business_id_user_id_key;
alter table public.owner_conversations add column if not exists title text check (title is null or char_length(title) <= 120);
alter table public.owner_conversations add column if not exists created_at timestamptz not null default now();
create index if not exists owner_conversations_recent_idx on public.owner_conversations (business_id, user_id, updated_at desc);

create or replace function public.claim_legacy_account(p_old text, p_new text)
returns int language plpgsql security definer set search_path = ''
as $$
declare
  moved int;
begin
  if p_old is null or p_new is null or p_old = p_new then return 0; end if;
  -- A membership the new id already has wins over the old one for the same business.
  delete from public.memberships m where m.user_id = p_old and exists (select 1 from public.memberships n where n.business_id = m.business_id and n.user_id = p_new);
  update public.memberships set user_id = p_new where user_id = p_old;
  get diagnostics moved = row_count;
  update public.businesses set created_by = p_new where created_by = p_old;
  update public.blueprints set created_by = p_new where created_by = p_old;
  update public.blueprint_history set created_by = p_new where created_by = p_old;
  -- records.created_by/updated_by keep the old id: rewriting records would fire their automation,
  -- audit and booking triggers, and those columns are attribution only (no access depends on them).
  -- People can have many chats now: the old id's chats simply move over.
  update public.owner_conversations set user_id = p_new where user_id = p_old;
  update public.agent_pending_actions set user_id = p_new where user_id = p_old;
  update public.audit_log set actor_id = p_new where actor_id = p_old;
  update public.platform_learnings set decided_by = p_new where decided_by = p_old;
  update public.api_tokens set user_id = p_new where user_id = p_old;
  update public.ai_usage set user_id = p_new where user_id = p_old;
  update public.integration_requests set requested_by = p_new where requested_by = p_old;
  update public.calendar_connections set connected_by = p_new where connected_by = p_old;
  update public.mailchimp_connections set connected_by = p_new where connected_by = p_old;
  return moved;
end;
$$;
