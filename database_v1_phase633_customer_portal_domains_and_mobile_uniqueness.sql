begin;

-- Existing duplicate records remain intact. The registry tracks how many
-- customers still use each number, and provides a unique concurrent claim.
lock table public.customers in share row exclusive mode;

create table if not exists public.customer_mobile_claims (
  org_id uuid not null references public.organizations(id) on delete cascade,
  mobile_e164 text not null,
  customer_count integer not null check (customer_count > 0),
  primary key (org_id, mobile_e164)
);
alter table public.customer_mobile_claims enable row level security;
revoke all on public.customer_mobile_claims from public,anon,authenticated;

create or replace function public._customer_mobile_claim_key(value text)
returns text language sql immutable set search_path=public as $$
  select coalesce(public.normalize_iran_mobile_e164(value), case
    when value ~ '^[+0-9۰-۹٠-٩[:space:]().‌-‏‪-‮⁦-⁩-]+$' then
      case when ltrim(value) like '+%' and digits ~ '^[1-9][0-9]{6,14}$' then '+'||digits
           when digits ~ '^00[1-9][0-9]{6,14}$' then '+'||substr(digits,3)
      end
  end)
  from (select public.kalam_normalize_phone_digits(value) as digits) formatted;
$$;
revoke all on function public._customer_mobile_claim_key(text) from public,anon,authenticated;

with registered as (
  select distinct c.org_id, c.id, public._customer_mobile_claim_key(source.mobile) as mobile_e164
  from public.customers c
  cross join lateral (values (c.mobile_1),(c.mobile_2)) source(mobile)
  where c.org_id is not null
)
insert into public.customer_mobile_claims(org_id,mobile_e164,customer_count)
select org_id,mobile_e164,count(*)::integer
from registered where mobile_e164 is not null
group by org_id,mobile_e164
on conflict (org_id,mobile_e164) do update set customer_count=excluded.customer_count;

create or replace function public._synchronize_customer_mobile_claims()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  old_org uuid;
  new_org uuid;
  old_main text;
  old_secondary text;
  new_main text;
  new_secondary text;
  mobile text;
begin
  if tg_op <> 'INSERT' then
    old_org := old.org_id;
    old_main := public._customer_mobile_claim_key(old.mobile_1);
    old_secondary := public._customer_mobile_claim_key(old.mobile_2);
  end if;
  if tg_op <> 'DELETE' then
    new_org := new.org_id;
    new_main := public._customer_mobile_claim_key(new.mobile_1);
    new_secondary := public._customer_mobile_claim_key(new.mobile_2);
  end if;

  if new_org is not null and new_main = new_secondary
    and (new_org is distinct from old_org or new_main is distinct from old_main or new_secondary is distinct from old_secondary)
  then
    raise unique_violation using message='موبایل اصلی و موبایل دوم مشتری باید متفاوت باشند.',
      constraint='customer_mobile_slots_differ';
  end if;

  for mobile in select distinct value from unnest(array[old_main,old_secondary]) item(value)
    where value is not null order by value
  loop
    if old_org is null or (old_org is not distinct from new_org and (mobile=new_main or mobile=new_secondary)) then
      continue;
    end if;
    update public.customer_mobile_claims set customer_count=customer_count-1
      where org_id=old_org and mobile_e164=mobile and customer_count>1;
    if not found then
      delete from public.customer_mobile_claims
        where org_id=old_org and mobile_e164=mobile and customer_count=1;
    end if;
  end loop;

  for mobile in select distinct value from unnest(array[new_main,new_secondary]) item(value)
    where value is not null order by value
  loop
    if new_org is null or (old_org is not distinct from new_org and (mobile=old_main or mobile=old_secondary)) then
      continue;
    end if;
    insert into public.customer_mobile_claims(org_id,mobile_e164,customer_count)
      values(new_org,mobile,1) on conflict do nothing;
    if not found then
      raise unique_violation using message='این شماره موبایل قبلاً در پروندهٔ مشتری دیگری در همین سازمان ثبت شده است.',
        constraint='customer_mobile_unique_per_org';
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function public._synchronize_customer_mobile_claims() from public,anon,authenticated;

drop trigger if exists trg_synchronize_customer_mobile_claims on public.customers;
create trigger trg_synchronize_customer_mobile_claims
  after insert or update of org_id,mobile_1,mobile_2 or delete on public.customers
  for each row execute function public._synchronize_customer_mobile_claims();

-- Keep the RPC signature used by the existing portal actions. Its first
-- parameter now identifies the registered hostname instead of a path segment.
create or replace function public._customer_portal_resolve(p_slug text)
returns uuid language sql stable security definer set search_path=public as $$
  with host as (select lower(trim(p_slug)) as value),
  target as (
    select case when count(*)=1 then (array_agg(s.org_id))[1] end as org_id
    from public.saas_org_settings s cross join host
    where lower(trim(s.resolved_host))=host.value
      and host.value ~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z][a-z0-9-]*$'
      and length(host.value)<=253
      and host.value not in ('tazesystem.ir','www.tazesystem.ir','app.tazesystem.ir',
        'panel.tazesystem.ir','kalam.tazesystem.ir','kalamapp.ir','www.kalamapp.ir')
  )
  select o.id from target join public.organizations o on o.id=target.org_id and o.is_active
  where exists (select 1 from public.integration_settings i
    where i.org_id=o.id and i.connection_type='portal' and i.is_active)
    and public.org_has_plan_feature(o.id,'customer_portal',false);
$$;

create index if not exists idx_customer_portal_registered_host
  on public.saas_org_settings(lower(trim(resolved_host))) where resolved_host is not null;

create or replace function public._customer_portal_settings(p_org uuid)
returns jsonb language sql stable security definer set search_path=public as $$
  select (i.settings - 'portal_slug') || jsonb_build_object('org_name',o.name,'host',lower(trim(s.resolved_host)))
  from public.integration_settings i
  join public.organizations o on o.id=i.org_id and o.is_active
  join public.saas_org_settings s on s.org_id=o.id
  where i.org_id=p_org and i.connection_type='portal' and i.is_active
    and public._customer_portal_resolve(s.resolved_host)=p_org;
$$;

-- The same domain-based path is used for links generated for the club.
create or replace function public.get_customer_club_message_context(p_queue uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare entry public.customer_club_notification_queue%rowtype;
  client public.customers%rowtype; settings jsonb; names jsonb; unused jsonb; next_expiry timestamptz; link_path text;
  event_id uuid; available_count integer;
begin
  select * into entry from public.customer_club_notification_queue where id=p_queue;
  if not found or entry.customer_id is null or not public.org_has_plan_feature(entry.org_id,'customer_club',true) then return '{}'; end if;
  select * into client from public.customers where org_id=entry.org_id and id=entry.customer_id;
  if not found then return '{}'; end if;
  event_id := nullif(entry.context->>'level_event_id','')::uuid;
  select coalesce(jsonb_agg(a.title order by a.issued_at,a.id),'[]') into names
    from public.customer_club_awards a where a.org_id=entry.org_id and a.customer_id=client.id
    and (a.level_event_id=event_id or (entry.context->'award_ids') ? a.id::text);
  if names='[]'::jsonb and entry.context->>'ledger_id' is not null then
    select jsonb_build_array(coalesce(r.name,l.description,'اعتبار باشگاه')) into names
    from public.customer_loyalty_ledger l left join public.customer_loyalty_rules r on r.org_id=l.org_id and r.id=l.rule_id
    where l.org_id=entry.org_id and l.customer_id=client.id and l.id=(entry.context->>'ledger_id')::uuid and l.entry_type='credit';
  end if;
  with available as (
    select a.title,a.expires_at,a.issued_at,a.id::text from public.customer_club_awards a
    left join public.customer_discount_codes c on c.org_id=a.org_id and c.id=a.discount_code_id
    where a.org_id=entry.org_id and a.customer_id=client.id and a.revoked_at is null and a.fulfilled_at is null
      and (a.expires_at is null or a.expires_at>now()) and (a.kind<>'discount' or (c.is_active and not exists (
        select 1 from public.customer_discount_redemptions d where d.org_id=a.org_id and d.discount_code_id=c.id
      ))) and (a.kind<>'credit' or (a.ledger_id is not null and a.value>coalesce((
        select sum(u.amount) from public.customer_club_award_credit_uses u where u.org_id=a.org_id and u.award_id=a.id
      ),0)))
    union all
    select legacy.title,legacy.expires_at,legacy.issued_at,legacy.id
    from public._customer_club_legacy_awards(entry.org_id,client.id) legacy where legacy.status='available'
  )
  select count(*),min(expires_at),coalesce(jsonb_agg(title order by expires_at asc nulls last,issued_at desc,id),'[]')
    into available_count,next_expiry,unused from available;
  settings := public._customer_portal_settings(entry.org_id);
  if settings is not null and client.portal_enabled and client.portal_status in ('invited','active')
    and public._customer_portal_allow(client,'customer_club') then
    link_path:='/portal/rewards';
  end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'issued_names',names,'available_names',unused,'available_count',available_count,'next_expiry_at',next_expiry,
    'link_path',link_path,'host',settings->>'host','level_event_id',event_id,'recipient_mobile',client.mobile_1));
end;
$$;

revoke all on function public._customer_portal_resolve(text),public._customer_portal_settings(uuid),
  public.get_customer_club_message_context(uuid) from public,anon,authenticated;
grant execute on function public.get_customer_club_message_context(uuid) to service_role;

notify pgrst,'reload schema';
commit;
