-- Staff and files: a file attached to a detail the owner keeps from staff (or to a record staff
-- can't see) is kept from staff in storage too. Before this, any member could read, list or remove
-- every file in the business's folder, so staff could list the folder and open, say, a signed
-- contract or a pay stub attached to a hidden detail.
--
-- The rule works from what staff can't see, not from what they can, so a file that no record
-- points at yet (one a staff member just uploaded, before the record is saved) still opens for them.

create function public.staff_file_kept(object_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  bid uuid := public.record_file_business(object_name);
  me text := public.current_user_id();
  pat jsonb;
begin
  -- The service role, owners and admins: nothing is kept from them.
  if coalesce(current_setting('role', true), 'none') not in ('authenticated', 'anon') then
    return false;
  end if;
  if bid is null or public.my_role(bid) is distinct from 'staff' then
    return false;
  end if;
  pat := jsonb_build_object('p', object_name);
  return exists (
    select 1
      from public.records r
      left join public.table_access ta on ta.business_id = r.business_id and ta.table_id = r.table_id
     where r.business_id = bid
       -- A quick text match first; the exact check below decides.
       and strpos(r.data::text, object_name) > 0
       and jsonb_path_exists(r.data, '$.** ? (@ == $p)', pat)
       and (
         coalesce(ta.access, 'edit') = 'hidden'
         or (coalesce(ta.access, 'edit') = 'own' and r.created_by is distinct from me)
         or not jsonb_path_exists(r.data - coalesce(ta.hidden, '{}'), '$.** ? (@ == $p)', pat)
       )
  );
end;
$$;
revoke execute on function public.staff_file_kept(text) from public, anon;
grant execute on function public.staff_file_kept(text) to authenticated, service_role;

drop policy "members read their business's record files" on storage.objects;
create policy "members read their business's record files" on storage.objects
  for select to authenticated
  using (bucket_id = 'record-files' and public.is_member(public.record_file_business(name)) and not public.staff_file_kept(name));

drop policy "members remove their business's record files" on storage.objects;
create policy "members remove their business's record files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'record-files' and public.is_member(public.record_file_business(name)) and not public.staff_file_kept(name));
