-- Customer-agent turns (WhatsApp/SMS replies) spend the business's AI allowance too. No user
-- makes them, so they're logged by the server (service role) with no user_id. Signed-in users
-- still can't insert such rows: the insert policy requires user_id = current_user_id(), which a
-- null never equals.
alter table public.ai_usage alter column user_id drop not null;
comment on column public.ai_usage.user_id is 'Who ran the turn (Clerk id); null for customer-agent turns logged by the server.';
