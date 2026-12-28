-- Videos posted from a link (Google Drive, Dropbox, a direct download link): read a piece at a time
-- straight from the link, never stored in record-files, so they can be any size YouTube allows.
-- Additive: the app version before this one keeps inserting file_path as before.
alter table public.social_posts add column if not exists source_url text;
alter table public.social_posts alter column file_path drop not null;
alter table public.social_posts drop constraint if exists social_posts_has_source;
alter table public.social_posts add constraint social_posts_has_source check (file_path is not null or source_url is not null);
alter table public.social_posts drop constraint if exists social_posts_source_url_https;
alter table public.social_posts add constraint social_posts_source_url_https check (source_url is null or (source_url like 'https://%' and char_length(source_url) <= 2000));
