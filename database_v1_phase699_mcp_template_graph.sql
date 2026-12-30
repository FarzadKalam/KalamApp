begin;

-- Only the validated MCP command can submit a graph. Lock both the template
-- and its stage snapshot. Existing stage IDs, instructions and metadata survive.
create or replace function public.mcp_save_template_graph(
  p_org uuid, p_actor uuid, p_template uuid, p_expected timestamptz,
  p_snapshot jsonb, p_stages jsonb, p_graph jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_template public.process_templates%rowtype;
  v_old jsonb;
  v_stage jsonb;
  v_id uuid;
  v_metadata jsonb;
  v_order integer := 0;
  v_version timestamptz;
begin
  if auth.role() is distinct from 'service_role' or p_org is null or p_actor is null
    or not coalesce(public.org_has_plan_feature(p_org,'mcp_access',false),false)
    or not exists(select 1 from public.user_organization_memberships m
      join public.organizations o on o.id=m.org_id and o.is_active
      where m.org_id=p_org and m.user_id=p_actor and m.is_active)
    or jsonb_typeof(p_stages) is distinct from 'array' or jsonb_array_length(p_stages) not between 1 and 100
    or jsonb_typeof(p_graph->'lanes') is distinct from 'array'
    or jsonb_array_length(p_graph->'lanes') not between 1 and 30
    or (jsonb_array_length(p_graph->'lanes')>1 and not coalesce(public.org_has_plan_feature(p_org,'multi_lane_processes',false),false))
  then raise exception 'invalid template command' using errcode='42501'; end if;
  perform set_config('request.jwt.claim.sub',p_actor::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'role','service_role')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-organization-id',p_org)::text,true);
  select * into v_template from public.process_templates where org_id=p_org and id=p_template for update;
  if not found or v_template.updated_at is distinct from p_expected then
    raise exception 'template changed' using errcode='40001';
  end if;
  perform 1 from public.process_template_stages where template_id=p_template order by id for update;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'version',updated_at) order by id),'[]') into v_old
    from public.process_template_stages where template_id=p_template;
  if v_old is distinct from p_snapshot or exists (
    select 1 from public.process_template_stages s where s.template_id=p_template
      and (select count(*) from jsonb_array_elements(p_stages) x where (x->>'id')::uuid=s.id)<>1
  ) then raise exception 'stages changed' using errcode='40001'; end if;
  -- Make room for reordering stages with identical names under the unique index.
  with ordered as (select id, row_number() over(order by id) as n from public.process_template_stages where template_id=p_template)
  update public.process_template_stages s set sort_order=-1000000-ordered.n from ordered where s.id=ordered.id;
  for v_stage in select value from jsonb_array_elements(p_stages) loop
    v_order:=v_order+10;
    v_id:=(v_stage->>'id')::uuid;
    v_metadata:=jsonb_build_object('process_graph',p_graph,'process_node_key',v_stage->>'nodeKey','process_lane_key',v_stage->>'laneKey');
    if v_id is null then
      insert into public.process_template_stages(template_id,stage_name,sort_order,process_node_key,process_lane_key,metadata)
        values(p_template,v_stage->>'name',v_order,v_stage->>'nodeKey',v_stage->>'laneKey',v_metadata);
    else
      update public.process_template_stages set stage_name=v_stage->>'name', sort_order=v_order,
        process_node_key=v_stage->>'nodeKey',process_lane_key=v_stage->>'laneKey',
        metadata=metadata||v_metadata,updated_at=now()
        where id=v_id and template_id=p_template;
      if not found then raise exception 'invalid stage' using errcode='42501'; end if;
    end if;
  end loop;
  update public.process_templates set updated_at=now(),updated_by=p_actor
    where id=p_template and org_id=p_org returning updated_at into v_version;
  return jsonb_build_object('saved',true,'stageCount',jsonb_array_length(p_stages),'updatedAt',v_version);
end;
$$;
revoke all on function public.mcp_save_template_graph(uuid,uuid,uuid,timestamptz,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.mcp_save_template_graph(uuid,uuid,uuid,timestamptz,jsonb,jsonb,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
