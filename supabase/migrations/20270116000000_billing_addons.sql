-- Add-ons on a business's Tailor Waves subscription (extra lines on the same Stripe subscription),
-- e.g. 'ai_apps' to connect Claude, ChatGPT and other AI apps over MCP. Written only by the server
-- from Stripe (webhook or the return from Checkout), like the rest of the row.
alter table public.subscriptions
  add column if not exists addons text[] not null default '{}'
  check (array_position(addons, null) is null and cardinality(addons) <= 10);
