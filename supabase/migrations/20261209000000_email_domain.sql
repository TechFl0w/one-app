-- Sending from the business's own domain (bookings@theirsalon.com), verified with Resend.
alter table public.business_email
  add column custom_domain text check (custom_domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  add column from_local text not null default 'bookings' check (from_local ~ '^[a-z0-9][a-z0-9._-]{0,40}$'),
  add column resend_domain_id text,
  add column domain_status text check (domain_status in ('pending', 'verified', 'failed'));
