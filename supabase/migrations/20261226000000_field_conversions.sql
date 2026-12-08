-- Launch plan item 16: when a field's type (or options, or link target…) changes, existing values
-- are converted in the same transaction as the setup change. The app works out each new value
-- (src/engine/convert.ts) and passes them as p_record_changes: [{id, table, field, before, after}]
-- (no `after` = the value is cleared). A change applies only if the value is still `before`, so a
-- record edited in the meantime is left alone. The applied list is kept on the history entry;
-- undoing that entry puts `before` back wherever the value is still `after`.
--
-- Conversions don't fire automations (they aren't the business's activity) but are audited.
-- An owner/admin could put a crafted list on a history entry and undo it: that only writes their
-- own business's records, which RLS and record validation already let them write.

alter table public.blueprint_history add column record_changes jsonb;

create or replace function public.record_event()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  src text := public.request_source();
begin
  if src in ('system', 'import') then return coalesce(new, old); end if;
  if current_setting('one.field_conversion', true) = 'on' then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and new.data = old.data then return new; end if;
  if tg_op = 'DELETE' and not exists (select 1 from public.businesses where id = old.business_id) then return old; end if;
  insert into public.record_events (business_id, table_id, record_id, kind, before, after, source, depth)
    values (coalesce(new.business_id, old.business_id), coalesce(new.table_id, old.table_id), coalesce(new.id, old.id),
            case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end,
            case when tg_op = 'INSERT' then null else old.data end,
            case when tg_op = 'DELETE' then null else new.data end, src,
            case when src = 'function' then public.request_depth() else 0 end);
  return coalesce(new, old);
end;
$$;

-- Applies value changes for one business; returns the ones that applied. Runs as the caller (RLS).
-- Lives outside the API's schemas: only commit_blueprint_version calls it.
create schema if not exists one_private;
revoke all on schema one_private from public;
grant usage on schema one_private to authenticated, service_role;
create or replace function one_private.apply_record_changes(p_business_id uuid, p_changes jsonb)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  f record;
  applied jsonb := '[]'::jsonb;
  part jsonb;
begin
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) = 0 then
    return applied;
  end if;
  if jsonb_array_length(p_changes) > 50000 then
    raise exception 'too many values to convert at once' using errcode = '54000';
  end if;
  perform set_config('one.field_conversion', 'on', true);
  -- One field at a time, so a record with two converted fields gets both.
  for f in select distinct c ->> 'table' as tbl, c ->> 'field' as fld from jsonb_array_elements(p_changes) c loop
    with ch as (
      select c, (c ->> 'id')::uuid as id, c -> 'before' as before, c -> 'after' as after
        from jsonb_array_elements(p_changes) c
        where c ->> 'table' = f.tbl and c ->> 'field' = f.fld
    ), u as (
      update public.records r
         set data = case when ch.after is null then r.data - f.fld else jsonb_set(r.data, array[f.fld], ch.after) end
        from ch
       where r.business_id = p_business_id and r.table_id = f.tbl and r.id = ch.id
         and r.data -> f.fld is not distinct from ch.before
      returning ch.c
    )
    select coalesce(jsonb_agg(u.c), '[]'::jsonb) into part from u;
    applied := applied || part;
  end loop;
  perform set_config('one.field_conversion', 'off', true);
  return applied;
end;
$$;
revoke execute on function one_private.apply_record_changes(uuid, jsonb) from public;
grant execute on function one_private.apply_record_changes(uuid, jsonb) to authenticated, service_role;

drop function public.commit_blueprint_version(uuid, int, jsonb, text, text, jsonb, jsonb, uuid);
create function public.commit_blueprint_version(
  p_business_id uuid,
  p_expected_version int,
  p_blueprint jsonb,
  p_source text,
  p_summary text,
  p_change_set jsonb,
  p_inverse jsonb,
  p_undoes uuid default null,
  p_record_changes jsonb default null
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  latest int;
  hid uuid;
  undone jsonb;
  restored jsonb := '[]'::jsonb;
  applied jsonb;
begin
  -- Serialize commits per business.
  perform pg_advisory_xact_lock(hashtextextended(p_business_id::text, 0));

  select max(version) into latest from public.blueprints where business_id = p_business_id;
  if latest is null then
    raise exception 'business not found' using errcode = 'P0002';
  end if;
  if latest <> p_expected_version then
    raise exception 'blueprint changed: expected version %, latest is %', p_expected_version, latest
      using errcode = '40001';
  end if;

  if p_source <> 'undo' then
    delete from public.records r
      where r.business_id = p_business_id
        and r.table_id in (
          select op -> 'table' ->> 'id'
            from jsonb_array_elements(coalesce(p_change_set -> 'ops', '[]'::jsonb)) op
            where op ->> 'op' = 'addTable'
        );
  end if;

  -- The new setup first, so record validation checks values against the new fields.
  insert into public.blueprints (business_id, version, json)
    values (p_business_id, latest + 1, p_blueprint);

  -- Undo: put back the values the undone change converted (reversed, so this can be undone too).
  if p_undoes is not null then
    select record_changes into undone from public.blueprint_history
      where id = p_undoes and business_id = p_business_id;
    if undone is not null and jsonb_array_length(undone) > 0 then
      restored := one_private.apply_record_changes(p_business_id, (
        select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', c -> 'id', 'table', c -> 'table', 'field', c -> 'field', 'before', c -> 'after', 'after', c -> 'before')))
          from jsonb_array_elements(undone) c));
    end if;
  end if;
  applied := restored || one_private.apply_record_changes(p_business_id, p_record_changes);

  insert into public.blueprint_history
    (business_id, from_version, to_version, source, summary, change_set, inverse, undoes, record_changes)
    values (p_business_id, latest, latest + 1, p_source, p_summary, p_change_set, p_inverse, p_undoes,
            case when jsonb_array_length(applied) > 0 then applied end)
    returning id into hid;
  return hid;
end;
$$;
revoke execute on function public.commit_blueprint_version(uuid, int, jsonb, text, text, jsonb, jsonb, uuid, jsonb) from public, anon;
grant execute on function public.commit_blueprint_version(uuid, int, jsonb, text, text, jsonb, jsonb, uuid, jsonb) to authenticated, service_role;
