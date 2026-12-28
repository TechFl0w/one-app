-- Instagram joins YouTube in social_connections (Tailor Waves Meta app, Instagram API with Unified
-- Login). The system-user token goes in Vault through set_social_token, like YouTube's refresh token.
alter table public.social_connections drop constraint social_connections_platform_check;
alter table public.social_connections add constraint social_connections_platform_check check (platform in ('youtube', 'instagram'));
