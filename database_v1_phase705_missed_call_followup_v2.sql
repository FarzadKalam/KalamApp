-- Extends missed_call_followup with answered_back and contact_name resolution.
begin;

drop function if exists public.missed_call_followup(uuid, uuid[]);

create or replace function public.missed_call_followup(p_org_id uuid, p_ids uuid[])
returns table(
  call_log_id uuid,
  phone text,
  called_back boolean,
  answered_back boolean,
  contact_name text
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    m.id as call_log_id,
    m.source_number as phone,
    exists (
      select 1
      from public.voip_call_logs c
      where c.org_id = m.org_id
        and c.direction in ('outgoing', 'outbound')
        and public.kalam_phone_lookup_key(c.destination_number) = public.kalam_phone_lookup_key(m.source_number)
        and coalesce(c.started_at, c.created_at) > coalesce(m.started_at, m.created_at)
        and coalesce(c.started_at, c.created_at) <= now()
        and c.status in ('answered', 'completed', 'missed', 'no_answer', 'ringing', 'busy')
    ) as called_back,
    exists (
      select 1
      from public.voip_call_logs c
      where c.org_id = m.org_id
        and c.direction in ('outgoing', 'outbound')
        and public.kalam_phone_lookup_key(c.destination_number) = public.kalam_phone_lookup_key(m.source_number)
        and coalesce(c.started_at, c.created_at) > coalesce(m.started_at, m.created_at)
        and coalesce(c.started_at, c.created_at) <= now()
        and c.status in ('answered', 'completed')
    ) as answered_back,
    coalesce(
      case
        when m.module_id = 'customers' and m.record_id ~* '^[0-9a-f-]{36}$' then (
          select coalesce(
            nullif(btrim(cu.full_name), ''),
            nullif(btrim(concat_ws(' ', cu.first_name, cu.last_name)), ''),
            nullif(btrim(cu.business_name), '')
          )
          from public.customers cu
          where cu.org_id = m.org_id
            and cu.id = m.record_id::uuid
          limit 1
        )
        when m.module_id = 'employees' and m.record_id ~* '^[0-9a-f-]{36}$' then (
          select coalesce(
            nullif(btrim(em.full_name), ''),
            nullif(btrim(concat_ws(' ', em.first_name, em.last_name)), '')
          )
          from public.employees em
          where em.org_id = m.org_id
            and em.id = m.record_id::uuid
          limit 1
        )
        when m.module_id = 'suppliers' and m.record_id ~* '^[0-9a-f-]{36}$' then (
          select coalesce(
            nullif(btrim(su.business_name), ''),
            nullif(btrim(su.full_name), ''),
            nullif(btrim(concat_ws(' ', su.first_name, su.last_name)), '')
          )
          from public.suppliers su
          where su.org_id = m.org_id
            and su.id = m.record_id::uuid
          limit 1
        )
        else null
      end,
      (
        select coalesce(
          nullif(btrim(cu.full_name), ''),
          nullif(btrim(concat_ws(' ', cu.first_name, cu.last_name)), ''),
          nullif(btrim(cu.business_name), '')
        )
        from public.customers cu
        where cu.org_id = m.org_id
          and public.kalam_phone_lookup_key(m.source_number) <> ''
          and (
            public.kalam_phone_lookup_key(cu.mobile_1) = public.kalam_phone_lookup_key(m.source_number)
            or public.kalam_phone_lookup_key(cu.phone) = public.kalam_phone_lookup_key(m.source_number)
            or public.kalam_phone_lookup_key(cu.mobile_2) = public.kalam_phone_lookup_key(m.source_number)
          )
        limit 1
      ),
      (
        select coalesce(
          nullif(btrim(em.full_name), ''),
          nullif(btrim(concat_ws(' ', em.first_name, em.last_name)), '')
        )
        from public.employees em
        where em.org_id = m.org_id
          and public.kalam_phone_lookup_key(m.source_number) <> ''
          and (
            public.kalam_phone_lookup_key(em.mobile_1) = public.kalam_phone_lookup_key(m.source_number)
            or public.kalam_phone_lookup_key(em.phone) = public.kalam_phone_lookup_key(m.source_number)
            or public.kalam_phone_lookup_key(em.mobile_2) = public.kalam_phone_lookup_key(m.source_number)
          )
        limit 1
      ),
      (
        select coalesce(
          nullif(btrim(su.business_name), ''),
          nullif(btrim(su.full_name), ''),
          nullif(btrim(concat_ws(' ', su.first_name, su.last_name)), '')
        )
        from public.suppliers su
        where su.org_id = m.org_id
          and public.kalam_phone_lookup_key(m.source_number) <> ''
          and (
            public.kalam_phone_lookup_key(su.mobile_1) = public.kalam_phone_lookup_key(m.source_number)
            or public.kalam_phone_lookup_key(su.phone) = public.kalam_phone_lookup_key(m.source_number)
            or public.kalam_phone_lookup_key(su.mobile_2) = public.kalam_phone_lookup_key(m.source_number)
          )
        limit 1
      )
    ) as contact_name
  from public.voip_call_logs m
  where m.org_id = p_org_id
    and (m.org_id = public.current_org_id() or current_user = 'service_role')
    and m.id = any(p_ids[1:100])
    and m.direction in ('incoming', 'inbound')
    and m.status in ('missed', 'no_answer', 'unanswered')
    and nullif(trim(m.source_number), '') is not null;
$$;

revoke all on function public.missed_call_followup(uuid, uuid[]) from public, anon;
grant execute on function public.missed_call_followup(uuid, uuid[]) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
