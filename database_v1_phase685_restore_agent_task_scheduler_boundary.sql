-- Restore phase 590's boundary while preserving phase 678's archive scheduling.
-- Agent jobs are claimed atomically by enqueue_ai_agent_task_run; touching those
-- rows here trips guard_ai_agent_task_workflow and rolls back every tenant's tick.
-- Keep the guard and all existing due times intact. No explicit replay or dispatch.
begin;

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
    and w.agent_task_config is null
    and w.server_queued_at is null
    and public.workflow_interval_scheduled_due_at(
      w.last_run_at, w.interval_value::integer, w.interval_unit, w.interval_at,
      w.interval_first_run_at, w.interval_minute, w.interval_day_of_month, v_now
    ) >= case
      -- A fixed daily slot from yesterday would evaluate today's records
      -- and send the same reminder again at today's scheduled time.
      when w.interval_unit = 'day' and w.interval_value = 1 and nullif(w.interval_at, '') is not null
        then date_trunc('day', v_now, 'Asia/Tehran')
      else '-infinity'::timestamptz
    end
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

commit;
