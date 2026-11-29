-- How a business's emails look (brand colour, logo on/off, sign-off, footer), set in Settings › Email.
alter table public.business_email add column style jsonb not null default '{}'::jsonb;
