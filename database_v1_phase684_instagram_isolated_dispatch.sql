-- Existing uncertain sends and their backlog must be reviewed, never replayed
-- on rollout. Adding the column without a default first leaves old rows NULL.
begin;
alter table public.instagram_outbound_jobs add column if not exists isolated_dispatch boolean;
alter table public.instagram_outbound_jobs alter column isolated_dispatch set default true;
create index if not exists instagram_dispatch_queue
  on public.instagram_outbound_jobs (created_at, id)
  where status = 'queued' and isolated_dispatch is true;
create index if not exists instagram_dispatch_account
  on public.instagram_outbound_jobs (org_id, account_id, status, created_at, id)
  where status in ('queued', 'processing');

create or replace function public.instagram_claim_outbound(p_job uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare job public.instagram_outbound_jobs;
begin
  select * into job from public.instagram_outbound_jobs
    where id=p_job and isolated_dispatch is true and status='queued'
      and request_started_at is null and available_at<=now();
  if not found then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('instagram-send:'||job.account_id::text,0));
  -- Preserve the per-page FIFO. A request whose response was lost cannot be
  -- resent, but after the worker lifetime it no longer owns the page lock.
  if exists (
    select 1 from public.instagram_outbound_jobs other
    where other.org_id=job.org_id and other.account_id=job.account_id and other.id<>job.id
      and (
        (other.status='processing' and (other.request_started_at is null
          or other.request_started_at > now()-interval '2 minutes'))
        or (other.status='queued' and other.isolated_dispatch is true
          and (other.created_at,other.id)<(job.created_at,job.id))
      )
  ) then return false; end if;
  update public.instagram_outbound_jobs set status='processing',attempts=attempts+1,updated_at=now()
    where id=p_job and org_id=job.org_id and account_id=job.account_id and status='queued'
      and isolated_dispatch is true and request_started_at is null and available_at<=now();
  return found;
end; $$;
revoke all on function public.instagram_claim_outbound(uuid) from public,anon,authenticated;
grant execute on function public.instagram_claim_outbound(uuid) to service_role;
notify pgrst, 'reload schema';
commit;
