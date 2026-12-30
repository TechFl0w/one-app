-- Reminder texts: customers can also tick the text box on the business's website contact form
-- (and its landing pages), not only on the booking form. The source says which form.
alter table public.text_consents drop constraint if exists text_consents_source_check;
alter table public.text_consents add constraint text_consents_source_check check (source in ('booking', 'website'));
