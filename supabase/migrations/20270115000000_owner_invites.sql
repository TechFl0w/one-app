-- Shop-owner invites: a platform admin builds a business, then invites its real owner by email.
-- The owner opens the link, signs in as themselves (a new account needs no password) and becomes
-- the business's owner; the free month starts then. The admin never signs in as anyone else.
-- Server-only: written and read by the control center and the invite page (service role).

create table public.owner_invites (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references public.businesses (id) on delete cascade,
  email            text not null check (email = lower(btrim(email)) and length(email) between 3 and 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  owner_name       text check (owner_name is null or length(owner_name) between 1 and 80),
  -- sha256 of the link's token: the token itself is only ever in the email.
  token_hash       text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  invited_by       text not null,
  -- What happens to the admin who built the business once the owner joins.
  keep_inviter_as  text not null default 'admin' check (keep_inviter_as in ('admin', 'none')),
  free_days        int not null default 30 check (free_days between 0 and 90),
  created_at       timestamptz not null default now(),
  expires_at       timestamptz not null,
  sent_at          timestamptz,
  send_error       text,
  accepted_at      timestamptz,
  accepted_by      text,
  revoked_at       timestamptz
);
-- At most one open invite per business.
create unique index owner_invites_open_idx on public.owner_invites (business_id) where accepted_at is null and revoked_at is null;
create index owner_invites_business_idx on public.owner_invites (business_id, created_at desc);

alter table public.owner_invites enable row level security;
revoke all on public.owner_invites from public, anon, authenticated;
grant all on public.owner_invites to service_role;

-- Accepts an invite for the person who opened it (the server has checked their verified email).
-- In one go: they become the owner, the inviter steps down to admin (or leaves), and the free
-- month starts now unless the business already pays. Idempotent for the same person.
-- Returns the business id.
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
