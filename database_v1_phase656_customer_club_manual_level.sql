begin;

-- 1) منبع سطح مشتری: خودکار یا دستی. تغییر دستی تا انقضای سطح معتبر می‌ماند و خرید/بازبینی خودکار آن را پایین نمی‌آورد.
alter table public.customers
  add column if not exists club_level_source text not null default 'auto';
alter table public.customers drop constraint if exists customers_club_level_source_check;
alter table public.customers add constraint customers_club_level_source_check check (club_level_source in ('auto','manual'));

-- 2) مهلت طرح: از همین لحظه (یا آخرین فاکتور اگر بعد از آن باشد) + روزهای افت/مهلت سطح.
create or replace function public._customer_club_level_due(p_org uuid,p_customer uuid,p_days integer,p_statuses jsonb)
returns timestamptz language plpgsql stable security definer set search_path = public as $$
declare m record;
begin
  if p_days is null then return null; end if;
  select * into m from public._customer_club_level_stats(p_org,p_customer,p_statuses);
  if m.last_purchase is null then return now() + make_interval(days => p_days); end if;
  return greatest(now(), (m.last_purchase::timestamp at time zone 'Asia/Tehran')) + make_interval(days => p_days);
end;
$$;

-- 3) روزهای همکاری: فاصلهٔ اولین تا آخرین فاکتور (با احتساب سوابق قبل از سیستم).
create or replace function public._customer_club_level_cooperation_days(p_org uuid,p_customer uuid,p_statuses jsonb)
returns integer language plpgsql stable security definer set search_path = public as $$
declare f date; l date;
begin
  select least(c.previous_system_first_purchase_date, s.first_purchase), greatest(c.previous_system_last_purchase_date, s.last_purchase)
    into f, l
  from public.customers c cross join lateral (
    select min(coalesce(i.invoice_date,i.created_at::date)) as first_purchase,
           max(coalesce(i.invoice_date,i.created_at::date)) as last_purchase
    from public.invoices i where i.org_id = p_org and i.customer_id = p_customer and p_statuses ? i.status
  ) s
  where c.id = p_customer and c.org_id = p_org;
  if f is null or l is null then return null; end if;
  return greatest(0, l - f);
end;
$$;

-- 4) شرط‌های آشنایی و همکاری اختیاری هستند: مقدار خالی (null) نادیده گرفته می‌شود.
drop function if exists public._customer_club_level_matches(jsonb,numeric,numeric,integer);
create or replace function public._customer_club_level_matches(p_level jsonb,p_count numeric,p_spend numeric,p_days integer,p_cooperation integer default null)
returns boolean language sql immutable set search_path = public as $$
  select p_count >= (p_level->>'min_purchase_count')::numeric and p_spend >= (p_level->>'min_total_spend')::numeric
    and (p_level->>'min_acquaintance_days' is null or coalesce(p_days,-1) >= (p_level->>'min_acquaintance_days')::integer)
    and (p_level->>'min_cooperation_days' is null or coalesce(p_cooperation,-1) >= (p_level->>'min_cooperation_days')::integer);
$$;

-- 5) ارزیابی سطح: تغییر دستی فعال در برابر خرید/بازبینی محافظت می‌شود تا انقضا.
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
  cooperation integer;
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

  -- سطح دستی فعال: خرید/بازبینی فقط مهلت را از آخرین فاکتور تمدید می‌کند و سطح را تغییر نمی‌دهد.
  if p_reason <> 'inactivity' and client.club_level_source = 'manual' and (client.club_level_due_at is null or client.club_level_due_at > now()) then
    select (value->>'inactivity_days')::integer into inactivity
    from jsonb_array_elements(config->'levels') where value->>'key' = previous_rank;
    perform set_config('app.club_level_sync','active',true);
    update public.customers set club_level_due_at = public._customer_club_level_due(p_org,p_customer,inactivity,config->'eligible_statuses')
    where org_id = p_org and id = p_customer;
    perform set_config('app.club_level_sync',coalesce(previous_level_sync,''),true);
    return;
  end if;

  cooperation := public._customer_club_level_cooperation_days(p_org,p_customer,config->'eligible_statuses');
  if p_reason = 'inactivity' then
    if due is null or due > now() then return; end if;
    select value->>'key' into next_rank from jsonb_array_elements(config->'levels') with ordinality
      where ordinality < level_position order by ordinality desc limit 1;
    next_rank := coalesce(next_rank,'normal');
    requires_purchase := true;
  elsif p_reason = 'purchase' or (not requires_purchase and coalesce((level->>'manual')::boolean,false) is false) then
    select value->>'key' into next_rank from jsonb_array_elements(config->'levels') with ordinality
      where coalesce((value->>'manual')::boolean,false) is false
        and public._customer_club_level_matches(value,metrics.purchases,metrics.spend,metrics.days,cooperation)
      order by ordinality desc limit 1;
    next_rank := coalesce(next_rank,'normal');
    if p_reason = 'purchase' then requires_purchase := false; end if;
  end if;
  if p_reason in ('purchase','inactivity','assignment') or next_rank <> previous_rank or due is null then
    select (value->>'inactivity_days')::integer into inactivity
    from jsonb_array_elements(config->'levels') where value->>'key' = next_rank;
    due := case when inactivity is not null then now() + make_interval(days => inactivity) end;
  end if;
  if next_rank is distinct from client.rank or due is distinct from client.club_level_due_at
    or requires_purchase is distinct from client.club_level_requires_purchase or client.club_level_source <> 'auto' then
    perform set_config('app.club_level_sync','active',true);
    update public.customers set rank = next_rank, club_level_due_at = due, club_level_requires_purchase = requires_purchase,
      club_level_source = 'auto',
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

-- 6) تغییر دستی سطح (از نوار وضعیت یا فرم مشتری): فقط برای سطح‌های با «اجازه تغییر دستی».
create or replace function public._customer_club_level_assignment()
returns trigger language plpgsql security definer set search_path = public as $$
declare config jsonb; lvl jsonb; manual boolean; reason text;
begin
  if current_setting('app.club_level_sync',true) = 'active' then return new; end if;
  if new.rank is not distinct from old.rank or not public.org_has_plan_feature(new.org_id,'customer_club',true) then return new; end if;
  config := public._customer_club_levels(new.org_id);
  select value into lvl from jsonb_array_elements(config->'levels') where value->>'key' = new.rank;
  manual := coalesce((lvl->>'manual_assign_allowed')::boolean,false);
  reason := case when manual then 'manual' else 'assignment' end;
  new.club_level_entered_at := now();
  new.club_level_requires_purchase := false;
  new.club_level_source := case when manual then 'manual' else 'auto' end;
  new.club_level_due_at := case when (config->>'enabled')::boolean and (lvl->>'inactivity_days') is not null
    then public._customer_club_level_due(new.org_id,new.id,(lvl->>'inactivity_days')::integer,config->'eligible_statuses') end;
  insert into public.customer_club_events(org_id,event_type,title,customer_id,source_table,source_record_id,payload)
  values (new.org_id,'level_changed','تغییر سطح مشتری',new.id,'customers',new.id,jsonb_build_object('from',old.rank,'to',new.rank,'reason',reason,
    'from_name',(select value->>'label' from jsonb_array_elements(config->'levels') where value->>'key'=old.rank),
    'to_name',(select value->>'label' from jsonb_array_elements(config->'levels') where value->>'key'=new.rank)));
  return new;
end;
$$;

-- 7) پیام‌های سطح: کلید جدید «ارتقای دستی» و رویداد جداگانه برای آن.
create or replace function public.save_customer_club_level_message_config(p_level_key text, p_notifications jsonb, p_expected jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  org uuid := public.current_org_id();
  levels jsonb;
  stored jsonb;
begin
  if public._customer_club_can_edit() is not true then
    raise exception 'اجازهٔ ویرایش پیام‌های سطح را ندارید.' using errcode='42501';
  end if;
  if jsonb_typeof(p_notifications) is distinct from 'object' or length(p_notifications::text)>262144 then
    raise exception 'تنظیم پیام معتبر نیست.';
  end if;
  if exists (select 1 from jsonb_each(p_notifications) n where n.key not in ('promotion','downgrade','manual_promotion')
    or jsonb_typeof(n.value->'enabled') is distinct from 'boolean'
    or jsonb_typeof(n.value->'actions') is distinct from 'array') then
    raise exception 'تنظیم پیام معتبر نیست.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('club-levels:' || org::text,0));
  levels := public._customer_club_levels(org);
  if not exists (select 1 from jsonb_array_elements(levels->'levels') l where l->>'key'=p_level_key) then
    raise exception 'ابتدا سطح را ذخیره کنید.';
  end if;
  insert into public.customer_club_level_settings(org_id,settings)
  values(org,levels-'revision') on conflict(org_id) do nothing;
  select notifications into stored from public.customer_club_level_settings where org_id=org for update;
  if public._customer_club_level_message_config(stored,p_level_key) is distinct from p_expected then
    raise exception 'پیام‌های این سطح تغییر کرده‌اند. صفحه را تازه کنید و دوباره تلاش کنید.';
  end if;
  update public.customer_club_level_settings
  set notifications=jsonb_set(stored,'{by_level}',coalesce(stored->'by_level','{}') || jsonb_build_object(p_level_key,p_notifications))
  where org_id=org;
end;
$$;

-- 8) رویداد سطح: تغییر دستی ارتقا، پیام «ارتقای دستی» را می‌فرستد؛ بقیه مثل قبل.
create or replace function public._customer_club_level_awards()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  rule public.customer_loyalty_rules%rowtype;
  settings jsonb;
  client public.customers%rowtype;
  previous_level record;
  current_level record;
  level_event_type text;
  event_key text;
begin
  if new.event_type <> 'level_changed' or new.customer_id is null then return new; end if;
  if coalesce(new.payload->>'reason','') not in ('purchase','inactivity','assignment','manual') then return new; end if;
  settings := public._customer_club_levels(new.org_id);
  select value,ordinality into previous_level from jsonb_array_elements(settings->'levels') with ordinality where value->>'key'=new.payload->>'from';
  select value,ordinality into current_level from jsonb_array_elements(settings->'levels') with ordinality where value->>'key'=new.payload->>'to';
  if current_level.ordinality is null or current_level.ordinality=previous_level.ordinality then return new; end if;
  level_event_type := case when current_level.ordinality>coalesce(previous_level.ordinality,1) then 'promotion' else 'downgrade' end;
  event_key := case when level_event_type='promotion' and new.payload->>'reason'='manual' then 'manual_promotion' else level_event_type end;
  if level_event_type='promotion' and new.payload->>'reason'='purchase'
    and not exists (
      select 1 from public.customer_club_events e where e.org_id=new.org_id and e.customer_id=new.customer_id
        and e.event_type='level_changed' and e.id<>new.id and e.payload->>'to'=new.payload->>'to'
        and coalesce(e.payload->>'reason','purchase')='purchase'
    ) then
    select * into client from public.customers where org_id=new.org_id and id=new.customer_id;
    for rule in select r.* from public.customer_loyalty_rules r where r.org_id=new.org_id and r.is_active
      and r.rule_type='leveling' and r.config->>'target_level'=new.payload->>'to'
      and public._customer_club_rule_matches('{}',to_jsonb(client),null,r.conditions_all,r.conditions_any)
      order by r.id
    loop
      perform public._customer_club_issue_plan(rule,new.customer_id,'level:' || (new.payload->>'to'),new.id,null,null,0,(now() at time zone 'Asia/Tehran')::date);
    end loop;
  end if;
  select notifications into settings from public.customer_club_level_settings where org_id=new.org_id;
  perform public._customer_club_enqueue_awards(new.org_id,new.customer_id,event_key,
    public._customer_club_level_message_config(settings,new.payload->>'to'),jsonb_build_object(
    'level_event_id',new.id,'previous_level_name',coalesce(previous_level.value->>'label','عادی'),
    'current_level_name',current_level.value->>'label'));
  return new;
end;
$$;

-- 9) ویرایش تنظیمات سطح: شرط‌های آشنایی/همکاری خالی مجاز؛ کلید «اجازه تغییر دستی» و «آیکون» ذخیره می‌شوند.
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
    or jsonb_typeof(p_settings->'enabled') is distinct from 'boolean'
  then raise exception 'تنظیمات سطح‌بندی کامل نیست.'; end if;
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
      or (level->>'min_acquaintance_days' is not null and coalesce((level->>'min_acquaintance_days')::integer,-1) < 0)
      or (level->>'min_cooperation_days' is not null and coalesce((level->>'min_cooperation_days')::integer,-1) < 0)
      or coalesce((level->>'min_total_spend')::numeric,-1) < 0
      or (level->'manual_assign_allowed' is not null and jsonb_typeof(level->'manual_assign_allowed') is distinct from 'boolean')
    then raise exception 'نام یا معیار سطح نامعتبر است.'; end if;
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

-- توابع داخلی: دسترسی مستقیم کلاینت‌ها ممنوع.
revoke all on function public._customer_club_level_due(uuid,uuid,integer,jsonb),
  public._customer_club_level_cooperation_days(uuid,uuid,jsonb),
  public._customer_club_level_matches(jsonb,numeric,numeric,integer,integer) from public, anon, authenticated;

commit;
