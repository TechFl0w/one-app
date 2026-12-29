-- Staff access (Settings › Team › What staff can see). Owners and admins see everything; staff see
-- what the setup allows, per table and per field (src/engine/staffAccess.ts):
--   table staffAccess: edit (default) | view (read only) | own (only records they added) | hidden
--   field staffHidden: its values never reach staff.
-- Staff sign in with their own token and could call the API directly, so this is enforced here:
-- staff can't select records themselves at all; they read through query_records, aggregate_records,
-- get_records and patch_record, which leave out hidden tables, other people's records (own) and
-- hidden fields. Hidden values are removed before filters and sorts run, so they can't be worked
-- out either. Server code (service role) is not affected.

-- ---------- per table: what staff may do, and the stored fields they never see ----------
create table public.table_access (
  business_id uuid not null references public.businesses (id) on delete cascade,
  table_id    text not null,
  access      text not null default 'edit' check (access in ('edit', 'view', 'own', 'hidden')),
  hidden      text[] not null default '{}',
  primary key (business_id, table_id)
);
alter table public.table_access enable row level security;
revoke all on public.table_access from public, anon, authenticated;
grant all on public.table_access to service_role;

-- Mirrors storedStaffHidden (src/engine/staffAccess.ts): fields marked staffHidden and links into
-- hidden tables, never the table's main field, never computed fields (they aren't stored).
create function public.table_access_from(p_json jsonb)
returns table (table_id text, access text, hidden text[]) language sql immutable set search_path = '' as $$
  with t as (
    select x as t,
           case when x->>'staffAccess' in ('edit', 'view', 'own', 'hidden') then x->>'staffAccess' else 'edit' end as access
      from jsonb_array_elements(case when jsonb_typeof(p_json->'tables') = 'array' then p_json->'tables' else '[]'::jsonb end) x
     where x ? 'id'
  )
  select t.t->>'id', t.access,
         array(select f->>'id'
                 from jsonb_array_elements(case when jsonb_typeof(t.t->'fields') = 'array' then t.t->'fields' else '[]'::jsonb end) f
                where f ? 'id'
                  and f->>'id' is distinct from t.t->>'primaryField'
                  and coalesce(f->>'type', '') not in ('formula', 'rollup')
                  and coalesce(jsonb_typeof(f->'derive'), 'null') = 'null'
                  and (f->'staffHidden' = 'true'::jsonb
                       or (f->>'type' = 'link' and not exists (select 1 from t o where o.t->>'id' = f->>'to' and o.access <> 'hidden')))
                order by 1)
    from t;
$$;
revoke execute on function public.table_access_from(jsonb) from public, anon, authenticated;

create function public.refresh_table_access(p_business_id uuid, p_json jsonb)
returns void language sql security definer set search_path = '' as $$
  delete from public.table_access where business_id = p_business_id;
  insert into public.table_access (business_id, table_id, access, hidden)
  select p_business_id, table_id, access, hidden from public.table_access_from(p_json) on conflict do nothing;
$$;
revoke execute on function public.refresh_table_access(uuid, jsonb) from public, anon, authenticated;

create function public.blueprint_table_access()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Blueprints are append-only and the highest version is current.
  if new.version >= coalesce((select max(version) from public.blueprints where business_id = new.business_id), 0) then
    perform public.refresh_table_access(new.business_id, new.json);
  end if;
  return new;
end;
$$;
revoke execute on function public.blueprint_table_access() from public, anon, authenticated;
create trigger blueprint_table_access after insert on public.blueprints
  for each row execute function public.blueprint_table_access();

-- Existing businesses.
select public.refresh_table_access(business_id, json) from public.current_blueprints;

-- ---------- who is asking ----------
-- The signed-in person's role in a business (null: not a member, or not signed in).
create function public.my_role(bid uuid)
returns text language sql stable security definer set search_path = '' as $$
  select m.role::text from public.memberships m where m.business_id = bid and m.user_id = public.current_user_id();
$$;
revoke execute on function public.my_role(uuid) from public, anon;
grant execute on function public.my_role(uuid) to authenticated, service_role;

-- What the caller may do with one table's records. Server code (service role, migrations) and
-- owners/admins: everything. Staff: per table_access. Anyone else: nothing.
create function public.record_scope(p_business_id uuid, p_table_id text,
  out allowed boolean, out staff boolean, out can_write boolean, out own text, out hidden text[])
language plpgsql stable security definer set search_path = '' as $$
declare
  r text;
  a text;
begin
  allowed := true; staff := false; can_write := true; own := null; hidden := '{}';
  if coalesce(current_setting('role', true), 'none') not in ('authenticated', 'anon') then
    return;
  end if;
  r := public.my_role(p_business_id);
  if r is null then
    allowed := false; can_write := false; return;
  end if;
  if r in ('owner', 'admin') then
    return;
  end if;
  staff := true;
  select ta.access, ta.hidden into a, hidden from public.table_access ta where ta.business_id = p_business_id and ta.table_id = p_table_id;
  a := coalesce(a, 'edit');
  hidden := coalesce(hidden, '{}');
  allowed := a <> 'hidden';
  can_write := a in ('edit', 'own');
  own := case when a = 'own' then public.current_user_id() end;
end;
$$;
revoke execute on function public.record_scope(uuid, text) from public, anon;
-- Only tells the caller about their own access (the insert policy below uses it).
grant execute on function public.record_scope(uuid, text) to authenticated, service_role;

-- ---------- row-level security: staff never select records themselves ----------
drop policy "members read records" on public.records;
create policy "owners and admins read records" on public.records
  for select to authenticated using (public.has_role(business_id, '{owner,admin}'));

drop policy "members create records" on public.records;
create policy "members create records they may add" on public.records
  for insert to authenticated with check (
    public.has_role(business_id, '{owner,admin}')
    or (public.is_member(business_id) and (select s.can_write from public.record_scope(business_id, table_id) s))
  );

drop policy "members update records" on public.records;
create policy "owners and admins update records" on public.records
  for update to authenticated using (public.has_role(business_id, '{owner,admin}')) with check (public.has_role(business_id, '{owner,admin}'));

-- A record staff add: hidden fields are left out (they can't fill what they can't see), and it is
-- theirs (created_by), which is what "only their own" goes by.
create function public.records_staff_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s record;
begin
  if coalesce(current_setting('role', true), 'none') not in ('authenticated', 'anon') then
    return new;
  end if;
  select * into s from public.record_scope(new.business_id, new.table_id);
  if s.staff then
    new.data := new.data - s.hidden;
    new.created_by := public.current_user_id();
  end if;
  return new;
end;
$$;
revoke execute on function public.records_staff_guard() from public, anon, authenticated;
create trigger records_staff_guard before insert on public.records
  for each row execute function public.records_staff_guard();

-- ---------- reads and writes that respect staff access ----------
create or replace function public.query_records(
  p_business_id uuid,
  p_table_id text,
  p_filters jsonb default '[]',
  p_sort jsonb default '[]',
  p_limit int default 50,
  p_offset int default 0
)
returns table (id uuid, data jsonb, created_at timestamptz, updated_at timestamptz, total bigint)
language plpgsql stable security definer set search_path = ''
as $$
declare
  s record;
  f jsonb;
  fld text;
  expr text;
  o text := '';
begin
  select * into s from public.record_scope(p_business_id, p_table_id);
  if not s.allowed then
    return;
  end if;
  for f in select * from jsonb_array_elements(coalesce(p_sort, '[]')) loop
    fld := f ->> 'field';
    expr := case
      when fld = '_created_at' then 'r.created_at'
      when fld = '_updated_at' then 'r.updated_at'
      when fld ~ '^fld_[a-z0-9_]{1,60}$' then
        format('(r.data ->> %L)::%s', fld, case f ->> 'kind'
          when 'number' then 'numeric' when 'bool' then 'boolean' when 'date' then 'date'
          when 'datetime' then 'timestamptz' else 'text' end)
      end;
    if expr is null then
      raise exception 'invalid sort field %', fld using errcode = '22023';
    end if;
    o := o || expr || case when f ->> 'dir' = 'desc' then ' desc nulls last, ' else ' asc nulls last, ' end;
  end loop;

  -- Hidden fields are taken out first, so filters, search and sorts only ever see what the caller may.
  return query execute format(
    'select r.id, r.data, r.created_at, r.updated_at, count(*) over () as total
       from (select x.id, x.data - $5 as data, x.created_at, x.updated_at
               from public.records x
              where x.business_id = $1 and x.table_id = $2 and ($6::text is null or x.created_by = $6)) r
      where true %s
      order by %s r.created_at desc, r.id
      limit $3 offset $4', public.records_where(p_filters), o)
    using p_business_id, p_table_id, least(greatest(coalesce(p_limit, 50), 1), 500), greatest(coalesce(p_offset, 0), 0), s.hidden, s.own;
end;
$$;

create or replace function public.aggregate_records(
  p_business_id uuid,
  p_table_id text,
  p_filters jsonb,
  p_agg text,
  p_field text default null
)
returns numeric
language plpgsql stable security definer set search_path = ''
as $$
declare
  s record;
  result numeric;
  expr text;
begin
  select * into s from public.record_scope(p_business_id, p_table_id);
  if not s.allowed then
    return null;
  end if;
  if p_agg = 'count' then
    expr := 'count(*)';
  elsif p_agg in ('sum', 'avg', 'min', 'max') and p_field ~ '^fld_[a-z0-9_]{1,60}$' then
    if p_field = any (s.hidden) then
      return null;
    end if;
    expr := format('%s((r.data ->> %L)::numeric)', p_agg, p_field);
  else
    raise exception 'invalid aggregate % on %', p_agg, p_field using errcode = '22023';
  end if;
  execute format(
    'select %s from (select x.data - $3 as data from public.records x
                      where x.business_id = $1 and x.table_id = $2 and ($4::text is null or x.created_by = $4)) r
      where true %s',
    expr, public.records_where(p_filters))
    into result using p_business_id, p_table_id, s.hidden, s.own;
  return result;
end;
$$;

-- Records by id (record pages, linked records, fills), as the caller may see them.
create function public.get_records(p_business_id uuid, p_table_id text, p_ids uuid[])
returns table (id uuid, data jsonb, created_at timestamptz, updated_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
declare
  s record;
begin
  select * into s from public.record_scope(p_business_id, p_table_id);
  if not s.allowed or p_ids is null then
    return;
  end if;
  return query
    select x.id, x.data - s.hidden, x.created_at, x.updated_at
      from public.records x
     where x.business_id = p_business_id and x.table_id = p_table_id
       and x.id = any (p_ids[1:1000])
       and (s.own is null or x.created_by = s.own);
end;
$$;
revoke execute on function public.get_records(uuid, text, uuid[]) from public, anon;
grant execute on function public.get_records(uuid, text, uuid[]) to authenticated, service_role;

-- Atomic partial update. Staff: only tables they may change, only their own records where that
-- applies, and never hidden fields (left as they are).
create or replace function public.patch_record(p_business_id uuid, p_table_id text, p_record_id uuid, p_set jsonb, p_unset text[])
returns table (id uuid, data jsonb, created_at timestamptz, updated_at timestamptz)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  s record;
begin
  select * into s from public.record_scope(p_business_id, p_table_id);
  if not s.allowed then
    return;
  end if;
  if not s.can_write then
    raise exception 'Staff can look at these records but not change them' using errcode = '42501';
  end if;
  return query
    update public.records r
       set data = (r.data || (coalesce(p_set, '{}'::jsonb) - s.hidden))
                  - array(select unnest(coalesce(p_unset, '{}'::text[])) except select unnest(s.hidden))
     where r.business_id = p_business_id and r.table_id = p_table_id and r.id = p_record_id
       and (s.own is null or r.created_by = s.own)
    returning r.id, r.data - s.hidden, r.created_at, r.updated_at;
end;
$$;

-- The all-bookings calendar feed link shows every booking: owners and admins only.
drop policy "members read their calendar feeds" on public.calendar_feeds;
create policy "owners and admins read calendar feeds" on public.calendar_feeds
  for select to authenticated using (public.has_role(business_id, '{owner,admin}'));
