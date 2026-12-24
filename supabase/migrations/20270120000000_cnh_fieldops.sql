-- CNH FieldOps (Case IH, New Holland, Steyr): a farm connects its FieldOps account so machines and
-- their hours come into the farm tables. One FieldOps account per business. Server only (service role),
-- like the other connections; members see it through the app after a role check.
-- The refresh token is kept in Vault (encrypted at rest); the short-lived access token stays here.

create table public.cnh_connections (
  business_id      uuid primary key references public.businesses (id) on delete cascade,
  -- CNH's staging or production setup; their accounts, keys and data are separate.
  environment      text not null default 'stage' check (environment in ('stage', 'production')),
  account_id       text,
  account_name     text,
  account_email    text,
  -- FieldOps companies this account can see, for routing CNH's webhook notices to the business.
  company_ids      text[] not null default '{}',
  token_vault_id   uuid,
  access_token     text,
  expires_at       timestamptz,
  status           text not null default 'ok' check (status in ('ok', 'error')),
  last_error       text,
  last_synced_at   timestamptz,
  last_sync_error  text,
  -- What the last sync brought in, e.g. {"machinesAdded":2,"machinesMatched":5,"hoursAdded":7}.
  last_sync        jsonb not null default '{}',
  connected_by     text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
alter table public.cnh_connections enable row level security;
revoke all on public.cnh_connections from anon, authenticated;
create index cnh_connections_company_ids on public.cnh_connections using gin (company_ids);

create function public.set_cnh_token(p_business_id uuid, p_token text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  existing uuid;
begin
  if length(coalesce(p_token, '')) not between 1 and 8000 then raise exception 'token must be 1-8000 characters'; end if;
  select token_vault_id into existing from public.cnh_connections where business_id = p_business_id;
  if not found then raise exception 'no such connection'; end if;
  if existing is not null then
    perform vault.update_secret(existing, p_token);
  else
    update public.cnh_connections
      set token_vault_id = vault.create_secret(p_token, 'one-app/cnh/' || p_business_id || '/' || gen_random_uuid(), 'CNH FieldOps refresh token')
      where business_id = p_business_id;
  end if;
end;
$$;

create function public.cnh_token(p_business_id uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select d.decrypted_secret
  from public.cnh_connections c join vault.decrypted_secrets d on d.id = c.token_vault_id
  where c.business_id = p_business_id;
$$;

-- Removing a connection (or its whole business) also removes the encrypted token.
create function public.drop_cnh_token()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if old.token_vault_id is not null then delete from vault.secrets where id = old.token_vault_id; end if;
  return old;
end;
$$;
create trigger cnh_connections_vault after delete on public.cnh_connections
  for each row execute function public.drop_cnh_token();

revoke execute on function public.set_cnh_token(uuid, text), public.cnh_token(uuid), public.drop_cnh_token() from public, anon, authenticated;
grant execute on function public.set_cnh_token(uuid, text), public.cnh_token(uuid) to service_role;
