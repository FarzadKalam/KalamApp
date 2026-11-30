begin;

create table if not exists public.report_user_identity_history (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null,
  display_name text,
  removed_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
alter table public.report_user_identity_history enable row level security;
revoke all on public.report_user_identity_history from public, anon, authenticated;

-- Membership audit entries and any retained profile recycle records can
-- restore names for old reports without looking at another organization's profile.
insert into public.report_user_identity_history (org_id,user_id,display_name,removed_at)
select distinct on (history.org_id,history.user_id) history.org_id,history.user_id,history.display_name,history.removed_at
from (
  select c.org_id,c.record_id::uuid user_id,nullif(btrim(c.record_title),'') display_name,c.created_at removed_at,c.id
  from public.changelogs c
  where c.module_id='profiles' and c.action='delete' and c.metadata->>'scope'='organization_membership'
    and c.record_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  union all
  select r.org_id,r.source_record_id,nullif(btrim(r.record_title),''),r.deleted_at,r.id
  from public.recycle_bin_records r where r.source_table='profiles' and r.module_id in ('profiles','users')
) history join public.organizations o on o.id=history.org_id
order by history.org_id,history.user_id,(history.display_name is null),history.removed_at desc,history.id desc
on conflict (org_id,user_id) do nothing;

create or replace function public.record_report_user_removal()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_table_name='profiles' then
    -- Auth deletion can cascade in either order. Capture the name while the
    -- profile and any remaining memberships are still visible.
    insert into public.report_user_identity_history(org_id,user_id,display_name)
    select m.org_id,old.id,nullif(btrim(old.full_name),'')
    from public.user_organization_memberships m join public.organizations o on o.id=m.org_id
    where m.user_id=old.id
    on conflict (org_id,user_id) do update set
      display_name=coalesce(excluded.display_name,report_user_identity_history.display_name),removed_at=now();
  else
    insert into public.report_user_identity_history(org_id,user_id,display_name)
    select o.id,old.user_id,nullif(btrim(p.full_name),'')
    from public.organizations o left join public.profiles p on p.id=old.user_id
    where o.id=old.org_id
    on conflict (org_id,user_id) do update set
      display_name=coalesce(excluded.display_name,report_user_identity_history.display_name),removed_at=now();
  end if;
  return old;
end;
$$;
revoke all on function public.record_report_user_removal() from public, anon, authenticated;
drop trigger if exists trg_report_membership_removal on public.user_organization_memberships;
create trigger trg_report_membership_removal before delete on public.user_organization_memberships
for each row execute function public.record_report_user_removal();
drop trigger if exists trg_report_profile_removal on public.profiles;
create trigger trg_report_profile_removal before delete on public.profiles
for each row execute function public.record_report_user_removal();

create or replace function public.get_report_user_identities(
  p_user_ids uuid[] default null,
  p_query text default null,
  p_limit integer default 50,
  p_offset integer default 0,
  p_org_id uuid default null
)
returns table(id uuid,display_name text,lifecycle_state text,total_count bigint)
language sql stable security definer set search_path=public as $$
  with context as (
    select case when auth.role()='service_role' then p_org_id else public.current_org_id() end as org_id,
      nullif(translate(lower(btrim(coalesce(p_query,''))),'يىك','ییک'),'') as query
  ),
  requested as (
    select distinct value as id from unnest(p_user_ids[1:100]) value
  ),
  members as (
    select m.user_id as id, nullif(btrim(p.full_name),'') as display_name,
      case when m.is_active then 'active' else 'inactive' end as lifecycle_state
    from context c join public.user_organization_memberships m on m.org_id=c.org_id
    join public.profiles p on p.id=m.user_id
    where p_user_ids is null or m.user_id in (select requested.id from requested)
  ),
  combined as (
    select * from members
    union all
    select h.user_id,h.display_name,'deleted'
    from context c join public.report_user_identity_history h on h.org_id=c.org_id
    where (p_user_ids is null or h.user_id in (select requested.id from requested))
      and not exists (select 1 from public.user_organization_memberships m
        where m.org_id=h.org_id and m.user_id=h.user_id)
  )
  select u.id,u.display_name,u.lifecycle_state,count(*) over()
  from combined u cross join context c
  where p_user_ids is not null or c.query is null
    or strpos(translate(lower(coalesce(u.display_name,'')),'يىك','ییک'),c.query)>0
  order by case u.lifecycle_state when 'active' then 0 when 'inactive' then 1 else 2 end,
    lower(coalesce(u.display_name,'')),u.id
  limit case when p_user_ids is not null then 100 else greatest(1,least(coalesce(p_limit,50),100)) end
  offset case when p_user_ids is not null then 0 else greatest(0,coalesce(p_offset,0)) end;
$$;
revoke all on function public.get_report_user_identities(uuid[],text,integer,integer,uuid) from public,anon,authenticated;
grant execute on function public.get_report_user_identities(uuid[],text,integer,integer,uuid) to authenticated,service_role;

commit;
