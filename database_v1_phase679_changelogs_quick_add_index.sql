-- Phase 679: Partial covering index on changelogs for fast per-user Quick Add usage ranking
-- Reduces Quick Add history scan from ~5.4s (3.8k heap blocks across 2.9M rows) to <2ms index-only scan.

create index if not exists idx_changelogs_org_user_create_created_at
  on public.changelogs (org_id, user_id, created_at desc)
  include (module_id, record_id)
  where action = 'create';
