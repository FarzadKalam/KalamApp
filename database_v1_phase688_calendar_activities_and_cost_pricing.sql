-- One transaction per reviewed batch. Only the service role may commit.
-- AI and MCP validate actor, tenant, plan, record and field policy before this call.
begin;
create or replace function public.commit_calendar_activities_v1(
 p_org uuid,p_actor uuid,p_calendar uuid,p_key text,p_groups jsonb
) returns jsonb language plpgsql security invoker set search_path = public as $$
declare
 g jsonb; s jsonb; r uuid; pid uuid; sid uuid; tid uuid; template uuid;
 seq int := 0; pos int; n int := 0; title text; who uuid; role_id_ uuid;
 tasks_ jsonb := '[]'; projects_ jsonb := '[]'; key_ text; kind text;
begin
 if current_user <> 'service_role' and (p_actor is distinct from auth.uid() or p_org is distinct from public.current_org_id()) then
   raise exception 'invalid actor'; end if;
 if p_org is null or p_actor is null or not exists(select 1 from public.user_organization_memberships m
    where m.org_id=p_org and m.user_id=p_actor and m.is_active) then raise exception 'inactive member'; end if;
 if p_key is null or p_key !~ '^[a-f0-9]{64}$' or jsonb_typeof(p_groups) is distinct from 'array'
   or jsonb_array_length(p_groups) not between 1 and 100 or pg_column_size(p_groups)>1600000 then raise exception 'invalid plan'; end if;
 perform 1 from public.content_calendars where id=p_calendar and org_id=p_org for update;
 if not found then raise exception 'calendar unavailable'; end if;
 key_ := 'calendar:'||p_key;
 if exists(select from public.process_runs where org_id=p_org and module_id='content_calendars' and record_id=p_calendar and process_group_id=key_||':1')
   then raise exception 'duplicate plan'; end if;
 for g in select value from jsonb_array_elements(p_groups) loop
   seq:=seq+1; pid:=null; template:=(g->>'template_id')::uuid;
   if nullif(trim(g->>'name'),'') is null or jsonb_typeof(g->'stages') is distinct from 'array' or jsonb_array_length(g->'stages') not between 1 and 30
     or (g->>'start_date')::timestamp >= (g->>'due_date')::timestamp then raise exception 'invalid group'; end if;
   if template is not null and not exists(select from public.process_templates t where t.id=template and t.org_id=p_org and t.is_active is not false)
     then raise exception 'template unavailable'; end if;
   if nullif(g->>'project_name','') is not null then
     insert into public.projects(org_id,name,content_calendar_id,start_date,due_date,created_by,updated_by)
       values(p_org,g->>'project_name',p_calendar,(g->>'start_date')::date,(g->>'due_date')::date,p_actor,p_actor) returning id into pid;
     projects_:=projects_||jsonb_build_array(jsonb_build_object('id',pid,'title',g->>'project_name'));
   end if;
   insert into public.process_runs(org_id,module_id,record_id,template_id,process_name,status,copied_mode,started_at,process_group_id,created_by,updated_by)
    values(p_org,'content_calendars',p_calendar,template,g->>'name','active','auto',now(),key_||':'||seq,p_actor,p_actor) returning id into r;
   pos:=0;
   for s in select value from jsonb_array_elements(g->'stages') loop
     pos:=pos+10; n:=n+1;
     if n>100 or nullif(trim(s->>'name'),'') is null then raise exception 'invalid stage'; end if;
     if (s->>'template_stage_id') is not null and not exists(select from public.process_template_stages t where t.template_id=template and t.id=(s->>'template_stage_id')::uuid)
       then raise exception 'stage unavailable'; end if;
     kind:=s#>>'{assignee,type}'; who:=null; role_id_:=null;
     if kind='user' then
       who:=(s#>>'{assignee,id}')::uuid;
       if not exists(select from public.user_organization_memberships where user_id=who and org_id=p_org and is_active) then raise exception 'invalid user'; end if;
     elsif kind='role' then
       role_id_:=(s#>>'{assignee,id}')::uuid;
       if not exists(select from public.org_roles where id=role_id_ and org_id=p_org) then raise exception 'invalid role'; end if;
     end if;
     title:=case when (s->>'name')=(g->>'name') then g->>'name' else (g->>'name')||' · '||(s->>'name') end;
     insert into public.process_run_stages(process_run_id,template_stage_id,stage_name,sort_order,status,assignee_user_id,assignee_role_id,created_by,updated_by)
      values(r,(s->>'template_stage_id')::uuid,s->>'name',pos,'todo',who,role_id_,p_actor,p_actor) returning id into sid;
     insert into public.tasks(org_id,name,status,priority,task_type,content_calendar_id,content_type,start_date,due_date,project_id,
       process_run_id,process_run_stage_id,source_template_id,source_module_id,source_record_id,related_to_module,sort_order,
       process_group_id,assignee_type,assignee_id,assignee_role_id,recurrence_info,created_by,updated_by)
      values(p_org,title,'todo','medium','فعالیت سازمانی',p_calendar,g->>'content_type',
       (g->>'start_date')::timestamp at time zone 'Asia/Tehran',(g->>'due_date')::timestamp at time zone 'Asia/Tehran',pid,
       r,sid,template,'content_calendars',p_calendar,'content_calendars',pos,key_||':'||seq,kind,who,role_id_,
       jsonb_build_object('process_links',jsonb_build_object('content_calendars',p_calendar),'process_task_custom_fields',coalesce(s->'fields','[]'),
        'process_task_custom_field_values',coalesce(s->'values','{}'),'source','calendar_activity_batch'),p_actor,p_actor) returning id into tid;
     update public.process_run_stages set task_id=tid where id=sid;
     if not found then raise exception 'stage link failed'; end if;
     tasks_:=tasks_||jsonb_build_array(jsonb_build_object('id',tid,'title',title));
   end loop;
 end loop;
 return jsonb_build_object('type','calendar_activity_batch','created_tasks',tasks_,'created_projects',projects_,'calendar_id',p_calendar);
end $$;
revoke all on function public.commit_calendar_activities_v1(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.commit_calendar_activities_v1(uuid,uuid,uuid,text,jsonb) to service_role;

-- A stale approval cannot replace a newer price list or change product defaults.
create or replace function public.commit_ai_cost_price_v1(p_org uuid,p_actor uuid,p_action uuid,p_plan jsonb)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare
 l public.price_lists%rowtype; p public.products%rowtype; a public.ai_action_logs%rowtype;
 idx integer:=(p_plan->>'index')::integer; old_item jsonb; next_item jsonb; result_ jsonb;
begin
 select * into a from public.ai_action_logs where org_id=p_org and id=p_action and status='proposed'
   and action_type='apply_price_adjustment' for update;
 if not found or not exists(select from public.user_organization_memberships where user_id=p_actor and org_id=p_org and is_active)
    or coalesce(a.proposed_payload#>'{payload,cost_plan}',a.proposed_payload->'cost_plan') is distinct from p_plan then raise exception 'invalid approval'; end if;
 select * into l from public.price_lists where org_id=p_org and id=(p_plan->>'list_id')::uuid for update;
 if not found or l.updated_at is distinct from (p_plan->>'list_version')::timestamptz then raise exception 'stale list'; end if;
 select * into p from public.products where org_id=p_org and id=(p_plan->>'product_id')::uuid for update;
 if not found or p.updated_at is distinct from (p_plan->>'product_version')::timestamptz then raise exception 'stale product'; end if;
 old_item:=l.items->idx;
 if old_item is null or old_item->>'product_id' is distinct from p.id::text or idx<0 then raise exception 'invalid item'; end if;
 next_item:=old_item||jsonb_build_object('price',p_plan->'price','buy_price',p_plan->'buy_price',
    'profit_percentage',p_plan->'profit_percentage','is_default_sell_price',p_plan->'is_default_sell_price');
 update public.price_lists set items=jsonb_set(l.items,array[idx::text],next_item,false),updated_by=p_actor,updated_at=now() where org_id=p_org and id=l.id;
 if (p_plan->>'sync')::boolean then
   update public.products set buy_price=(p_plan->>'buy_price')::numeric,sell_price=(p_plan->>'price')::numeric,updated_by=p_actor,updated_at=now()
    where org_id=p_org and id=p.id;
 end if;
 insert into public.changelogs(org_id,module_id,record_id,action,field_name,field_label,old_value,new_value,user_id,record_title,metadata)
 values(p_org,'price_lists',l.id,'update','items','قیمت خرید و فروش',old_item::text,next_item::text,p_actor,l.name,
    jsonb_build_object('agent_key',coalesce(a.agent_key,'sales_leads'),'action_id',p_action,'requested_by',a.created_by));
 result_:=jsonb_build_object('priceListsUpdated',1,'productsUpdated',case when (p_plan->>'sync')::boolean then 1 else 0 end);
 update public.ai_action_logs set status='executed',approval_status='approved',confirmed_by=p_actor,executed_at=now(),result_payload=result_,result=result_
   where id=p_action and org_id=p_org;
 return result_;
end $$;
revoke all on function public.commit_ai_cost_price_v1(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.commit_ai_cost_price_v1(uuid,uuid,uuid,jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
