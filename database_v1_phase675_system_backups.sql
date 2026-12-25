-- Phase 675: SaaS Admin system backup catalog and job queue (fail-closed RLS).
-- Idempotent migration.

create table if not exists public.system_backups (
  id uuid primary key default gen_random_uuid(),
  backup_name text not null unique,
  backup_type text not null default 'scheduled'
    check (backup_type in ('scheduled', 'manual', 'pre_restore')),
  storage_target text not null default 'local'
    check (storage_target in ('local', 's3', 'rclone', 'local+offsite')),
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  sha256 text,
  status text not null default 'available'
    check (status in ('available', 'missing', 'corrupted')),
  verify_status text not null default 'unverified'
    check (verify_status in ('unverified', 'verified', 'failed')),
  verified_at timestamptz,
  verify_summary text,
  last_error text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_system_backups_created_at
  on public.system_backups (created_at desc);

create table if not exists public.system_backup_jobs (
  id uuid primary key default gen_random_uuid(),
  job_type text not null
    check (job_type in ('backup_now', 'verify_restore', 'restore')),
  target_backup_id uuid references public.system_backups(id) on delete set null,
  status text not null default 'pending'
    check (status in ('pending', 'running', 'succeeded', 'failed')),
  confirmation_phrase text,
  requested_by uuid references auth.users(id) on delete set null,
  requested_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  result_summary text,
  error_message text,
  constraint chk_system_backup_jobs_restore_confirm
    check (job_type <> 'restore' or (target_backup_id is not null and confirmation_phrase = 'RESTORE')),
  constraint chk_system_backup_jobs_verify_target
    check (job_type <> 'verify_restore' or target_backup_id is not null)
);

create index if not exists idx_system_backup_jobs_status_requested_at
  on public.system_backup_jobs (status, requested_at asc);

create index if not exists idx_system_backup_jobs_requested_at_desc
  on public.system_backup_jobs (requested_at desc);

alter table public.system_backups enable row level security;
alter table public.system_backup_jobs enable row level security;

revoke all on table public.system_backups from public, anon, authenticated;
revoke all on table public.system_backup_jobs from public, anon, authenticated;
grant select on table public.system_backups to authenticated;
grant select on table public.system_backup_jobs to authenticated;

drop policy if exists system_backups_saas_admin_select on public.system_backups;
create policy system_backups_saas_admin_select
  on public.system_backups
  for select
  to authenticated
  using (public.current_user_has_saas_admin_permission());

drop policy if exists system_backup_jobs_saas_admin_select on public.system_backup_jobs;
create policy system_backup_jobs_saas_admin_select
  on public.system_backup_jobs
  for select
  to authenticated
  using (public.current_user_has_saas_admin_permission());

create or replace function public.request_system_backup_job(
  p_job_type text,
  p_target_backup_id uuid default null,
  p_confirmation_phrase text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job_type text := lower(btrim(coalesce(p_job_type, '')));
  v_confirm text := btrim(coalesce(p_confirmation_phrase, ''));
  v_target public.system_backups%rowtype;
  v_active_count integer := 0;
  v_job_id uuid;
begin
  if not public.current_user_has_saas_admin_permission('edit') then
    raise exception 'permission denied' using errcode = '42501';
  end if;

  if v_job_type not in ('backup_now', 'verify_restore', 'restore') then
    raise exception 'invalid_backup_job_type' using errcode = '22023';
  end if;

  if v_job_type in ('verify_restore', 'restore') then
    if p_target_backup_id is null then
      raise exception 'target_backup_required' using errcode = '22023';
    end if;
    select * into v_target
      from public.system_backups
     where id = p_target_backup_id
       and status = 'available';
    if not found then
      raise exception 'backup_not_available' using errcode = 'P0002';
    end if;
  end if;

  if v_job_type = 'restore' and v_confirm <> 'RESTORE' then
    raise exception 'restore_confirmation_required' using errcode = '22023';
  end if;

  select count(*) into v_active_count
    from public.system_backup_jobs
   where status in ('pending', 'running')
     and (
       job_type = 'restore'
       or v_job_type = 'restore'
       or (job_type = v_job_type and target_backup_id is not distinct from p_target_backup_id)
     );

  if v_active_count > 0 then
    raise exception 'backup_job_already_queued' using errcode = '23505';
  end if;

  insert into public.system_backup_jobs (
    job_type,
    target_backup_id,
    status,
    confirmation_phrase,
    requested_by
  )
  values (
    v_job_type,
    p_target_backup_id,
    'pending',
    case when v_job_type = 'restore' then v_confirm else null end,
    auth.uid()
  )
  returning id into v_job_id;

  return jsonb_build_object(
    'success', true,
    'job_id', v_job_id,
    'job_type', v_job_type
  );
end;
$$;

revoke all on function public.request_system_backup_job(text, uuid, text) from public, anon;
grant execute on function public.request_system_backup_job(text, uuid, text) to authenticated;
