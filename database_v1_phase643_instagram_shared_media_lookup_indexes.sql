-- Keep the two bounded shared-card lookups tenant-indexed as archives grow.
-- CONCURRENTLY avoids blocking ordinary inbox writes; do not wrap in BEGIN.
create index concurrently if not exists idx_instagram_social_media_org_provider_media
 on public.instagram_social_media(org_id,provider_media_id);
create index concurrently if not exists idx_instagram_social_media_org_permalink
 on public.instagram_social_media(org_id,permalink);
