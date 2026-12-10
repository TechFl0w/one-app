-- The database checks record values against the business's current setup, so a value can only be
-- stored if the app would accept it — whichever path wrote it (the app, an automation, generated
-- code, an import, or someone calling the API directly with their own token).
--
-- Mirrors validateRecordInput (src/engine/records.ts) at the level that matters for integrity:
-- known field, the right kind of value, choices from the field's options, links to records of
-- the same business and the linked table, files in the business's own folder. Only keys a write
-- adds or changes are checked: values of removed fields, and values from before a field changed
-- type, stay as they are (data conversions handle those).

-- Each table's fields, kept from the current blueprint (the blueprint itself can be large: sites,
-- generated code). Server-only.
create table public.record_fields (
  business_id uuid not null references public.businesses (id) on delete cascade,
  table_id    text not null,
  fields      jsonb not null, -- { "<field id>": { "type": …, "multiple": bool, "options": [ids], "to": table id } }
  primary key (business_id, table_id)
);
alter table public.record_fields enable row level security;
revoke all on public.record_fields from public, anon, authenticated;
grant all on public.record_fields to service_role;

create function public.refresh_record_fields(p_business_id uuid, p_json jsonb)
returns void language sql security definer set search_path = '' as $$
  delete from public.record_fields where business_id = p_business_id;
  insert into public.record_fields (business_id, table_id, fields)
  select p_business_id, t->>'id',
         coalesce((select jsonb_object_agg(f->>'id', jsonb_strip_nulls(jsonb_build_object(
                    'type', f->>'type',
                    'multiple', coalesce((f->>'multiple')::boolean, false),
                    'to', f->>'to',
                    'options', (select jsonb_agg(o->>'id') from jsonb_array_elements(case when jsonb_typeof(f->'options') = 'array' then f->'options' else '[]'::jsonb end) o))))
                   from jsonb_array_elements(case when jsonb_typeof(t->'fields') = 'array' then t->'fields' else '[]'::jsonb end) f
                   where f ? 'id'), '{}'::jsonb)
    from jsonb_array_elements(case when jsonb_typeof(p_json->'tables') = 'array' then p_json->'tables' else '[]'::jsonb end) t
   where t ? 'id';
$$;
revoke execute on function public.refresh_record_fields(uuid, jsonb) from public, anon, authenticated;

create function public.blueprint_record_fields()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Blueprints are append-only and the highest version is current.
  if new.version >= coalesce((select max(version) from public.blueprints where business_id = new.business_id), 0) then
    perform public.refresh_record_fields(new.business_id, new.json);
  end if;
  return new;
end;
$$;
revoke execute on function public.blueprint_record_fields() from public, anon, authenticated;
create trigger blueprint_record_fields after insert on public.blueprints
  for each row execute function public.blueprint_record_fields();

-- Existing businesses.
select public.refresh_record_fields(business_id, json) from public.current_blueprints;

-- Why one value doesn't fit its field (null when it does).
create function public.record_value_problem(p_business_id uuid, spec jsonb, v jsonb)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  kind text := spec->>'type';
  multi boolean := coalesce((spec->>'multiple')::boolean, false);
  uuid_re constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  item jsonb;
  max_len int;
begin
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  case kind
    when 'text', 'long_text' then
      if jsonb_typeof(v) <> 'string' then return 'must be text'; end if;
      max_len := case kind when 'text' then 1000 else 20000 end;
      if length(v #>> '{}') > max_len then return 'is too long'; end if;
    when 'phone', 'email' then
      if jsonb_typeof(v) <> 'string' then return 'must be text'; end if;
    when 'person' then
      if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ uuid_re then return 'must be a person id'; end if;
    when 'number', 'money' then
      if jsonb_typeof(v) <> 'number' then return 'must be a number'; end if;
    when 'checkbox' then
      if jsonb_typeof(v) <> 'boolean' then return 'must be true or false'; end if;
    when 'date' then
      if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then return 'must be a date (YYYY-MM-DD)'; end if;
    when 'datetime' then
      if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^\d{4}-\d{2}-\d{2}T' then return 'must be a date and time'; end if;
    when 'status', 'choice' then
      if multi then
        if jsonb_typeof(v) <> 'array' then return 'must be a list of the field''s options'; end if;
        for item in select * from jsonb_array_elements(v) loop
          if jsonb_typeof(item) <> 'string' or not coalesce(spec->'options', '[]'::jsonb) ? (item #>> '{}') then return 'must be a list of the field''s options'; end if;
        end loop;
      elsif jsonb_typeof(v) <> 'string' or not coalesce(spec->'options', '[]'::jsonb) ? (v #>> '{}') then
        return 'must be one of the field''s options';
      end if;
    when 'link' then
      if multi and jsonb_typeof(v) <> 'array' then return 'must be a list of record ids'; end if;
      if not multi and jsonb_typeof(v) <> 'string' then return 'must be a record id'; end if;
      for item in select * from jsonb_array_elements(case when multi then v else jsonb_build_array(v) end) loop
        if jsonb_typeof(item) <> 'string' or (item #>> '{}') !~ uuid_re then return 'must be a record id'; end if;
        -- Only records of this business, in the linked table.
        if not exists (select 1 from public.records r where r.id = (item #>> '{}')::uuid and r.business_id = p_business_id and r.table_id = spec->>'to') then
          return 'links to a record that doesn''t exist';
        end if;
      end loop;
    when 'file' then
      if multi and jsonb_typeof(v) <> 'array' then return 'must be a list of uploaded files'; end if;
      for item in select * from jsonb_array_elements(case when jsonb_typeof(v) = 'array' then v else jsonb_build_array(v) end) loop
        -- Same rule as isBusinessFilePath: <business id>/<table>/<id>/<name>, no tricks.
        if jsonb_typeof(item) <> 'object' or jsonb_typeof(item->'path') <> 'string'
           or split_part(item->>'path', '/', 1) <> p_business_id::text
           or array_length(string_to_array(item->>'path', '/'), 1) <> 4
           or exists (select 1 from unnest(string_to_array(item->>'path', '/')) p where p in ('', '.', '..')) then
          return 'must be a file of this business';
        end if;
      end loop;
    when 'hours' then
      if jsonb_typeof(v) <> 'object' then return 'must be weekly hours'; end if;
    when 'formula', 'rollup' then
      return 'is calculated and cannot be set';
    else
      return null; -- a field type this check doesn't know yet: the app's validation applies
  end case;
  return null;
end;
$$;
revoke execute on function public.record_value_problem(uuid, jsonb, jsonb) from public, anon, authenticated;

create function public.check_record_values()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  spec jsonb;
  k text;
  v jsonb;
  problem text;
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
  end loop;
  return new;
end;
$$;
revoke execute on function public.check_record_values() from public, anon, authenticated;
-- Named to run after records_touch (BEFORE triggers fire in name order), so it checks the final row.
create trigger records_values_check before insert or update on public.records
  for each row execute function public.check_record_values();
