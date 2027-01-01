-- Card order on boards: owners drag cards into their own order within a column (and to a chosen
-- spot in another column). The order belongs to one grouping field (a board by stage and a board
-- by priority keep their own orders) and to the column the card was in when it was placed: once the
-- card's value changes anywhere else, its old spot no longer applies and it shows at the top again.
-- Kept beside records, not in them, so a reorder isn't a change to the record: no audit entry, no
-- "record updated" automations, no new updated_at.
create table public.record_order (
  record_id   uuid not null references public.records (id) on delete cascade,
  field_id    text not null check (field_id ~ '^fld_[a-z0-9_]{1,60}$'),
  business_id uuid not null references public.businesses (id) on delete cascade,
  table_id    text not null,
  grp         text,
  pos         double precision not null,
  primary key (record_id, field_id)
);
create index record_order_table_idx on public.record_order (business_id, table_id, field_id);
alter table public.record_order enable row level security;
revoke all on public.record_order from public, anon, authenticated;
grant all on public.record_order to service_role;

-- Where these cards sit in their columns, for the ones the caller may see.
create function public.record_positions(p_business_id uuid, p_table_id text, p_field_id text, p_ids uuid[])
returns table (record_id uuid, grp text, pos double precision)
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
    select o.record_id, o.grp, o.pos
      from public.record_order o
      join public.records x on x.id = o.record_id
     where o.business_id = p_business_id and o.table_id = p_table_id and o.field_id = p_field_id
       and o.record_id = any (p_ids[1:1000])
       and (s.own is null or x.created_by = s.own);
end;
$$;
revoke execute on function public.record_positions(uuid, text, text, uuid[]) from public, anon;
grant execute on function public.record_positions(uuid, text, text, uuid[]) to authenticated, service_role;

-- Puts one column's cards in the given order (top first). Only people who may change the table's
-- records; ids of other businesses, tables or (for "only their own" staff) other people's records
-- are skipped.
create function public.set_record_order(p_business_id uuid, p_table_id text, p_field_id text, p_group text, p_ids uuid[])
returns integer
language plpgsql volatile security definer set search_path = ''
as $$
declare
  s record;
  n integer;
begin
  select * into s from public.record_scope(p_business_id, p_table_id);
  if not s.allowed then
    return 0;
  end if;
  if not s.can_write then
    raise exception 'Staff can look at these records but not change them' using errcode = '42501';
  end if;
  if p_field_id is null or p_field_id !~ '^fld_[a-z0-9_]{1,60}$' then
    raise exception 'invalid field %', p_field_id using errcode = '22023';
  end if;
  insert into public.record_order as o (record_id, field_id, business_id, table_id, grp, pos)
  select x.id, p_field_id, p_business_id, p_table_id, nullif(p_group, ''), i.ord
    from (select distinct on (u.id) u.id, u.ord
            from unnest(coalesce(p_ids, '{}'::uuid[])) with ordinality as u(id, ord)
           order by u.id, u.ord) i
    join public.records x on x.id = i.id
   where i.ord <= 1000
     and x.business_id = p_business_id and x.table_id = p_table_id
     and (s.own is null or x.created_by = s.own)
  on conflict (record_id, field_id) do update set grp = excluded.grp, pos = excluded.pos;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.set_record_order(uuid, text, text, text, uuid[]) from public, anon;
grant execute on function public.set_record_order(uuid, text, text, text, uuid[]) to authenticated, service_role;
