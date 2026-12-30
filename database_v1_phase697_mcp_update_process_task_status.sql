begin;

create or replace function public.mcp_update_process_task_status(
  p_org uuid, p_actor uuid, p_run uuid, p_stage uuid, p_task uuid,
  p_expected_updated_at timestamptz, p_timing jsonb
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_task public.tasks%rowtype;
  v_stage public.process_run_stages%rowtype;
  v_status text := p_timing->>'status';
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_org is null or p_actor is null
    or v_status is null or v_status not in ('todo','in_progress','done','blocked','canceled')
    or not coalesce(public.org_has_plan_feature(p_org, 'mcp_access', false), false)
    or not exists (
      select 1 from public.user_organization_memberships m
      join public.organizations o on o.id=m.org_id and o.is_active
      where m.org_id=p_org and m.user_id=p_actor and m.is_active
    )
  then raise exception 'دسترسی تغییر وضعیت تأیید نشد.' using errcode='42501'; end if;

  select s.* into v_stage from public.process_run_stages s
  join public.process_runs r on r.id=s.process_run_id and r.org_id=p_org and r.status='active'
  where s.id=p_stage and s.process_run_id=p_run and s.task_id=p_task for update of s;
  if not found then raise exception 'مرحلهٔ فعال پیدا نشد.' using errcode='42501'; end if;

  select * into v_task from public.tasks
  where id=p_task and org_id=p_org and process_run_id=p_run and process_run_stage_id=p_stage for update;
  if not found then raise exception 'فعالیت مرتبط پیدا نشد.' using errcode='42501'; end if;
  if v_task.updated_at is distinct from p_expected_updated_at
  then raise exception 'فعالیت هم‌زمان تغییر کرده است.' using errcode='40001'; end if;

  if exists (
    select 1 from (values (v_task.recurrence_info),(v_task.metadata),(v_stage.metadata)) as config(document)
    cross join lateral jsonb_each(case when jsonb_typeof(config.document)='object' then config.document else '{}'::jsonb end) as option(key,value)
    where option.key in ('process_task_custom_fields','process_task_status_options','custom_fields','status_options')
      and option.value not in ('null'::jsonb, '[]'::jsonb, '{}'::jsonb)
  ) then raise exception 'مرحلهٔ سفارشی به بررسی در پنل نیاز دارد.' using errcode='P0001'; end if;

  if v_task.status=v_status and v_stage.status=v_status
  then return jsonb_build_object('stageId',p_stage,'status',v_status,'changed',false); end if;

  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub',p_actor,'role','service_role')::text, true);
  perform set_config('request.headers', jsonb_build_object('x-organization-id',p_org)::text, true);

  update public.tasks set status=v_status,
    completed_at=(p_timing->>'completed_at')::timestamptz,
    actual_end_at=(p_timing->>'actual_end_at')::timestamptz,
    start_date=case when p_timing ? 'start_date' then (p_timing->>'start_date')::timestamptz else start_date end,
    actual_start_at=case when p_timing ? 'actual_start_at' then (p_timing->>'actual_start_at')::timestamptz else actual_start_at end,
    schedule_variance_hours=(p_timing->>'schedule_variance_hours')::numeric,
    updated_by=p_actor, updated_at=now()
  where id=p_task and org_id=p_org
  returning * into v_task;

  perform public.sync_process_run_stage_from_task(p_stage,p_task,v_status,v_task.assignee_id,
    v_task.assignee_role_id,v_task.due_date,coalesce(v_task.actual_start_at,v_task.start_date),v_task.completed_at);
  return jsonb_build_object('stageId',p_stage,'status',v_status,'changed',true);
end;
$$;

revoke all on function public.mcp_update_process_task_status(uuid,uuid,uuid,uuid,uuid,timestamptz,jsonb) from public, anon, authenticated;
grant execute on function public.mcp_update_process_task_status(uuid,uuid,uuid,uuid,uuid,timestamptz,jsonb) to service_role;
notify pgrst, 'reload schema';

commit;
