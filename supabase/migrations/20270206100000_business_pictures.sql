-- Website › Images: every picture a business has stored (website photos, chat attachments, files
-- the assistant uploaded, record photos), newest first, so the owner can see them in one place and
-- put any of them on the website. Runs as the caller: storage's own policies and the membership
-- check below keep it to the caller's business.
create or replace function public.business_pictures(bid uuid)
returns table (path text, size bigint, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select o.name, coalesce((o.metadata ->> 'size')::bigint, 0), o.created_at
  from storage.objects o
  where public.is_member(bid)
    and o.bucket_id = 'record-files'
    and o.name like bid::text || '/%'
    and (coalesce(o.metadata ->> 'mimetype', '') like 'image/%' or o.name ~* '\.(png|jpe?g|gif|webp|avif)$')
  order by o.created_at desc
  limit 600;
$$;

revoke all on function public.business_pictures(uuid) from public, anon;
grant execute on function public.business_pictures(uuid) to authenticated;
