begin;
create or replace function public.missed_call_followup(p_org_id uuid, p_ids uuid[])
returns table(call_log_id uuid, phone text, called_back boolean)
language sql stable security invoker set search_path = public as $$
  select m.id, m.source_number, exists (
    select 1 from public.voip_call_logs c
    where c.org_id=m.org_id and c.direction in ('outgoing','outbound')
      and public.kalam_phone_lookup_key(case when c.direction='incoming' then c.source_number else c.destination_number end)
          = public.kalam_phone_lookup_key(m.source_number)
      and coalesce(c.started_at,c.created_at)>coalesce(m.started_at,m.created_at)
      and coalesce(c.started_at,c.created_at)<=now()
      and c.status in ('answered','completed','missed','ringing')
  )
  from public.voip_call_logs m
  where m.org_id=p_org_id and (m.org_id=public.current_org_id() or current_user='service_role')
    and m.id=any(p_ids[1:100]) and m.direction in ('incoming','inbound')
    and m.status='missed' and nullif(trim(m.source_number),'') is not null;
$$;
revoke all on function public.missed_call_followup(uuid,uuid[]) from public, anon;
grant execute on function public.missed_call_followup(uuid,uuid[]) to authenticated, service_role;
commit;
