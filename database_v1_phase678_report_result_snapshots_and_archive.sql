-- Phase 678: Report archive (saved report result snapshots), periodic archive schedule,
-- granular delete permissions for reports and snapshots, and bounded retention cleanup.
-- Strictly fail-closed per-org RLS. All statements are idempotent.

begin;

-- 1) Periodic archive schedule columns on report_definitions (independent of delivery schedule)
alter table public.report_definitions
  add column if not exists archive_last_run_at timestamptz null,
  add column if not exists archive_server_queued_at timestamptz null,
  add column if not exists archive_last_saved_at timestamptz null,
  add column if not exists archive_error text null;

create index if not exists idx_report_definitions_archive_queue
  on public.report_definitions (archive_server_queued_at)
  where archive_server_queued_at is not null and is_active = true;

-- 2) Helper: aligned with phase 674 select scope for report_definitions
create or replace function public.can_user_access_report_definition(p_report_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.report_definitions r
    where r.id = p_report_id
      and r.org_id = public.current_org_id()
      and (
        public.current_user_has_role_permission_entry('__reports'::text, 'view'::text, 'all_reports'::text, true)
        or r.created_by = auth.uid()
        or (
          lower(coalesce(r.config #>> '{schedule,enabled}'::text[], 'false'::text)) = 'true'::text
          and coalesce(r.config #> '{schedule,recipient_user_ids}'::text[], '[]'::jsonb) @> jsonb_build_array((auth.uid())::text)
        )
        or coalesce(r.config -> 'viewer_user_ids'::text, '[]'::jsonb) @> jsonb_build_array((auth.uid())::text)
        or exists (
          select 1
          from public.profiles p
          where p.id = auth.uid()
            and p.org_id = public.current_org_id()
            and p.role_id is not null
            and coalesce(r.config -> 'viewer_role_ids'::text, '[]'::jsonb) @> jsonb_build_array((p.role_id)::text)
        )
      )
  );
$$;

revoke all on function public.can_user_access_report_definition(uuid) from public;
grant execute on function public.can_user_access_report_definition(uuid) to authenticated, service_role;

-- 3) Report result snapshots table (stores compact aggregated summaries, not raw 100k rows)
create table if not exists public.report_result_snapshots (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org_id() references public.organizations(id) on delete cascade,
  report_id uuid not null references public.report_definitions(id) on delete cascade,
  name text not null,
  description text null,
  source text not null default 'manual',
  config_fingerprint text not null default '',
  row_count integer not null default 0,
  payload_bytes integer not null default 0,
  summary_payload jsonb not null default '{}'::jsonb,
  captured_at timestamptz not null default now(),
  expires_at timestamptz null,
  created_by uuid null references auth.users(id) on delete set null,
  updated_by uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_report_result_snapshots_source check (source in ('manual', 'scheduled')),
  constraint chk_report_result_snapshots_row_count check (row_count >= 0),
  constraint chk_report_result_snapshots_payload_bytes check (payload_bytes >= 0 and payload_bytes <= 524288),
  constraint chk_report_result_snapshots_manual_never_expires check (source = 'scheduled' or expires_at is null)
);

-- Stable keyset pagination index for the archive drawer
create index if not exists idx_report_result_snapshots_keyset
  on public.report_result_snapshots (org_id, report_id, captured_at desc, id desc);

create index if not exists idx_report_result_snapshots_source
  on public.report_result_snapshots (org_id, report_id, source, captured_at desc);

create index if not exists idx_report_result_snapshots_expiry
  on public.report_result_snapshots (expires_at)
  where source = 'scheduled' and expires_at is not null;

create index if not exists idx_report_result_snapshots_org_created
  on public.report_result_snapshots (org_id, created_at desc);

drop trigger if exists trg_report_result_snapshots_updated_at on public.report_result_snapshots;
create trigger trg_report_result_snapshots_updated_at
before update on public.report_result_snapshots
for each row execute function public.set_updated_at();

alter table public.report_result_snapshots enable row level security;

revoke all on table public.report_result_snapshots from public, anon;
grant select, insert, update, delete on table public.report_result_snapshots to authenticated;
grant all on table public.report_result_snapshots to service_role;

-- 4) RLS policies on report_result_snapshots (strictly per-org and fail-closed)
drop policy if exists p_report_result_snapshots_select on public.report_result_snapshots;
create policy p_report_result_snapshots_select
  on public.report_result_snapshots
  for select
  using (
    org_id = public.current_org_id()
    and public.current_user_has_role_permission_entry('__reports'::text, 'view'::text, 'hub_page'::text, true)
    and public.current_user_has_role_permission_entry('__reports'::text, 'view'::text, 'archive_view'::text, true)
    and public.can_user_access_report_definition(report_id)
  );

drop policy if exists p_report_result_snapshots_insert_manual on public.report_result_snapshots;
create policy p_report_result_snapshots_insert_manual
  on public.report_result_snapshots
  for insert
  with check (
    org_id = public.current_org_id()
    and source = 'manual'
    and expires_at is null
    and created_by = auth.uid()
    and public.current_user_has_role_permission_entry('__reports'::text, 'view'::text, 'hub_page'::text, true)
    and public.current_user_has_role_permission_entry('__reports'::text, 'view'::text, 'archive_view'::text, true)
    and public.current_user_has_role_permission_entry('__reports'::text, 'view'::text, 'archive_save'::text, true)
    and public.can_user_access_report_definition(report_id)
  );

drop policy if exists p_report_result_snapshots_update on public.report_result_snapshots;
create policy p_report_result_snapshots_update
  on public.report_result_snapshots
  for update
  using (
    org_id = public.current_org_id()
    and public.current_user_has_role_permission_entry('__reports'::text, 'view'::text, 'archive_view'::text, true)
    and public.can_user_access_report_definition(report_id)
    and (
      created_by = auth.uid()
      or (
        public.current_user_has_role_permission_entry('__reports'::text, 'edit'::text, 'builder_page'::text, true)
        and public.current_user_has_role_permission_entry('__reports'::text, 'view'::text, 'all_reports'::text, true)
      )
    )
  )
  with check (
    org_id = public.current_org_id()
    and (source = 'scheduled' or expires_at is null)
    and public.can_user_access_report_definition(report_id)
    and (
      created_by = auth.uid()
      or (
        public.current_user_has_role_permission_entry('__reports'::text, 'edit'::text, 'builder_page'::text, true)
        and public.current_user_has_role_permission_entry('__reports'::text, 'view'::text, 'all_reports'::text, true)
      )
    )
  );

drop policy if exists p_report_result_snapshots_delete on public.report_result_snapshots;
create policy p_report_result_snapshots_delete
  on public.report_result_snapshots
  for delete
  using (
    org_id = public.current_org_id()
    and public.current_user_has_role_permission_entry('__reports'::text, 'view'::text, 'archive_view'::text, true)
    and public.current_user_has_role_permission_entry('__reports'::text, 'delete'::text, 'delete_snapshots'::text, true)
    and public.can_user_access_report_definition(report_id)
  );

-- 5) Align report_definitions DELETE policy with granular delete_reports toggle
drop policy if exists p_report_definitions_delete_manage on public.report_definitions;
create policy p_report_definitions_delete_manage
  on public.report_definitions
  for delete
  using (
    org_id = public.current_org_id()
    and public.current_user_has_role_permission_entry('__reports'::text, 'delete'::text, 'delete_reports'::text, true)
    and (
      public.current_user_has_role_permission_entry('__reports'::text, 'view'::text, 'all_reports'::text, true)
      or created_by = auth.uid()
    )
  );

-- 6) Claim helper for periodic report archive execution
create or replace function public.claim_report_archive_run(
  p_report_id uuid,
  p_expected_last_run_at timestamptz,
  p_claimed_at timestamptz default now()
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rows integer := 0;
begin
  update public.report_definitions
  set
    archive_last_run_at = coalesce(p_claimed_at, now()),
    archive_server_queued_at = null,
    archive_error = null,
    updated_at = now()
  where id = p_report_id
    and is_active = true
    and archive_last_run_at is not distinct from p_expected_last_run_at;

  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

revoke all on function public.claim_report_archive_run(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_report_archive_run(uuid, timestamptz, timestamptz) to service_role;

-- 7) Safe interval queueing: passes interval_at / first_run_at for delivery AND queues archive_schedule
create or replace function public.queue_due_interval_workflows()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_tehran timestamp := v_now at time zone 'Asia/Tehran';
  v_hour integer := extract(hour from v_tehran)::integer;
begin
  update public.workflows w
  set server_queued_at = v_now
  where w.is_active = true
    and w.trigger_type = 'interval'
    and w.server_queued_at is null
    and public.workflow_interval_scheduled_due_at(
      w.last_run_at, w.interval_value::integer, w.interval_unit, w.interval_at,
      w.interval_first_run_at, w.interval_minute, w.interval_day_of_month, v_now
    ) is not null
    and (
      (w.interval_allowed_from_hour is null and w.interval_allowed_to_hour is null)
      or (w.interval_allowed_from_hour is not null and w.interval_allowed_to_hour is not null and (
        (w.interval_allowed_from_hour <= w.interval_allowed_to_hour and v_hour between w.interval_allowed_from_hour and w.interval_allowed_to_hour)
        or (w.interval_allowed_from_hour > w.interval_allowed_to_hour and (v_hour >= w.interval_allowed_from_hour or v_hour <= w.interval_allowed_to_hour))
      ))
      or (w.interval_allowed_from_hour is not null and w.interval_allowed_to_hour is null and v_hour >= w.interval_allowed_from_hour)
      or (w.interval_allowed_from_hour is null and w.interval_allowed_to_hour is not null and v_hour <= w.interval_allowed_to_hour)
    );

  update public.report_definitions r
  set server_queued_at = v_now
  where r.is_active = true
    and r.server_queued_at is null
    and lower(coalesce(r.config->'schedule'->>'enabled', 'false')) = 'true'
    and (
      (jsonb_typeof(coalesce(r.config->'schedule'->'recipient_user_ids', '[]'::jsonb)) = 'array' and jsonb_array_length(coalesce(r.config->'schedule'->'recipient_user_ids', '[]'::jsonb)) > 0)
      or (jsonb_typeof(coalesce(r.config->'schedule'->'bot_group_ids', '[]'::jsonb)) = 'array' and jsonb_array_length(coalesce(r.config->'schedule'->'bot_group_ids', '[]'::jsonb)) > 0)
    )
    and public.workflow_interval_scheduled_due_at(
      r.last_run_at,
      case when coalesce(r.config->'schedule'->>'interval_value', '') ~ '^[0-9]+$' then greatest(1, (r.config->'schedule'->>'interval_value')::integer) else 1 end,
      coalesce(nullif(r.config->'schedule'->>'interval_unit', ''), 'day'),
      nullif(r.config->'schedule'->>'interval_at', ''),
      case when coalesce(r.config->'schedule'->>'first_run_at', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' then (r.config->'schedule'->>'first_run_at')::timestamptz else null end,
      null,
      null,
      v_now
    ) is not null;

  update public.report_definitions r
  set archive_server_queued_at = v_now
  where r.is_active = true
    and r.archive_server_queued_at is null
    and lower(coalesce(r.config->'archive_schedule'->>'enabled', 'false')) = 'true'
    and public.workflow_interval_scheduled_due_at(
      r.archive_last_run_at,
      case when coalesce(r.config->'archive_schedule'->>'interval_value', '') ~ '^[0-9]+$' then greatest(1, (r.config->'archive_schedule'->>'interval_value')::integer) else 1 end,
      case
        when lower(coalesce(r.config->'archive_schedule'->>'interval_unit', 'day')) in ('day', 'week', 'month')
          then lower(r.config->'archive_schedule'->>'interval_unit')
        else 'day'
      end,
      nullif(r.config->'archive_schedule'->>'interval_at', ''),
      case when coalesce(r.config->'archive_schedule'->>'first_run_at', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' then (r.config->'archive_schedule'->>'first_run_at')::timestamptz else null end,
      null,
      null,
      v_now
    ) is not null;

  update public.work_schedules s
  set notification_server_queued_at = v_now
  where s.is_active = true
    and s.status = 'active'
    and s.notification_server_queued_at is null
    and lower(coalesce(s.notification_schedule->>'enabled', 'false')) = 'true'
    and (
      (jsonb_typeof(coalesce(s.notification_schedule->'recipient_user_ids', '[]'::jsonb)) = 'array' and jsonb_array_length(coalesce(s.notification_schedule->'recipient_user_ids', '[]'::jsonb)) > 0)
      or (jsonb_typeof(coalesce(s.notification_schedule->'bot_group_ids', '[]'::jsonb)) = 'array' and jsonb_array_length(coalesce(s.notification_schedule->'bot_group_ids', '[]'::jsonb)) > 0)
    )
    and (s.effective_from is null or s.effective_from <= v_tehran::date)
    and (s.effective_to is null or s.effective_to >= v_tehran::date)
    and public.workflow_interval_scheduled_due_at(
      s.notification_last_run_at,
      case when coalesce(s.notification_schedule->>'interval_value', '') ~ '^[0-9]+$' then greatest(1, (s.notification_schedule->>'interval_value')::integer) else 1 end,
      coalesce(nullif(s.notification_schedule->>'interval_unit', ''), 'day'),
      nullif(s.notification_schedule->>'interval_at', ''),
      case when coalesce(s.notification_schedule->>'first_run_at', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' then (s.notification_schedule->>'first_run_at')::timestamptz else null end,
      null,
      null,
      v_now
    ) is not null;
end;
$$;

revoke all on function public.queue_due_interval_workflows() from public, anon, authenticated;
grant execute on function public.queue_due_interval_workflows() to service_role;

-- 8) Bounded retention cleanup for EXPIRED SCHEDULED snapshots ONLY (also cleans orphaned record_tags)
create or replace function public.cleanup_expired_report_result_snapshots(
  p_batch_limit integer default 2000
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer := greatest(100, least(coalesce(p_batch_limit, 2000), 10000));
  v_deleted_snapshots integer := 0;
  v_deleted_tags integer := 0;
  v_deleted_ids text[];
begin
  with expired as (
    select id
    from public.report_result_snapshots
    where source = 'scheduled'
      and expires_at is not null
      and expires_at <= now()
    order by expires_at asc
    limit v_limit
  ),
  removed as (
    delete from public.report_result_snapshots s
    using expired e
    where s.id = e.id
    returning s.id::text
  )
  select array_agg(id), count(*)::integer
  into v_deleted_ids, v_deleted_snapshots
  from removed;

  if coalesce(array_length(v_deleted_ids, 1), 0) > 0 then
    delete from public.record_tags
    where module_id = 'report_result_snapshots'
      and record_id = any(v_deleted_ids);
    get diagnostics v_deleted_tags = row_count;
  end if;

  return jsonb_build_object(
    'deleted_snapshots', coalesce(v_deleted_snapshots, 0),
    'deleted_record_tags', coalesce(v_deleted_tags, 0)
  );
end;
$$;

revoke all on function public.cleanup_expired_report_result_snapshots(integer) from public, anon, authenticated;
grant execute on function public.cleanup_expired_report_result_snapshots(integer) to service_role;

-- Clean up orphan record_tags if a report_definition is deleted (snapshots cascade automatically)
create or replace function public.cleanup_report_record_tags_after_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.record_tags
  where module_id = 'reports'
    and record_id = old.id::text;
  return old;
end;
$$;

drop trigger if exists trg_report_definitions_cleanup_tags on public.report_definitions;
create trigger trg_report_definitions_cleanup_tags
after delete on public.report_definitions
for each row execute function public.cleanup_report_record_tags_after_delete();

create or replace function public.cleanup_report_snapshot_record_tags_after_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.record_tags
  where module_id = 'report_result_snapshots'
    and record_id = old.id::text;
  return old;
end;
$$;

drop trigger if exists trg_report_result_snapshots_cleanup_tags on public.report_result_snapshots;
create trigger trg_report_result_snapshots_cleanup_tags
after delete on public.report_result_snapshots
for each row execute function public.cleanup_report_snapshot_record_tags_after_delete();

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'report-snapshots-retention-cleanup') then
      perform cron.unschedule('report-snapshots-retention-cleanup');
    end if;
    perform cron.schedule(
      'report-snapshots-retention-cleanup',
      '35 2 * * *',
      'select public.cleanup_expired_report_result_snapshots();'
    );
  end if;
end $$;

commit;
