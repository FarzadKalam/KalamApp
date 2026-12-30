begin;

-- The MCP endpoint checks role, record scope, field permissions and plan before
-- this service-only operation. A repeated start returns the same active run.
create or replace function public.mcp_start_record_process(
  p_org_id uuid, p_actor_id uuid, p_module_id text, p_record_id uuid, p_template_id uuid
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_run_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_org_id is null or p_actor_id is null
    or p_record_id is null or p_template_id is null
    or coalesce(p_module_id, '') !~ '^[a-z][a-z0-9_]{0,63}$' or p_module_id like 'saas\_%' escape '\'
    or not exists (
      select 1 from public.user_organization_memberships m
      join public.organizations o on o.id=m.org_id and o.is_active
      where m.org_id=p_org_id and m.user_id=p_actor_id and m.is_active
    )
    or not public.org_has_plan_feature(p_org_id, 'mcp_access', false)
  then
    raise exception 'دسترسی ایجاد فرآیند تأیید نشد.' using errcode='42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    concat_ws(':', p_org_id, p_module_id, p_record_id, p_template_id), 0
  ));
  if not exists (
    select 1 from public.process_templates t where t.org_id=p_org_id and t.id=p_template_id
      and t.is_active and (t.module_id=p_module_id or p_module_id=any(t.module_ids))
  ) then
    raise exception 'الگو برای رکورد قابل استفاده نیست.' using errcode='42501';
  end if;

  select r.id into v_run_id from public.process_runs r
  where r.org_id=p_org_id and r.module_id=p_module_id and r.record_id=p_record_id
    and r.template_id=p_template_id and r.status='active'
  order by r.created_at desc limit 1;
  if found then return jsonb_build_object('runId', v_run_id, 'created', false); end if;

  perform set_config('request.jwt.claim.sub', p_actor_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub',p_actor_id,'role','service_role')::text, true);
  v_run_id := public.create_process_run_from_template(p_org_id,p_template_id,p_module_id,p_record_id,null,'manual');
  return jsonb_build_object('runId', v_run_id, 'created', true);
end;
$$;

revoke all on function public.mcp_start_record_process(uuid,uuid,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.mcp_start_record_process(uuid,uuid,text,uuid,uuid) to service_role;
notify pgrst, 'reload schema';
commit;
