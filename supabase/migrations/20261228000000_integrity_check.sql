-- Launch plan item 15: a nightly check per business that reports what isn't as it should be:
-- values that don't fit their field (wrong kind, unknown option, a link to a record that's gone
-- or isn't this business's, a file outside the business's folder), unique fields with repeats,
-- records of tables no longer in the setup, record files missing from storage, and stored files
-- no record points to. It only reports; fixing is a decision for the owner or support.
-- Server-only: the control center reads it with the service role.

create table public.integrity_findings (
  id          bigint generated always as identity primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  kind        text not null check (kind in ('bad_value', 'duplicate', 'orphan_table', 'missing_file', 'unused_file')),
  table_id    text,
  record_id   uuid,
  field_id    text,
  detail      text not null,
  found_at    timestamptz not null default now()
);
create index integrity_findings_business_idx on public.integrity_findings (business_id, kind);
alter table public.integrity_findings enable row level security;
revoke all on public.integrity_findings from public, anon, authenticated;
grant all on public.integrity_findings to service_role;

create table public.integrity_checks (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  checked_at  timestamptz not null,
  findings    int not null
);
alter table public.integrity_checks enable row level security;
revoke all on public.integrity_checks from public, anon, authenticated;
grant all on public.integrity_checks to service_role;

-- Checks one business and replaces its findings; returns how many there are. Capped per kind so a
-- broken business can't flood the table.
create function public.check_business_integrity(p_business_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  n int;
  cap constant int := 500;
begin
  delete from public.integrity_findings where business_id = p_business_id;

  -- Values that don't fit their field (removed fields' values are kept on purpose: not reported).
  insert into public.integrity_findings (business_id, kind, table_id, record_id, field_id, detail)
  select p_business_id, 'bad_value', r.table_id, r.id, kv.key, p.problem
    from public.records r
    join public.record_fields f on f.business_id = r.business_id and f.table_id = r.table_id
    cross join lateral jsonb_each(r.data) kv
    cross join lateral (select public.record_value_problem(r.business_id, f.fields -> kv.key, kv.value) as problem) p
   where r.business_id = p_business_id and f.fields ? kv.key and p.problem is not null
   limit cap;

  -- Unique fields with repeats (e.g. from before the rule, or a bug).
  insert into public.integrity_findings (business_id, kind, table_id, field_id, detail)
  select p_business_id, 'duplicate', d.table_id, d.field, d.n || ' records share “' || d.ukey || '”'
    from (
      select r.table_id, fs.key as field, public.record_unique_key(fs.value ->> 'type', r.data -> fs.key) as ukey, count(*) as n
        from public.records r
        join public.record_fields f on f.business_id = r.business_id and f.table_id = r.table_id
        cross join lateral jsonb_each(f.fields) fs
       where r.business_id = p_business_id and (fs.value ->> 'unique')::boolean
       group by 1, 2, 3
      having count(*) > 1
    ) d
   where d.ukey is not null
   limit cap;

  -- Records of tables that aren't in the setup any more.
  insert into public.integrity_findings (business_id, kind, table_id, detail)
  select p_business_id, 'orphan_table', r.table_id, count(*) || ' records of a table that isn’t in the setup'
    from public.records r
   where r.business_id = p_business_id
     and not exists (select 1 from public.record_fields f where f.business_id = r.business_id and f.table_id = r.table_id)
   group by r.table_id;

  -- Files records point to that aren't in storage.
  insert into public.integrity_findings (business_id, kind, table_id, record_id, field_id, detail)
  select p_business_id, 'missing_file', x.table_id, x.id, x.field, x.path
    from (
      select r.table_id, r.id, kv.key as field, item ->> 'path' as path
        from public.records r
        join public.record_fields f on f.business_id = r.business_id and f.table_id = r.table_id
        cross join lateral jsonb_each(r.data) kv
        cross join lateral jsonb_array_elements(case jsonb_typeof(kv.value) when 'array' then kv.value when 'object' then jsonb_build_array(kv.value) else '[]'::jsonb end) item
       where r.business_id = p_business_id and f.fields -> kv.key ->> 'type' = 'file' and jsonb_typeof(item -> 'path') = 'string'
    ) x
   where not exists (select 1 from storage.objects o where o.bucket_id = 'record-files' and o.name = x.path)
   limit cap;

  -- Stored record files no record points to (left behind by deletes or failed saves). Only the
  -- folders of the setup's tables: other folders (chat images, the website) have their own owners.
  insert into public.integrity_findings (business_id, kind, table_id, detail)
  select p_business_id, 'unused_file', split_part(o.name, '/', 2), o.name
    from storage.objects o
   where o.bucket_id = 'record-files'
     and split_part(o.name, '/', 1) = p_business_id::text
     and exists (select 1 from public.record_fields f where f.business_id = p_business_id and f.table_id = split_part(o.name, '/', 2))
     and o.created_at < now() - interval '1 day' -- an upload whose record is still being saved
     and not exists (
       select 1 from public.records r
        cross join lateral jsonb_path_query(r.data, 'lax $.**.path') p
        where r.business_id = p_business_id and r.table_id = split_part(o.name, '/', 2)
          and p #>> '{}' = o.name
     )
   limit cap;

  select count(*) into n from public.integrity_findings where business_id = p_business_id;
  insert into public.integrity_checks (business_id, checked_at, findings) values (p_business_id, now(), n)
    on conflict (business_id) do update set checked_at = excluded.checked_at, findings = excluded.findings;
  return n;
end;
$$;
revoke execute on function public.check_business_integrity(uuid) from public, anon, authenticated;
grant execute on function public.check_business_integrity(uuid) to service_role;
