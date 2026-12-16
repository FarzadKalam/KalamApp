-- Bounded retention cleanup for high-volume Instagram webhook logs, expired media cache
-- metadata, and completed outbound jobs. Safe to rerun idempotently.

begin;

create or replace function public.instagram_cleanup_stale_state(
 p_webhook_days integer default 14,
 p_media_cache_days integer default 14,
 p_outbound_days integer default 30,
 p_batch_limit integer default 5000
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
 v_limit integer := greatest(100, least(coalesce(p_batch_limit, 5000), 25000));
 v_webhook_days integer := greatest(3, coalesce(p_webhook_days, 14));
 v_bridge_days integer := greatest(30, coalesce(p_webhook_days, 14) * 4);
 v_media_days integer := greatest(3, coalesce(p_media_cache_days, 14));
 v_outbound_days integer := greatest(7, coalesce(p_outbound_days, 30));
 v_deleted_webhooks integer := 0;
 v_deleted_cache integer := 0;
 v_deleted_outbound integer := 0;
begin
 with stale_webhooks as (
  select id from public.instagram_webhook_events
  where (
   coalesce(event_type, '') not in ('bridge_message', 'bridge_comment', 'bridge_metadata')
   and received_at < now() - make_interval(days => v_webhook_days)
  ) or (
   event_type in ('bridge_message', 'bridge_comment', 'bridge_metadata')
   and received_at < now() - make_interval(days => v_bridge_days)
  )
  order by received_at asc
  limit v_limit
 )
 delete from public.instagram_webhook_events w
 using stale_webhooks s
 where w.id = s.id;
 get diagnostics v_deleted_webhooks = row_count;

 with stale_cache as (
  select id from public.instagram_media_cache
  where status = 'expired'
    and storage_path is null
    and updated_at < now() - make_interval(days => v_media_days)
  order by updated_at asc
  limit v_limit
 )
 delete from public.instagram_media_cache m
 using stale_cache s
 where m.id = s.id;
 get diagnostics v_deleted_cache = row_count;

 with stale_outbound as (
  select id from public.instagram_outbound_jobs
  where status in ('succeeded', 'failed', 'canceled')
    and updated_at < now() - make_interval(days => v_outbound_days)
  order by updated_at asc
  limit v_limit
 )
 delete from public.instagram_outbound_jobs j
 using stale_outbound s
 where j.id = s.id;
 get diagnostics v_deleted_outbound = row_count;

 return jsonb_build_object(
  'deleted_webhooks', v_deleted_webhooks,
  'deleted_expired_cache', v_deleted_cache,
  'deleted_outbound_jobs', v_deleted_outbound
 );
end;
$$;

revoke all on function public.instagram_cleanup_stale_state(integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.instagram_cleanup_stale_state(integer, integer, integer, integer) to service_role;

do $$
begin
 if exists (select 1 from pg_extension where extname = 'pg_cron') then
  if exists (select 1 from cron.job where jobname = 'instagram-retention-cleanup') then
   perform cron.unschedule('instagram-retention-cleanup');
  end if;
  perform cron.schedule(
   'instagram-retention-cleanup',
   '15 2 * * *',
   'select public.instagram_cleanup_stale_state();'
  );
 end if;
end $$;

commit;

