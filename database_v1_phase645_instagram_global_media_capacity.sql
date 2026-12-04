-- Infrastructure worker slots are shared across organizations. Individual jobs
-- retain their existing org ownership and service-only claim interface.
create index if not exists idx_instagram_media_active_worker_lock
 on public.instagram_media_cache(locked_at) where status='processing';

create or replace function public.instagram_claim_media_cache(p_limit integer default 4,p_org uuid default null)
returns setof public.instagram_media_cache
language plpgsql security definer set search_path=public as $$
declare slots integer;
begin
 -- Serialize the capacity decision, not the download. A competing invocation
 -- returns immediately; the durable existing queue supplies the next retry.
 if not pg_try_advisory_xact_lock(hashtextextended('instagram-media-worker-capacity',0)) then return; end if;
 select greatest(0,2-count(*)::integer) into slots
 from public.instagram_media_cache
 where status='processing' and locked_at>=now()-interval '2 minutes';
 if slots=0 then return; end if;
 return query
 with candidates as (
  select id from public.instagram_media_cache
  where attempts<5 and retry_after<=now() and (p_org is null or org_id=p_org)
   and (status in ('pending','failed') or (status='processing' and locked_at<now()-interval '2 minutes'))
  order by priority,retry_after,created_at
  limit least(slots,greatest(1,least(coalesce(p_limit,4),12))) for update skip locked
 )
 update public.instagram_media_cache c
 set status='processing',locked_at=now(),attempts=c.attempts+1,updated_at=now()
 from candidates where c.id=candidates.id returning c.*;
end; $$;
revoke all on function public.instagram_claim_media_cache(integer,uuid) from public,anon,authenticated;
grant execute on function public.instagram_claim_media_cache(integer,uuid) to service_role;
