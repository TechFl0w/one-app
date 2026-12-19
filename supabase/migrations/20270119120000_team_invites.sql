-- Team invites: a shop's owner invites people by email as admin or staff (Settings › Team).
-- They reuse owner_invites (same link, same sign-in page) with a role; the control center's
-- shop-owner handover stays role 'owner'.

alter table public.owner_invites
  add column role text not null default 'owner' check (role in ('owner', 'admin', 'staff'));

-- One open owner handover per shop (as before); one open team invite per shop and email.
drop index public.owner_invites_open_idx;
create unique index owner_invites_open_idx on public.owner_invites (business_id)
  where role = 'owner' and accepted_at is null and revoked_at is null;
create unique index owner_invites_open_team_idx on public.owner_invites (business_id, email)
  where role <> 'owner' and accepted_at is null and revoked_at is null;

-- Accepts an invite for the person who opened it (the server has checked their verified email).
-- Owner handover: unchanged. Team invite: they join with the invited role; an owner is never
-- demoted by it, and nobody else changes. Idempotent for the same person. Returns the business id.
create or replace function public.accept_owner_invite(p_token_hash text, p_user_id text, p_email text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  inv public.owner_invites%rowtype;
begin
  if p_user_id is null or p_user_id = '' then raise exception 'invite: no user'; end if;
  select * into inv from public.owner_invites where token_hash = p_token_hash for update;
  if not found then raise exception 'invite: not found'; end if;
  if inv.accepted_at is not null then
    if inv.accepted_by = p_user_id then return inv.business_id; end if;
    raise exception 'invite: already used';
  end if;
  if inv.revoked_at is not null then raise exception 'invite: revoked'; end if;
  if inv.expires_at <= now() then raise exception 'invite: expired'; end if;
  if lower(btrim(coalesce(p_email, ''))) <> inv.email then raise exception 'invite: wrong email'; end if;

  if inv.role <> 'owner' then
    insert into public.memberships (business_id, user_id, role) values (inv.business_id, p_user_id, inv.role::public.member_role)
    on conflict (business_id, user_id) do update set role = excluded.role
      where public.memberships.role <> 'owner';
    update public.owner_invites set accepted_at = now(), accepted_by = p_user_id where id = inv.id;
    insert into public.audit_log (business_id, actor_id, source, action, summary, details)
    values (inv.business_id, p_user_id, 'system', 'team.invite_accepted', 'Joined the team as ' || inv.role,
            jsonb_build_object('invite_id', inv.id, 'invited_by', inv.invited_by, 'role', inv.role));
    return inv.business_id;
  end if;

  insert into public.memberships (business_id, user_id, role) values (inv.business_id, p_user_id, 'owner')
  on conflict (business_id, user_id) do update set role = 'owner';

  if inv.invited_by <> p_user_id then
    if inv.keep_inviter_as = 'admin' then
      update public.memberships set role = 'admin' where business_id = inv.business_id and user_id = inv.invited_by and role = 'owner';
    else
      delete from public.memberships where business_id = inv.business_id and user_id = inv.invited_by;
    end if;
  end if;

  -- The free month starts when the owner joins; a business that already pays keeps its plan.
  insert into public.subscriptions (business_id, status, trial_end)
  values (inv.business_id, 'trial', now() + make_interval(days => inv.free_days))
  on conflict (business_id) do update
    set trial_end = excluded.trial_end, updated_at = now()
    where public.subscriptions.status = 'trial';

  update public.owner_invites set accepted_at = now(), accepted_by = p_user_id where id = inv.id;

  insert into public.audit_log (business_id, actor_id, source, action, summary, details)
  values (inv.business_id, p_user_id, 'system', 'owner.invite_accepted', 'The owner accepted the invite',
          jsonb_build_object('invite_id', inv.id, 'invited_by', inv.invited_by, 'free_days', inv.free_days));

  return inv.business_id;
end;
$$;
revoke execute on function public.accept_owner_invite(text, text, text) from public, anon, authenticated;
grant execute on function public.accept_owner_invite(text, text, text) to service_role;
