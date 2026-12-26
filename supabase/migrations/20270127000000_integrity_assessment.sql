-- Control center › Integrity: a plain-words assessment of each business's findings (severity,
-- explanation, next step), written by the AI after a check whose findings changed, or built in when
-- there's no model. assessment_key says which findings it was written for. Server-only, like the rest.
alter table public.integrity_checks
  add column assessment jsonb,
  add column assessment_key text;
