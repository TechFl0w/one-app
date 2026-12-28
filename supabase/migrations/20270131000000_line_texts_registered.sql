-- A shop's own number (the "Your own local number" add-on) must be registered with the carriers
-- (Canada 10DLC / US A2P 10DLC) before it texts staff. Until a Tailor Waves super admin marks it
-- registered (Control center › Shops), staff texts keep going from Tailor Waves' toll-free number.
-- Written by the server only (whatsapp_lines is read-only to members).
alter table public.whatsapp_lines add column if not exists texts_registered_at timestamptz;
