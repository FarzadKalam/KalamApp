begin;

CREATE OR REPLACE FUNCTION public.kalam_can_access_bot_direct_thread(p_thread_id uuid, p_org_id uuid DEFAULT NULL::uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_user_id uuid := auth.uid();
  v_org_id uuid := public.current_org_id();
  v_role_id uuid;
  v_thread record;
  v_allowed_users uuid[];
  v_allowed_roles uuid[];
begin
  if v_user_id is null or v_org_id is null or p_thread_id is null then
    return false;
  end if;

  if p_org_id is not null and p_org_id is distinct from v_org_id then
    return false;
  end if;

  select p.role_id
  into v_role_id
  from public.profiles p
  where p.id = v_user_id
    and p.org_id = v_org_id
  limit 1;

  select
    t.created_by,
    t.profile_id,
    coalesce(t.metadata, '{}'::jsonb) as metadata
  into v_thread
  from public.counterparty_bot_direct_threads t
  where t.id = p_thread_id
    and t.org_id = v_org_id
  limit 1;

  if not found then
    return false;
  end if;

  v_allowed_users := public.kalam_jsonb_uuid_array(v_thread.metadata -> 'allowed_user_ids');
  v_allowed_roles := public.kalam_jsonb_uuid_array(v_thread.metadata -> 'allowed_role_ids');

  if coalesce(v_thread.created_by = v_user_id, false)
     or coalesce(v_thread.profile_id = v_user_id, false) then
    return true;
  end if;

  if coalesce(array_length(v_allowed_users, 1), 0) = 0
     and coalesce(array_length(v_allowed_roles, 1), 0) = 0 then
    -- An owner or integration administrator can triage an unassigned inbox item.
    -- A thread with an owner, profile or explicit audience retains its existing ACL.
    return v_thread.created_by is null and v_thread.profile_id is null
      and cardinality(public.kalam_jsonb_uuid_array(v_thread.metadata -> 'allowed_profile_ids')) = 0
      and cardinality(public.kalam_jsonb_uuid_array(v_thread.metadata -> 'user_ids')) = 0
      and cardinality(public.kalam_jsonb_uuid_array(v_thread.metadata -> 'role_ids')) = 0
      and public.current_user_can_manage_org_integrations(false)
      and exists (
        select 1 from public.user_organization_memberships m
        left join public.org_roles r on r.id = m.role_id and r.org_id = m.org_id
        where m.org_id = v_org_id and m.user_id = v_user_id and m.is_active
          and (m.is_owner or m.software_role in ('admin', 'super_admin'))
          and r.permissions #> '{__communications,view}' is distinct from 'false'::jsonb
      );
  end if;

  return v_user_id = any(v_allowed_users)
    or (v_role_id is not null and v_role_id = any(v_allowed_roles));
end;
$$;

revoke all on function public.kalam_can_access_bot_direct_thread(uuid, uuid) from public, anon;
grant execute on function public.kalam_can_access_bot_direct_thread(uuid, uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
