-- Launch plan item 14: a field can be unique ("no two clients with the same email"). The database
-- enforces it per business, table and field, whoever writes. Text and email compare without case
-- or surrounding spaces, phone numbers by their digits, numbers by value. Same-value writes are
-- serialised with an advisory lock, so two at once can't both get in. Turning `unique` on is
-- refused while values are already used more than once.
--
-- The check scans the table's records (no per-field index: fields are data, not columns); fine
-- for the table sizes small businesses have. Revisit with a generated key table if that changes.

-- The per-table field specs a blueprint describes (same shape as record_fields.fields).
create function public.record_fields_from(p_json jsonb)
returns table (table_id text, fields jsonb) language sql immutable set search_path = '' as $$
  select t->>'id',
         coalesce((select jsonb_object_agg(f->>'id', jsonb_strip_nulls(jsonb_build_object(
                    'type', f->>'type',
                    'multiple', coalesce((f->>'multiple')::boolean, false),
                    'to', f->>'to',
                    'unique', case when jsonb_typeof(f->'unique') = 'boolean' and (f->>'unique')::boolean then true end,
                    'options', (select jsonb_agg(o->>'id') from jsonb_array_elements(case when jsonb_typeof(f->'options') = 'array' then f->'options' else '[]'::jsonb end) o))))
                   from jsonb_array_elements(case when jsonb_typeof(t->'fields') = 'array' then t->'fields' else '[]'::jsonb end) f
                   where f ? 'id'), '{}'::jsonb)
    from jsonb_array_elements(case when jsonb_typeof(p_json->'tables') = 'array' then p_json->'tables' else '[]'::jsonb end) t
   where t ? 'id';
$$;
revoke execute on function public.record_fields_from(jsonb) from public, anon, authenticated;

create or replace function public.refresh_record_fields(p_business_id uuid, p_json jsonb)
returns void language sql security definer set search_path = '' as $$
  delete from public.record_fields where business_id = p_business_id;
  insert into public.record_fields (business_id, table_id, fields)
  select p_business_id, table_id, fields from public.record_fields_from(p_json);
$$;
revoke execute on function public.refresh_record_fields(uuid, jsonb) from public, anon, authenticated;

-- What "the same value" means for a unique field (null: no value, never a clash).
create function public.record_unique_key(kind text, v jsonb)
returns text language sql immutable set search_path = '' as $$
  select case
    when v is null or jsonb_typeof(v) = 'null' then null
    when kind in ('number', 'money') and jsonb_typeof(v) = 'number' then (v #>> '{}')::numeric::text
    when jsonb_typeof(v) <> 'string' then null
    when kind = 'phone' then nullif(regexp_replace(v #>> '{}', '[^0-9]', '', 'g'), '')
    else nullif(lower(btrim(v #>> '{}')), '')
  end;
$$;
revoke execute on function public.record_unique_key(text, jsonb) from public, anon, authenticated;

create or replace function public.blueprint_record_fields()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  dup record;
begin
  -- Blueprints are append-only and the highest version is current.
  if new.version >= coalesce((select max(version) from public.blueprints where business_id = new.business_id), 0) then
    -- Fields becoming unique (or changing type while unique) must not already have repeats.
    select n.table_id, f.key as field into dup
      from public.record_fields_from(new.json) n
      cross join lateral jsonb_each(n.fields) f
     where (f.value->>'unique')::boolean
       and not exists (select 1 from public.record_fields o
                        where o.business_id = new.business_id and o.table_id = n.table_id
                          and o.fields -> f.key = f.value)
       and exists (select 1 from public.records r
                    where r.business_id = new.business_id and r.table_id = n.table_id
                      and public.record_unique_key(f.value->>'type', r.data -> f.key) is not null
                    group by public.record_unique_key(f.value->>'type', r.data -> f.key) having count(*) > 1)
     limit 1;
    if found then
      raise exception '% can''t be unique yet: some values are used more than once', dup.field
        using errcode = '23505', detail = 'unique_not_yet:' || dup.table_id || ':' || dup.field;
    end if;
    perform public.refresh_record_fields(new.business_id, new.json);
  end if;
  return new;
end;
$$;
revoke execute on function public.blueprint_record_fields() from public, anon, authenticated;


create or replace function public.check_record_values()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  spec jsonb;
  k text;
  v jsonb;
  problem text;
  ukey text;
begin
  -- Runs before row-level security: refuse another business's rows first, the same way RLS
  -- would, so the messages below can't tell anyone about another business's tables or fields.
  if coalesce(current_setting('role', true), 'none') in ('authenticated', 'anon') and not public.is_member(new.business_id) then
    raise exception 'new row violates row-level security policy for table "records"' using errcode = '42501';
  end if;
  select f.fields into spec from public.record_fields f where f.business_id = new.business_id and f.table_id = new.table_id;
  if spec is null then
    -- The table isn't in the setup (any more): nothing may be added to it, but an untouched row
    -- (e.g. a server-side touch) is fine.
    if tg_op = 'INSERT' or new.data is distinct from old.data then
      raise exception 'Table % isn''t part of this business''s setup', new.table_id using errcode = '23514';
    end if;
    return new;
  end if;
  for k, v in select * from jsonb_each(new.data) loop
    continue when tg_op = 'UPDATE' and old.data -> k is not distinct from v;
    if not spec ? k then
      raise exception 'Unknown field % on %', k, new.table_id using errcode = '23514';
    end if;
    problem := public.record_value_problem(new.business_id, spec -> k, v);
    if problem is not null then
      raise exception '% %', k, problem using errcode = '23514';
    end if;
    if (spec -> k ->> 'unique')::boolean then
      ukey := public.record_unique_key(spec -> k ->> 'type', v);
      if ukey is not null then
        perform pg_advisory_xact_lock(hashtextextended(new.business_id::text || '/' || new.table_id || '/' || k || '/' || ukey, 0));
        if exists (select 1 from public.records r
                    where r.business_id = new.business_id and r.table_id = new.table_id and r.id <> new.id
                      and public.record_unique_key(spec -> k ->> 'type', r.data -> k) = ukey) then
          raise exception '% must be unique: another record already has this value', k
            using errcode = '23505', detail = 'unique:' || new.table_id || ':' || k;
        end if;
      end if;
    end if;
  end loop;
  return new;
end;
$$;
revoke execute on function public.check_record_values() from public, anon, authenticated;
