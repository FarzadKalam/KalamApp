begin;

-- Reuse the calendar batch writer under the same transaction. Lock the calendar
-- before its ideas so competing approvals cannot create duplicate productions.
create or replace function public.mcp_commit_calendar_ideas(
  p_org uuid, p_actor uuid, p_calendar uuid, p_version timestamptz, p_key text, p_groups jsonb
) returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  v_calendar public.content_calendars%rowtype;
  v_idea public.content_calendar_ideas%rowtype;
  g jsonb;
  result jsonb;
  links jsonb:='[]'::jsonb;
  i integer:=0;
  n integer:=0;
  task_id_ uuid;
  run_id_ uuid;
  group_key text;
  changed integer;
  owner_fallback boolean;
begin
  if current_user <> 'service_role' or p_org is null or p_actor is null
    or jsonb_typeof(p_groups) is distinct from 'array' or jsonb_array_length(p_groups) not between 1 and 100
    or pg_column_size(p_groups)>1600000
    or not coalesce(public.org_has_plan_feature(p_org,'mcp_access',false),false)
    or not coalesce(public.org_has_plan_feature(p_org,'content_calendar',false),false)
    or exists(select 1 from unnest(array['content_calendars','content_calendar_ideas','tasks','process_runs']) as m(key)
      where not coalesce(public.org_has_plan_module(p_org,m.key,false),false))
  then raise exception 'not allowed' using errcode='42501'; end if;

  select m.is_owner and m.role_id is null into owner_fallback
    from public.user_organization_memberships m join public.organizations o on o.id=m.org_id and o.is_active
    where m.user_id=p_actor and m.org_id=p_org and m.is_active;
  if not found then raise exception 'inactive membership' using errcode='42501'; end if;
  perform set_config('request.jwt.claim.sub',p_actor::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'role','service_role')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-organization-id',p_org)::text,true);
  if public.current_org_id() is distinct from p_org or (not coalesce(owner_fallback,false) and exists (
    select 1 from (values ('content_calendar_ideas','view',null),('content_calendar_ideas','edit','status'),
      ('content_calendar_ideas','edit','target_date'),('content_calendar_ideas','edit','related_task_id'),
      ('content_calendars','edit',null),('tasks','create',null),('process_runs','create',null)) as p(m,a,f)
    where not coalesce(public.current_user_has_role_permission_entry(p.m,p.a,p.f,true),false)
  )) then raise exception 'permission changed' using errcode='42501'; end if;

  select * into v_calendar from public.content_calendars where id=p_calendar and org_id=p_org for update;
  if not found or v_calendar.updated_at is distinct from p_version or v_calendar.status not in ('draft','active')
    then raise exception 'calendar changed' using errcode='40001'; end if;
  if (select count(distinct (x#>>'{idea,id}')::uuid) from jsonb_array_elements(p_groups) x)<>jsonb_array_length(p_groups)
    then raise exception 'duplicate idea' using errcode='22023'; end if;
  for g in select value from jsonb_array_elements(p_groups) loop
    select * into v_idea from public.content_calendar_ideas
      where org_id=p_org and content_calendar_id=p_calendar and id=(g#>>'{idea,id}')::uuid for update;
    if not found or v_idea.updated_at is distinct from (g#>>'{idea,updated_at}')::timestamptz
      or v_idea.status<>'approved' or v_idea.related_task_id is not null
      or coalesce(nullif(trim(v_idea.content_type),''),'post') is distinct from g->>'content_type'
      or v_idea.priority is distinct from g#>>'{idea,priority}'
      or nullif(g->>'project_name','') is not null
      or (g->>'start_date')::date<v_calendar.start_date or (g->>'due_date')::date>v_calendar.end_date
      then raise exception 'idea changed' using errcode='40001'; end if;
  end loop;

  result:=public.commit_calendar_activities_v1(p_org,p_actor,p_calendar,p_key,p_groups);
  for g in select value from jsonb_array_elements(p_groups) loop
    i:=i+1;
    group_key:='calendar:'||p_key||':'||i;
    task_id_:=(result->'created_tasks'->n->>'id')::uuid;
    select t.process_run_id into strict run_id_ from public.tasks t where t.org_id=p_org and t.id=task_id_
      and t.content_calendar_id=p_calendar and t.process_group_id=group_key;
    update public.tasks t set priority=g#>>'{idea,priority}',
      description=case when t.id=task_id_ then coalesce(g#>>'{idea,brief}',t.description) else t.description end,
      updated_by=p_actor
      where t.org_id=p_org and t.content_calendar_id=p_calendar and t.process_run_id=run_id_ and t.process_group_id=group_key;
    get diagnostics changed=row_count;
    if changed<>jsonb_array_length(g->'stages') then raise exception 'task link failed'; end if;
    n:=n+changed;
    update public.content_calendar_ideas set related_task_id=task_id_,status='scheduled',
      target_date=(g->>'due_date')::date, updated_by=p_actor,updated_at=now()
      where org_id=p_org and id=(g#>>'{idea,id}')::uuid and content_calendar_id=p_calendar
        and status='approved' and related_task_id is null;
    if not found then raise exception 'idea already scheduled' using errcode='40001'; end if;
    links:=links||jsonb_build_array(jsonb_build_object('idea_id',g#>>'{idea,id}','task_id',task_id_,
      'process_run_id',run_id_,'name',g->>'name','status','scheduled'));
  end loop;
  return jsonb_build_object('calendar_id',p_calendar,'scheduled',i,'created_tasks',result->'created_tasks','links',links);
end;
$$;

revoke all on function public.mcp_commit_calendar_ideas(uuid,uuid,uuid,timestamptz,text,jsonb) from public,anon,authenticated;
grant execute on function public.mcp_commit_calendar_ideas(uuid,uuid,uuid,timestamptz,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
