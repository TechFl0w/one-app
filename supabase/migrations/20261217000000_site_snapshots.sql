-- Static HTML of a website's custom sections (docs/generated-code.md › Websites in any look):
-- rendered in the owner's sandboxed preview, sanitized on the server, and served on the public
-- site as real HTML so search engines read it and it shows before the live section loads.
-- `key` is a hash of the section's code and settings; a snapshot whose key no longer matches is ignored.
create table public.site_snapshots (
  business_id uuid not null references public.businesses (id) on delete cascade,
  section_id  text not null check (section_id ~ '^sec_[a-z0-9_]{1,40}$'),
  key         text not null check (length(key) = 64),
  html        text not null check (length(html) <= 400000),
  updated_at  timestamptz not null default now(),
  primary key (business_id, section_id)
);
alter table public.site_snapshots enable row level security;
create policy "owners and admins manage site snapshots" on public.site_snapshots
  for all to authenticated
  using (public.has_role(business_id, '{owner,admin}')) with check (public.has_role(business_id, '{owner,admin}'));
-- Public visitors never query this table directly; the site page reads it with the service role.
