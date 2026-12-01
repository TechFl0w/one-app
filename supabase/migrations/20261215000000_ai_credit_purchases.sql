-- AI credit bought through Stripe Checkout: one row per paid checkout session (unique, so the
-- return page and the webhook can both record it without adding it twice).
alter table public.ai_credits add column stripe_session_id text unique;
