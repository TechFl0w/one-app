-- Website setup's AI step (filling a first website from the business's own records) is free setup
-- paid by Tailor Waves, capped per business. Its cost is kept here, per business per day
-- (visitor "b_<business id>", kind "setup"), apart from the shop's own AI allowance.
alter table public.public_ai_usage drop constraint if exists public_ai_usage_kind_check;
alter table public.public_ai_usage add constraint public_ai_usage_kind_check check (kind in ('demo', 'pick', 'setup'));
