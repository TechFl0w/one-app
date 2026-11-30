-- Sign-in moves to Clerk (Supabase "third-party auth"): the JWT's `sub` is a Clerk user id like
-- "user_2abc…", not a uuid in auth.users. So user ids become text, the foreign keys to auth.users
-- go, and everything that used auth.uid() reads public.current_user_id() instead.
-- Existing (Supabase Auth) users keep their old uuid as text until they first sign in with Clerk;
-- the app then moves their rows over with claim_legacy_account() (matched by verified email).

create or replace function public.current_user_id()
returns text language sql stable set search_path = ''
as $$ select nullif(auth.jwt() ->> 'sub', '') $$;
grant execute on function public.current_user_id() to anon, authenticated, service_role;

-- Policies that compare user ids directly have to go before the column types can change.
drop policy "own conversation" on public.owner_conversations;
drop policy "own pending actions" on public.agent_pending_actions;
drop policy "owners and admins see their tokens" on public.api_tokens;
drop policy "owners and admins log their own ai usage" on public.ai_usage;

-- ---------- columns: uuid → text, no foreign key to auth.users ----------
alter table public.businesses drop constraint if exists businesses_created_by_fkey;
alter table public.businesses alter column created_by drop default, alter column created_by type text using created_by::text, alter column created_by set default public.current_user_id();

alter table public.memberships drop constraint if exists memberships_user_id_fkey;
alter table public.memberships alter column user_id type text using user_id::text;

alter table public.blueprints drop constraint if exists blueprints_created_by_fkey;
alter table public.blueprints alter column created_by drop default, alter column created_by type text using created_by::text, alter column created_by set default public.current_user_id();

alter table public.blueprint_history drop constraint if exists blueprint_history_created_by_fkey;
alter table public.blueprint_history alter column created_by drop default, alter column created_by type text using created_by::text, alter column created_by set default public.current_user_id();

alter table public.records drop constraint if exists records_created_by_fkey, drop constraint if exists records_updated_by_fkey;
alter table public.records
  alter column created_by drop default, alter column created_by type text using created_by::text, alter column created_by set default public.current_user_id(),
  alter column updated_by drop default, alter column updated_by type text using updated_by::text, alter column updated_by set default public.current_user_id();

alter table public.owner_conversations drop constraint if exists owner_conversations_user_id_fkey;
alter table public.owner_conversations alter column user_id drop default, alter column user_id type text using user_id::text, alter column user_id set default public.current_user_id();

alter table public.agent_pending_actions drop constraint if exists agent_pending_actions_user_id_fkey;
alter table public.agent_pending_actions alter column user_id drop default, alter column user_id type text using user_id::text, alter column user_id set default public.current_user_id();

alter table public.audit_log drop constraint if exists audit_log_actor_id_fkey;
alter table public.audit_log alter column actor_id type text using actor_id::text;

alter table public.platform_learnings drop constraint if exists platform_learnings_decided_by_fkey;
alter table public.platform_learnings alter column decided_by type text using decided_by::text;

alter table public.api_tokens drop constraint if exists api_tokens_user_id_fkey;
alter table public.api_tokens alter column user_id type text using user_id::text;

alter table public.ai_usage alter column user_id drop default, alter column user_id type text using user_id::text, alter column user_id set default public.current_user_id();

alter table public.integration_requests alter column requested_by type text using requested_by::text;
alter table public.calendar_connections alter column connected_by type text using connected_by::text;
alter table public.mailchimp_connections alter column connected_by type text using connected_by::text;

-- ---------- functions that read the signed-in user ----------
create or replace function public.is_member(bid uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.memberships m where m.business_id = bid and m.user_id = public.current_user_id());
$$;

create or replace function public.has_role(bid uuid, roles public.member_role[])
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.business_id = bid and m.user_id = public.current_user_id() and m.role = any (roles)
  );
$$;

create or replace function public.create_business(p_name text, p_type text, p_timezone text, p_blueprint jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  bid uuid;
  uid text := public.current_user_id();
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if (p_blueprint ->> 'version')::int is distinct from 1 then
    raise exception 'initial blueprint must be version 1' using errcode = '22023';
  end if;

  insert into public.businesses (name, type, timezone, created_by)
    values (p_name, p_type, p_timezone, uid) returning id into bid;
  insert into public.memberships (business_id, user_id, role) values (bid, uid, 'owner');
  insert into public.blueprints (business_id, version, json, created_by) values (bid, 1, p_blueprint, uid);
  insert into public.blueprint_history (business_id, from_version, to_version, source, summary, change_set, inverse, created_by)
    values (bid, 0, 1, 'system', 'Created business', '{}'::jsonb, '{}'::jsonb, uid);
  return bid;
end;
$$;

create or replace function public.touch_record()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := public.current_user_id();
  new.business_id := old.business_id; -- records never move between businesses
  new.created_at := old.created_at;
  new.created_by := old.created_by;
  return new;
end;
$$;

create or replace function public.audit_records()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  changed jsonb;
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (business_id, actor_id, source, action, table_id, record_id, details)
      values (new.business_id, public.current_user_id(), public.request_source(), 'record.created', new.table_id, new.id, jsonb_build_object('after', new.data));
  elsif tg_op = 'UPDATE' then
    select jsonb_object_agg(k, jsonb_build_object('before', old.data -> k, 'after', new.data -> k))
      into changed
      from (select jsonb_object_keys(old.data) as k union select jsonb_object_keys(new.data)) keys
      where (old.data -> k) is distinct from (new.data -> k);
    if changed is null then return new; end if;
    insert into public.audit_log (business_id, actor_id, source, action, table_id, record_id, details)
      values (new.business_id, public.current_user_id(), public.request_source(), 'record.updated', new.table_id, new.id, jsonb_build_object('changes', changed));
  else
    -- The whole business is being deleted: nothing to log against.
    if not exists (select 1 from public.businesses where id = old.business_id) then return old; end if;
    insert into public.audit_log (business_id, actor_id, source, action, table_id, record_id, details)
      values (old.business_id, public.current_user_id(), public.request_source(), 'record.deleted', old.table_id, old.id, jsonb_build_object('before', old.data));
  end if;
  return coalesce(new, old);
end;
$$;

create or replace function public.audit_confirmations()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.status is distinct from old.status and new.status <> 'pending' then
    insert into public.audit_log (business_id, actor_id, source, action, summary, details)
      values (new.business_id, public.current_user_id(), 'ai', 'confirmation.' || new.status,
              (select string_agg(value, '; ') from jsonb_array_elements_text(new.items)),
              jsonb_build_object('tool', new.tool, 'action_id', new.id));
  end if;
  return new;
end;
$$;

-- ---------- policies, as before ----------
create policy "own conversation" on public.owner_conversations
  for all to authenticated
  using (user_id = public.current_user_id() and public.has_role(business_id, '{owner,admin}'))
  with check (user_id = public.current_user_id() and public.has_role(business_id, '{owner,admin}'));
create policy "own pending actions" on public.agent_pending_actions
  for all to authenticated
  using (user_id = public.current_user_id() and public.has_role(business_id, '{owner,admin}'))
  with check (user_id = public.current_user_id() and public.has_role(business_id, '{owner,admin}'));
create policy "owners and admins see their tokens" on public.api_tokens
  for select to authenticated using (user_id = public.current_user_id() and public.has_role(business_id, '{owner,admin}'));
create policy "owners and admins log their own ai usage" on public.ai_usage
  for insert to authenticated with check (user_id = public.current_user_id() and public.has_role(business_id, '{owner,admin}'));

-- ---------- moving a Supabase Auth account to its Clerk id (server only) ----------

-- The Supabase Auth user (if any) with this email, for the one-time move to Clerk.
create or replace function public.legacy_user_id_for_email(p_email text)
returns text language sql stable security definer set search_path = ''
as $$
  select u.id::text from auth.users u where lower(u.email) = lower(p_email) order by u.created_at limit 1;
$$;

-- Rewrites every reference to the old user id. Idempotent; returns how many memberships moved.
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
  -- One conversation per person and business: keep the new one if both exist.
  delete from public.owner_conversations c where c.user_id = p_old and exists (select 1 from public.owner_conversations n where n.business_id = c.business_id and n.user_id = p_new);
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
revoke execute on function public.legacy_user_id_for_email(text) from public, anon, authenticated;
revoke execute on function public.claim_legacy_account(text, text) from public, anon, authenticated;
grant execute on function public.legacy_user_id_for_email(text) to service_role;
grant execute on function public.claim_legacy_account(text, text) to service_role;
