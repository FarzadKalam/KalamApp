begin;

create table if not exists public.customer_club_level_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  settings jsonb not null,
  revision uuid not null default gen_random_uuid()
);
alter table public.customer_club_level_settings enable row level security;
revoke all on public.customer_club_level_settings from public, anon, authenticated;

alter table public.customers
  add column if not exists club_level_entered_at timestamptz,
  add column if not exists club_level_due_at timestamptz,
  add column if not exists club_level_requires_purchase boolean not null default false;
create index if not exists idx_customers_club_level_due on public.customers(club_level_due_at, org_id, id)
  where club_level_due_at is not null;

create or replace function public._customer_club_levels(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  stored record;
  legacy jsonb;
  options jsonb;
  levels jsonb;
begin
  select * into stored from public.customer_club_level_settings where org_id = p_org;
  if found then return stored.settings || jsonb_build_object('revision', stored.revision); end if;
  select to_jsonb(cs)->'customer_leveling_config' into legacy from public.company_settings cs where cs.org_id = p_org limit 1;
  if legacy is null or legacy in ('null'::jsonb, '{}'::jsonb) then
    select settings->'customer_leveling_config' into legacy from public.integration_settings where org_id = p_org and connection_type = 'site';
  end if;
  select field->'options' into options
  from public.integration_settings i cross join lateral jsonb_array_elements(
    coalesce(i.settings #> '{modules,customers,schema,fields}', '[]'::jsonb)
  ) field where i.org_id = p_org and i.connection_type = 'module_settings' and i.is_active and field->>'key' = 'rank';
  if jsonb_typeof(options) is distinct from 'array' then options := '[]'; end if;
  with presets(key, label, color, purchases, spend, days, position) as (
    values ('normal','عادی','blue',0,0,0,0), ('silver','نقره‌ای','gray',3,30000000,30,1),
           ('gold','طلایی','gold',8,120000000,120,2), ('vip','VIP','purple',15,300000000,365,3)
  ), saved as (
    select distinct on (item->>'value') item->>'value' as key, item->>'label' as label, item->>'color' as color
    from jsonb_array_elements(options) item where nullif(trim(item->>'value'), '') is not null
  ), combined as (
    select coalesce(p.key,s.key) as key, coalesce(nullif(s.label,''),p.label,s.key) as label,
      coalesce(nullif(s.color,''),p.color,'blue') as color, coalesce(p.position,4) as position,
      p.key is null as manual,
      coalesce((legacy->p.key->>'min_purchase_count')::numeric,p.purchases,0) as min_purchase_count,
      coalesce((legacy->p.key->>'min_total_spend')::numeric,p.spend,0) as min_total_spend,
      coalesce((legacy->p.key->>'min_acquaintance_days')::numeric,p.days,0) as min_acquaintance_days
    from presets p full join saved s using (key)
  ) select jsonb_agg(to_jsonb(c) - 'position' || '{"inactivity_days":null}'::jsonb order by position,key) into levels from combined c;
  return jsonb_build_object('enabled',coalesce((legacy->>'enabled')::boolean,true),
    'eligible_statuses',coalesce(legacy->'eligible_statuses','["final","settled","completed"]'::jsonb),'levels',levels);
end;
$$;

create or replace function public.get_customer_club_level_settings()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.current_org_id() is not null and public.current_org_has_plan_feature('customer_club',true)
    then public._customer_club_levels(public.current_org_id()) end;
$$;

create or replace function public._customer_club_can_edit()
returns boolean language sql stable security definer set search_path = public as $$
  select public.current_org_id() is not null and public.current_org_has_plan_feature('customer_club',true)
    and public.current_user_has_role_permission_entry('__customer_club','view')
    and public.current_user_has_role_permission_entry('__customer_club','edit');
$$;

create or replace function public.save_customer_club_level_settings(p_settings jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  org uuid := public.current_org_id();
  previous jsonb;
  level jsonb;
  previous_level jsonb;
  days integer;
begin
  if not public._customer_club_can_edit() then raise exception 'اجازهٔ ویرایش سطح‌بندی را ندارید.'; end if;
  if jsonb_typeof(p_settings->'levels') is distinct from 'array'
    or jsonb_array_length(p_settings->'levels') not between 1 and 100
    or p_settings #>> '{levels,0,key}' is distinct from 'normal'
    or jsonb_typeof(p_settings->'eligible_statuses') is distinct from 'array'
    or jsonb_array_length(p_settings->'eligible_statuses') = 0
    or jsonb_typeof(p_settings->'enabled') is distinct from 'boolean' then raise exception 'تنظیمات سطح‌بندی کامل نیست.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('club-levels:' || org::text,0));
  previous := public._customer_club_levels(org);
  if previous->>'revision' is distinct from nullif(p_settings->>'revision','') then
    raise exception 'سطح‌بندی تغییر کرده است. صفحه را تازه کنید و دوباره تلاش کنید.';
  end if;
  if exists (select 1 from jsonb_array_elements(previous->'levels') p where not exists (
    select 1 from jsonb_array_elements(p_settings->'levels') n where n->>'key' = p->>'key'
  )) then raise exception 'شناسهٔ سطح‌های موجود باید حفظ شود.'; end if;
  if exists (select 1 from jsonb_array_elements(p_settings->'levels') n group by n->>'key' having count(*) > 1) then
    raise exception 'شناسهٔ سطح تکراری است.';
  end if;
  for level in select value from jsonb_array_elements(p_settings->'levels') loop
    select value into previous_level from jsonb_array_elements(previous->'levels') where value->>'key' = level->>'key';
    if coalesce(length(trim(level->>'label')),0) not between 1 and 100
      or coalesce(length(trim(level->>'key')),0) not between 1 and 200
      or (previous_level is null and level->>'key' !~ '^[a-z0-9_]+$')
      or coalesce((level->>'min_purchase_count')::integer,-1) < 0
      or coalesce((level->>'min_acquaintance_days')::integer,-1) < 0
      or coalesce((level->>'min_total_spend')::numeric,-1) < 0 then raise exception 'نام یا معیار سطح نامعتبر است.'; end if;
    days := (level->>'inactivity_days')::integer;
    if days is not null and (days not between 1 and 36500 or level->>'key' = 'normal') then raise exception 'مهلت حفظ سطح نامعتبر است.'; end if;
    if (previous_level->>'inactivity_days')::integer is distinct from days or previous->'enabled' is distinct from p_settings->'enabled' then
      update public.customers set club_level_due_at = case when (p_settings->>'enabled')::boolean and days is not null
        then now() + make_interval(days => days) end
      where org_id = org and rank = level->>'key';
    end if;
  end loop;
  insert into public.customer_club_level_settings(org_id,settings) values (org,p_settings - 'revision')
    on conflict (org_id) do update set settings = excluded.settings, revision = gen_random_uuid();
  return public._customer_club_levels(org);
end;
$$;

create or replace function public._customer_club_level_stats(p_org uuid,p_customer uuid,p_statuses jsonb)
returns table(purchases numeric, spend numeric, days integer,last_purchase date)
language sql stable set search_path = public as $$
  select coalesce(c.previous_system_purchase_count,0) + s.purchases,
         coalesce(c.previous_system_invoice_total,0) + s.spend,
         greatest(0,(now() at time zone 'Asia/Tehran')::date - least(c.previous_system_first_purchase_date,s.first_purchase)),
         greatest(c.previous_system_last_purchase_date,s.last_purchase)
  from public.customers c cross join lateral (
    select count(*) as purchases, coalesce(sum(i.total_invoice_amount),0) as spend,
      min(coalesce(i.invoice_date,i.created_at::date)) as first_purchase,
      max(coalesce(i.invoice_date,i.created_at::date)) as last_purchase
    from public.invoices i where i.org_id = p_org and i.customer_id = p_customer and p_statuses ? i.status
  ) s where c.id = p_customer and c.org_id = p_org;
$$;

create or replace function public._customer_club_level_matches(p_level jsonb,p_count numeric,p_spend numeric,p_days integer)
returns boolean language sql immutable set search_path = public as $$
  select p_count >= (p_level->>'min_purchase_count')::numeric and p_spend >= (p_level->>'min_total_spend')::numeric
    and p_days >= (p_level->>'min_acquaintance_days')::integer;
$$;

create or replace function public._customer_club_evaluate_level(p_org uuid,p_customer uuid,p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  config jsonb;
  client public.customers%rowtype;
  metrics record;
  previous_rank text;
  next_rank text;
  level jsonb;
  level_position bigint;
  inactivity integer;
  due timestamptz;
  requires_purchase boolean;
  previous_level_sync text := current_setting('app.club_level_sync',true);
begin
  if p_org is null or p_customer is null or not public.org_has_plan_feature(p_org,'customer_club',true) then return; end if;
  select * into client from public.customers where org_id = p_org and id = p_customer for update;
  if not found then return; end if;
  config := public._customer_club_levels(p_org);
  if (config->>'enabled')::boolean is not true then return; end if;
  previous_rank := coalesce(client.rank,'normal');
  next_rank := previous_rank;
  requires_purchase := client.club_level_requires_purchase;
  due := client.club_level_due_at;
  select value, ordinality into level, level_position
    from jsonb_array_elements(config->'levels') with ordinality where value->>'key' = previous_rank;
  select * into metrics from public._customer_club_level_stats(p_org,p_customer,config->'eligible_statuses');
  if p_reason = 'inactivity' then
    if due is null or due > now() then return; end if;
    select value->>'key' into next_rank from jsonb_array_elements(config->'levels') with ordinality
      where ordinality < level_position order by ordinality desc limit 1;
    next_rank := coalesce(next_rank,'normal');
    requires_purchase := true;
  elsif p_reason = 'purchase' or (not requires_purchase and coalesce((level->>'manual')::boolean,false) is false) then
    select value->>'key' into next_rank from jsonb_array_elements(config->'levels') with ordinality
      where coalesce((value->>'manual')::boolean,false) is false
        and public._customer_club_level_matches(value,metrics.purchases,metrics.spend,metrics.days)
      order by ordinality desc limit 1;
    next_rank := coalesce(next_rank,'normal');
    if p_reason = 'purchase' then requires_purchase := false; end if;
  end if;
  if p_reason in ('purchase','inactivity','assignment') or next_rank <> previous_rank or due is null then
    select (value->>'inactivity_days')::integer into inactivity
    from jsonb_array_elements(config->'levels') where value->>'key' = next_rank;
    due := case when inactivity is not null then now() + make_interval(days => inactivity) end;
  end if;
  if next_rank is distinct from client.rank or due is distinct from client.club_level_due_at or requires_purchase is distinct from client.club_level_requires_purchase then
    perform set_config('app.club_level_sync','active',true);
    update public.customers set rank = next_rank, club_level_due_at = due, club_level_requires_purchase = requires_purchase,
      club_level_entered_at = case when next_rank <> previous_rank then now() else club_level_entered_at end
    where org_id = p_org and id = p_customer;
    perform set_config('app.club_level_sync',coalesce(previous_level_sync,''),true);
  end if;
  if previous_rank <> next_rank then
    insert into public.customer_club_events(org_id,event_type,title,customer_id,source_table,source_record_id,payload)
    values (p_org,'level_changed','تغییر سطح مشتری',p_customer,'customers',p_customer,
      jsonb_build_object('from',previous_rank,'to',next_rank,'reason',p_reason,
        'from_name',level->>'label','to_name',(select value->>'label' from jsonb_array_elements(config->'levels') where value->>'key'=next_rank)));
  end if;
end;
$$;

create or replace function public.sync_customer_club_rank(p_customer_id uuid)
returns void language sql security definer set search_path = public as $$
  select public._customer_club_evaluate_level(public.current_org_id(),p_customer_id,'recalculate');
$$;

create or replace function public.sync_customer_club_levels(p_customer_ids uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare client uuid; org uuid := public.current_org_id(); processed integer := 0;
begin
  if not public._customer_club_can_edit() then raise exception 'اجازهٔ بازبینی سطح مشتریان را ندارید.'; end if;
  for client in select id from public.customers where org_id = org and id = any(p_customer_ids) order by id loop
    perform public._sync_customer_financial_stats_for_org(org,client);
    perform public._customer_club_evaluate_level(org,client,'recalculate');
    processed := processed + 1;
  end loop;
  return processed;
end;
$$;

create or replace function public._customer_club_level_from_invoice()
returns trigger language plpgsql security definer set search_path = public as $$
declare config jsonb; reason text := 'recalculate';
begin
  if tg_op = 'DELETE' then
    perform public._customer_club_evaluate_level(old.org_id,old.customer_id,reason);
    return old;
  end if;
  config := public._customer_club_levels(new.org_id);
  if config->'eligible_statuses' ? new.status and (tg_op = 'INSERT' or new.customer_id is distinct from old.customer_id
    or not (config->'eligible_statuses' ? old.status)) then reason := 'purchase'; end if;
  perform public._customer_club_evaluate_level(new.org_id,new.customer_id,reason);
  if tg_op = 'UPDATE' and old.customer_id is distinct from new.customer_id then
    perform public._customer_club_evaluate_level(old.org_id,old.customer_id,'recalculate');
  end if;
  return new;
end;
$$;

-- The old trigger combines financial refresh and level calculation. Keep the financial refresh and
-- dispatch the club evaluator after it, with the actual invoice transition as its context.
create or replace function public.sync_customer_financial_stats_from_invoice()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    perform public._sync_customer_financial_stats_for_org(old.org_id,old.customer_id);
    return old;
  end if;
  perform public._sync_customer_financial_stats_for_org(new.org_id,new.customer_id);
  if tg_op = 'UPDATE' and old.customer_id is distinct from new.customer_id then
    perform public._sync_customer_financial_stats_for_org(old.org_id,old.customer_id);
  end if;
  return new;
end;
$$;
drop trigger if exists trg_customer_club_level_from_invoice on public.invoices;
drop trigger if exists trg_sync_customer_club_stats_and_rank_from_invoice on public.invoices;
create trigger trg_customer_club_level_from_invoice after insert or delete or update of status, total_invoice_amount, customer_id, invoice_date
  on public.invoices for each row execute function public._customer_club_level_from_invoice();

create or replace function public._customer_club_level_assignment()
returns trigger language plpgsql security definer set search_path = public as $$
declare config jsonb; days integer;
begin
  if current_setting('app.club_level_sync',true) = 'active' then return new; end if;
  if new.rank is not distinct from old.rank or not public.org_has_plan_feature(new.org_id,'customer_club',true) then return new; end if;
  config := public._customer_club_levels(new.org_id);
  select (value->>'inactivity_days')::integer into days from jsonb_array_elements(config->'levels') where value->>'key' = new.rank;
  new.club_level_entered_at := now();
  new.club_level_requires_purchase := false;
  new.club_level_due_at := case when days is not null and (config->>'enabled')::boolean then now() + make_interval(days => days) end;
  insert into public.customer_club_events(org_id,event_type,title,customer_id,source_table,source_record_id,payload)
  values (new.org_id,'level_changed','تغییر سطح مشتری',new.id,'customers',new.id,jsonb_build_object('from',old.rank,'to',new.rank,'reason','assignment',
    'from_name',(select value->>'label' from jsonb_array_elements(config->'levels') where value->>'key'=old.rank),
    'to_name',(select value->>'label' from jsonb_array_elements(config->'levels') where value->>'key'=new.rank)));
  return new;
end;
$$;
drop trigger if exists trg_customer_club_level_assignment on public.customers;
create trigger trg_customer_club_level_assignment before update of rank on public.customers for each row execute function public._customer_club_level_assignment();

create or replace function public.process_customer_club_inactivity()
returns integer language plpgsql security definer set search_path = public as $$
declare client record; processed integer := 0;
begin
  for client in select id,org_id from public.customers where club_level_due_at <= now()
    and public.org_has_plan_feature(org_id,'customer_club',true) order by club_level_due_at limit 100 for update skip locked loop
    perform public._customer_club_evaluate_level(client.org_id,client.id,'inactivity');
    processed := processed + 1;
  end loop;
  return processed;
end;
$$;

revoke all on function public._customer_club_levels(uuid), public._customer_club_can_edit(),
  public._customer_club_level_stats(uuid,uuid,jsonb), public._customer_club_level_matches(jsonb,numeric,numeric,integer),
  public._customer_club_evaluate_level(uuid,uuid,text), public._customer_club_level_from_invoice(),
  public._customer_club_level_assignment(), public.process_customer_club_inactivity(),
  public.get_customer_club_level_settings(), public.save_customer_club_level_settings(jsonb),
  public.sync_customer_club_levels(uuid[]), public.sync_customer_club_rank(uuid) from public, anon, authenticated;
grant execute on function public.get_customer_club_level_settings(),public.save_customer_club_level_settings(jsonb),public.sync_customer_club_levels(uuid[]) to authenticated;
grant execute on function public.process_customer_club_inactivity() to service_role;

commit;
