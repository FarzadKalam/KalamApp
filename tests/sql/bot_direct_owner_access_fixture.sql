create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('test.user_id', true), '')::uuid
$$;
create function public.current_org_id() returns uuid language sql stable as $$
  select nullif(current_setting('test.org_id', true), '')::uuid
$$;
create function public.kalam_jsonb_uuid_array(p_value jsonb) returns uuid[] language sql immutable as $$
  select coalesce(array_agg(value::uuid), array[]::uuid[])
  from jsonb_array_elements_text(coalesce(p_value, '[]'::jsonb))
$$;
create table public.profiles (id uuid, org_id uuid, role_id uuid);
create table public.user_organization_memberships (org_id uuid, user_id uuid, is_active boolean, is_owner boolean);
create table public.counterparty_bot_direct_threads (id uuid, org_id uuid, created_by uuid, profile_id uuid, metadata jsonb);
