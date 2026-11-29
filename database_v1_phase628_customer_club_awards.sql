begin;

alter table public.customer_club_level_settings add column if not exists notifications jsonb not null default '{}';
alter table public.customer_club_notification_queue add column if not exists claimed_at timestamptz;
alter table public.customer_loyalty_rules add column if not exists club_activated_at timestamptz;
alter table public.customer_discount_codes add column if not exists club_valid_until timestamptz;

create table if not exists public.customer_club_activations (
  org_id uuid not null references public.organizations(id) on delete cascade,
  rule_id uuid not null references public.customer_loyalty_rules(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  activated_at timestamptz not null,
  expires_at timestamptz,
  primary key(org_id,rule_id,customer_id)
);

create table if not exists public.customer_club_awards (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  rule_id uuid references public.customer_loyalty_rules(id) on delete set null,
  level_event_id uuid references public.customer_club_events(id) on delete set null,
  source_invoice_id uuid,
  source_customer_id uuid,
  issuance_key text not null,
  title text not null,
  instructions text not null default '',
  kind text not null check (kind in ('credit','discount','gift')),
  usage_mode text not null check (usage_mode in ('once','continuous')),
  value numeric(18,2),
  discount_type text,
  issued_at timestamptz not null default now(),
  activated_at timestamptz not null,
  expires_at timestamptz,
  ledger_id uuid references public.customer_loyalty_ledger(id) on delete set null,
  discount_code_id uuid references public.customer_discount_codes(id) on delete set null,
  fulfilled_at timestamptz,
  fulfilled_by uuid,
  revoked_at timestamptz,
  unique(org_id, customer_id, issuance_key)
);
create index if not exists idx_club_awards_customer on public.customer_club_awards(org_id,customer_id,issued_at desc);
create index if not exists idx_club_awards_event on public.customer_club_awards(org_id,level_event_id);
create index if not exists idx_club_awards_invoice on public.customer_club_awards(org_id,source_invoice_id) where source_invoice_id is not null;
create unique index if not exists idx_club_awards_discount on public.customer_club_awards(org_id,discount_code_id) where discount_code_id is not null;

create table if not exists public.customer_club_award_credit_uses (
  org_id uuid not null,
  award_id uuid not null references public.customer_club_awards(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  amount numeric(18,2) not null check (amount > 0),
  primary key(org_id,award_id,invoice_id)
);
create index if not exists idx_club_award_uses_invoice on public.customer_club_award_credit_uses(org_id,invoice_id);
alter table public.customer_club_activations enable row level security;
alter table public.customer_club_awards enable row level security;
alter table public.customer_club_award_credit_uses enable row level security;
revoke all on public.customer_club_activations,public.customer_club_awards,public.customer_club_award_credit_uses from public,anon,authenticated;

create or replace function public._customer_club_rule_schedule()
returns trigger language plpgsql security definer set search_path = public as $$
declare timing jsonb := new.config->'timing'; item jsonb;
begin
  if auth.role() = 'authenticated' and (new.org_id is distinct from public.current_org_id() or not public._customer_club_can_edit()) then
    raise exception 'اجازهٔ ویرایش طرح باشگاه را ندارید.';
  end if;
  if timing is null then
    if tg_op='UPDATE' and old.config ? 'timing' then raise exception 'زمان‌بندی طرح باید مشخص باشد.'; end if;
    return new;
  end if;
  if coalesce(timing->>'mode','') not in ('fixed','global','personal')
    or coalesce(new.config->>'usage_mode','') not in ('once','continuous')
    or (timing->>'mode' <> 'fixed' and coalesce((timing->>'days')::integer,0) not between 1 and 36500)
    or (timing->>'mode' = 'fixed' and new.starts_at > new.ends_at) then
    raise exception 'زمان‌بندی یا روش مصرف پاداش معتبر نیست.';
  end if;
  if tg_op = 'UPDATE' and old.club_activated_at is not null and old.config->'timing' <> timing then
    raise exception 'زمان‌بندی طرحی که فعال شده ثابت است. برای بازهٔ جدید، طرح تازه بسازید.';
  end if;
  if tg_op = 'UPDATE' then new.club_activated_at := old.club_activated_at;
  else new.club_activated_at := null;
  end if;
  if new.is_active and timing->>'mode' = 'global' then new.club_activated_at := coalesce(new.club_activated_at,now()); end if;
  if new.rule_type = 'leveling' then
    if not exists(select 1 from jsonb_array_elements(public._customer_club_levels(new.org_id)->'levels') x
      where x->>'key' = new.config->>'target_level' and x->>'key' <> 'normal') then raise exception 'سطح مقصد را انتخاب کنید.'; end if;
    if jsonb_typeof(new.config->'rewards') is distinct from 'array' or jsonb_array_length(new.config->'rewards') not between 1 and 30 then
      raise exception 'دست‌کم یک قلم پاداش تعریف کنید.';
    end if;
    if exists (select 1 from jsonb_array_elements(new.config->'rewards') x group by x->>'key' having count(*) > 1) then
      raise exception 'شناسهٔ پاداش تکراری است.';
    end if;
    for item in select value from jsonb_array_elements(new.config->'rewards') loop
      if coalesce(length(trim(item->>'key')),0) not between 1 and 80 or coalesce(length(trim(item->>'title')),0) not between 1 and 120
        or coalesce(item->>'kind','') not in ('credit','discount','gift')
        or (item->>'kind' = 'gift' and coalesce(length(trim(item->>'instructions')),0) = 0)
        or (item->>'kind' in ('credit','discount') and coalesce((item->>'value')::numeric,0) <= 0)
        or (item->>'kind' = 'discount' and (coalesce(item->>'discount_type','') not in ('amount','percent')
          or (item->>'discount_type' = 'percent' and (item->>'value')::numeric > 100))) then
        raise exception 'نام، مبلغ یا راهنمای پاداش کامل نیست.';
      end if;
    end loop;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_customer_club_rule_schedule on public.customer_loyalty_rules;
create trigger trg_customer_club_rule_schedule before insert or update on public.customer_loyalty_rules
  for each row execute function public._customer_club_rule_schedule();

create or replace function public._customer_club_reminder_time(p_timing jsonb,p_expiry timestamptz,p_activated timestamptz)
returns timestamptz language sql immutable set search_path = public as $$
  select case when p_timing->>'reference' in ('plan_expiry','credit_expiry','discount_expiry') then p_expiry else p_activated end
    + (case when p_timing->>'direction' = 'before' then -1 else 1 end) *
      greatest(coalesce((p_timing->>'value')::integer,0),0) *
      (case when p_timing->>'unit' = 'hour' then interval '1 hour' else interval '1 day' end);
$$;

create or replace function public._customer_club_rule_matches(p_invoice jsonb,p_client jsonb,p_invoice_conditions jsonb,p_all jsonb,p_any jsonb)
returns boolean language sql stable set search_path=public as $$
  select case when p_invoice_conditions is null or p_invoice_conditions in ('null'::jsonb,'[]'::jsonb) then
    public.customer_club_invoice_rule_conditions_match('{"scope":"customer"}',p_client,
      '[{"field":"scope","operator":"eq","value":"customer"}]',p_all,p_any)
    else public.customer_club_invoice_rule_conditions_match(p_invoice,p_client,p_invoice_conditions,p_all,p_any) end;
$$;

create or replace function public._customer_club_enqueue_awards(p_org uuid,p_customer uuid,p_event text,p_notifications jsonb,p_context jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare action jsonb; due timestamptz; actions jsonb;
begin
  if coalesce((p_notifications->p_event->>'enabled')::boolean,false) is false then return; end if;
  actions := coalesce(p_notifications->p_event->'actions','[]');
  if jsonb_typeof(actions) is distinct from 'array' or jsonb_array_length(actions) = 0 then return; end if;
  if p_event <> 'reminder' then
    insert into public.customer_club_notification_queue(org_id,event_key,customer_id,actions,context)
    values (p_org,p_event,p_customer,actions,p_context);
    return;
  end if;
  for action in select value from jsonb_array_elements(actions) loop
    due := public._customer_club_reminder_time(action #> '{config,customer_club_reminder_timing}',
      (p_context->>'plan_expires_at')::timestamptz,coalesce((p_context->>'plan_activated_at')::timestamptz,now()));
    if due is not null then
      insert into public.customer_club_notification_queue(org_id,event_key,customer_id,actions,context,available_at)
      values (p_org,p_event,p_customer,jsonb_build_array(action),p_context,greatest(due,now()));
    end if;
  end loop;
end;
$$;

create or replace function public._customer_club_issue_plan(
  p_rule public.customer_loyalty_rules,p_customer uuid,p_source_key text,p_level_event uuid,p_invoice uuid,
  p_source_customer uuid,p_amount numeric,p_event_date date
)
returns integer language plpgsql security definer set search_path = public as $$
declare
  mode text := p_rule.config #>> '{timing,mode}';
  days integer := (p_rule.config #>> '{timing,days}')::integer;
  usage text := coalesce(p_rule.config->>'usage_mode','continuous');
  activated timestamptz;
  expiry timestamptz;
  day_today date := (now() at time zone 'Asia/Tehran')::date;
  item jsonb;
  award public.customer_club_awards%rowtype;
  item_count integer := 0;
  linked_id uuid;
  context jsonb;
  issued_ids uuid[] := '{}';
begin
  if mode is null or p_customer is null or not p_rule.is_active or not public.org_has_plan_feature(p_rule.org_id,'customer_club',true) then return 0; end if;
  if mode = 'fixed' then
    if (p_rule.starts_at is not null and (p_event_date < p_rule.starts_at or day_today < p_rule.starts_at))
      or (p_rule.ends_at is not null and (p_event_date > p_rule.ends_at or day_today > p_rule.ends_at)) then return 0; end if;
    activated := coalesce(p_rule.starts_at::timestamp at time zone 'Asia/Tehran', p_rule.created_at);
    expiry := (p_rule.ends_at + 1)::timestamp at time zone 'Asia/Tehran';
  elsif mode = 'global' then
    activated := p_rule.club_activated_at;
    expiry := ((activated at time zone 'Asia/Tehran') + make_interval(days=>days)) at time zone 'Asia/Tehran';
    if activated is null or expiry <= now() then return 0; end if;
  elsif mode = 'personal' then
    insert into public.customer_club_activations(org_id,rule_id,customer_id,activated_at,expires_at)
    values(p_rule.org_id,p_rule.id,p_customer,now(),((now() at time zone 'Asia/Tehran') + make_interval(days=>days)) at time zone 'Asia/Tehran')
    on conflict do nothing;
    select a.activated_at,a.expires_at into activated,expiry from public.customer_club_activations a
       where a.org_id=p_rule.org_id and a.rule_id=p_rule.id and a.customer_id=p_customer;
    if expiry <= now() then return 0; end if;
  end if;
  for item in select value from jsonb_array_elements(
    case when p_rule.rule_type='leveling' then p_rule.config->'rewards' else
      jsonb_build_array(jsonb_build_object('key','credit','title',p_rule.name,'kind','credit','value',p_amount,'instructions','در پرداخت فاکتور از اعتبار باشگاه استفاده کنید.')) end
  ) loop
    if item->>'kind' <> 'gift' and coalesce((item->>'value')::numeric,0) <= 0 then continue; end if;
    insert into public.customer_club_awards(org_id,customer_id,rule_id,level_event_id,source_invoice_id,source_customer_id,
      issuance_key,title,instructions,kind,usage_mode,value,discount_type,activated_at,expires_at)
    values(p_rule.org_id,p_customer,p_rule.id,p_level_event,p_invoice,p_source_customer,
      p_rule.id::text || ':' || (item->>'key') || ':' || case when usage='once' then 'once' else p_source_key end,
      item->>'title',coalesce(item->>'instructions',''),item->>'kind',usage,(item->>'value')::numeric,item->>'discount_type',activated,expiry)
    on conflict(org_id,customer_id,issuance_key) do nothing returning * into award;
    if not found then continue; end if;
    if award.kind = 'credit' then
      insert into public.customer_loyalty_ledger(org_id,customer_id,rule_id,entry_type,source_type,source_table,source_record_id,
           amount,effective_date,idempotency_key,description,metadata)
      values(award.org_id,award.customer_id,award.rule_id,'credit','club_plan_award',
        case when p_invoice is not null then 'invoices' else 'customer_club_events' end,coalesce(p_invoice,p_level_event),
        award.value,p_event_date,'club_plan_award:' || award.id,award.title,jsonb_build_object('award_id',award.id))
      returning id into linked_id;
      update public.customer_club_awards set ledger_id=linked_id where id=award.id;
      perform public._customer_club_sync_award_balance(award.org_id,award.customer_id);
    elsif award.kind = 'discount' then
      insert into public.customer_discount_codes(org_id,customer_id,code,title,discount_type,discount_value,max_uses,per_customer_max_uses,metadata,club_valid_until)
      values(award.org_id,award.customer_id,upper(substr(replace(gen_random_uuid()::text,'-',''),1,16)),award.title,
        award.discount_type,award.value,1,1,jsonb_build_object('award_id',award.id),award.expires_at)
      returning id into linked_id;
      update public.customer_club_awards set discount_code_id=linked_id where id=award.id;
    end if;
    item_count := item_count + 1;
    issued_ids := array_append(issued_ids,award.id);
  end loop;
  if item_count > 0 then
    context := jsonb_build_object('rule_id',p_rule.id,'rule_name',p_rule.name,'award_ids',issued_ids,'plan_activated_at',activated,
      'plan_expires_at',expiry,'plan_duration_days',days,'level_event_id',p_level_event);
    if p_level_event is null then
      perform public._customer_club_enqueue_awards(p_rule.org_id,p_customer,'condition_met',p_rule.config->'notifications',context);
    end if;
    perform public._customer_club_enqueue_awards(p_rule.org_id,p_customer,'reminder',p_rule.config->'notifications',context);
  end if;
  return item_count;
end;
$$;

create or replace function public._customer_club_level_awards()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  rule public.customer_loyalty_rules%rowtype;
  settings jsonb;
  client public.customers%rowtype;
  previous_level record;
  current_level record;
  level_event_type text;
begin
  if new.event_type <> 'level_changed' or new.customer_id is null then return new; end if;
  if coalesce(new.payload->>'reason','') not in ('purchase','inactivity','assignment') then return new; end if;
  settings := public._customer_club_levels(new.org_id);
  select value,ordinality into previous_level from jsonb_array_elements(settings->'levels') with ordinality where value->>'key'=new.payload->>'from';
  select value,ordinality into current_level from jsonb_array_elements(settings->'levels') with ordinality where value->>'key'=new.payload->>'to';
  if current_level.ordinality is null then return new; end if;
  level_event_type := case when current_level.ordinality>coalesce(previous_level.ordinality,1) then 'promotion' else 'downgrade' end;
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
  perform public._customer_club_enqueue_awards(new.org_id,new.customer_id,level_event_type,settings,jsonb_build_object(
    'level_event_id',new.id,'previous_level_name',coalesce(previous_level.value->>'label','عادی'),
    'current_level_name',current_level.value->>'label'));
  return new;
end;
$$;
drop trigger if exists trg_customer_club_level_awards on public.customer_club_events;
create trigger trg_customer_club_level_awards after insert on public.customer_club_events for each row execute function public._customer_club_level_awards();

create or replace function public.get_customer_club_level_notifications()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public._customer_club_can_edit() then coalesce(
    (select s.notifications from public.customer_club_level_settings s where s.org_id=public.current_org_id()),'{}') end;
$$;
create or replace function public.save_customer_club_level_notifications(p_notifications jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare org uuid := public.current_org_id();
begin
  if not public._customer_club_can_edit() then raise exception 'اجازهٔ ویرایش پیام‌های سطح را ندارید.'; end if;
  if jsonb_typeof(p_notifications) is distinct from 'object' then raise exception 'تنظیم پیام معتبر نیست.'; end if;
  insert into public.customer_club_level_settings(org_id,settings,notifications)
  values(org,public._customer_club_levels(org)-'revision',p_notifications)
  on conflict(org_id) do update set notifications=excluded.notifications;
end;
$$;

create index if not exists idx_customer_club_level_history on public.customer_club_events(org_id,customer_id,created_at desc)
  where event_type='level_changed';

create or replace function public._customer_club_legacy_awards(p_org uuid,p_customer uuid)
returns table(id text,title text,instructions text,kind text,value numeric,discount_type text,
  remaining numeric,expires_at timestamptz,issued_at timestamptz,status text,code text)
language sql stable security definer set search_path=public as $$
  with legacy as (
    select coalesce(sum(case when l.entry_type='debit' then -l.amount else l.amount end),0) as gross
    from public.customer_loyalty_ledger l where l.org_id=p_org and l.customer_id=p_customer
  ), managed as (
    select coalesce(sum(greatest(0,a.value-coalesce((select sum(u.amount) from public.customer_club_award_credit_uses u
      where u.org_id=a.org_id and u.award_id=a.id),0))),0) as balance
    from public.customer_club_awards a where a.org_id=p_org and a.customer_id=p_customer and a.kind='credit' and a.ledger_id is not null
  )
  select 'previous-balance','اعتبار باشگاه','در پرداخت فاکتور از اعتبار باشگاه استفاده کنید.','credit',
    l.gross-m.balance,null,l.gross-m.balance,null,c.created_at,'available',null
  from public.customers c cross join legacy l cross join managed m where c.org_id=p_org and c.id=p_customer and l.gross>m.balance
  union all
  select d.id::text,d.title,'کد را هنگام ثبت فاکتور فروش اعلام کنید.','discount',d.discount_value,d.discount_type,null,
    (d.ends_at+1)::timestamp at time zone 'Asia/Tehran',d.created_at,
    case when used.total>=coalesce(d.max_uses,2147483647) or used.by_customer>=coalesce(d.per_customer_max_uses,2147483647) then 'used'
      when not d.is_active then 'revoked' when d.ends_at<(now() at time zone 'Asia/Tehran')::date then 'expired' else 'available' end,d.code
  from public.customer_discount_codes d cross join lateral (
    select count(*) total,count(*) filter (where r.customer_id=p_customer) by_customer
    from public.customer_discount_redemptions r where r.org_id=d.org_id and r.discount_code_id=d.id
  ) used
  where d.org_id=p_org and d.customer_id=p_customer and not d.metadata ? 'award_id'
    and (d.starts_at is null or d.starts_at<=(now() at time zone 'Asia/Tehran')::date);
$$;

create or replace function public._customer_club_award_list(p_org uuid,p_customer uuid,p_scope text,p_event uuid default null,p_skip integer default 0)
returns jsonb language sql stable security definer set search_path = public as $$
  with records as (
    select a.*, greatest(0, a.value - coalesce((select sum(u.amount) from public.customer_club_award_credit_uses u
      where u.org_id=a.org_id and u.award_id=a.id),0)) as remaining,
      c.code, c.is_active as code_active, exists(select 1 from public.customer_discount_redemptions d
        where d.org_id=a.org_id and d.discount_code_id=a.discount_code_id and d.customer_id=a.customer_id) as redeemed
    from public.customer_club_awards a left join public.customer_discount_codes c on c.org_id=a.org_id and c.id=a.discount_code_id
    where a.org_id=p_org and a.customer_id=p_customer and (p_event is null or a.level_event_id=p_event)
  ), states as (
    select r.id::text,r.title,r.instructions,r.kind,r.value,r.discount_type,r.remaining,r.expires_at,r.issued_at,r.code,r.level_event_id,case
      when revoked_at is not null or (kind='credit' and ledger_id is null) or (kind='discount' and code_active is distinct from true) then 'revoked'
      when fulfilled_at is not null or redeemed or (kind='credit' and remaining=0) then 'used'
      when expires_at <= now() then 'expired' else 'available' end as status
    from records r
    union all
    select a.id,a.title,a.instructions,a.kind,a.value,a.discount_type,a.remaining,a.expires_at,a.issued_at,a.code,null,a.status
    from public._customer_club_legacy_awards(p_org,p_customer) a where p_event is null
  ), page as (
    select s.* from states s where p_scope='all' or p_scope=s.status or (p_scope='history' and s.status<>'available')
    order by case when p_scope='available' then s.expires_at end asc nulls last,s.issued_at desc,s.id
    offset greatest(p_skip,0) limit 31
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'id',p.id,'title',p.title,'instructions',p.instructions,'kind',p.kind,'value',p.value,
    'discountType',p.discount_type,'remaining',case when p.kind='credit' then p.remaining end,
    'expiresAt',p.expires_at,'issuedAt',p.issued_at,'status',p.status,'eventId',p.level_event_id,
    'code',case when p.status='available' then p.code end
  ))),'[]') from page p;
$$;

create or replace function public.get_customer_club_gift_awards(p_customer_id uuid,p_skip integer default 0)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public._customer_club_can_edit() then coalesce(jsonb_agg(x.node),'[]'::jsonb) end
  from (select jsonb_build_object('id',a.id,'title',a.title,'expiresAt',a.expires_at,'instructions',a.instructions)
    as node from public.customer_club_awards a where a.org_id=public.current_org_id() and a.customer_id=p_customer_id
      and public.kalam_can_view_related_communication_target('customers',p_customer_id,a.org_id)
      and a.kind='gift' and a.revoked_at is null and a.fulfilled_at is null and (a.expires_at is null or a.expires_at>now())
    order by a.expires_at nulls last,a.id offset greatest(p_skip,0) limit 31) x;
$$;
create or replace function public.fulfill_customer_club_gift(p_award_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare award public.customer_club_awards%rowtype;
begin
  if not public._customer_club_can_edit() then raise exception 'اجازهٔ ثبت تحویل را ندارید.'; end if;
  select * into award from public.customer_club_awards where org_id=public.current_org_id() and id=p_award_id and kind='gift' for update;
  if not found or not public.kalam_can_view_related_communication_target('customers',award.customer_id,award.org_id)
    or award.revoked_at is not null or (award.fulfilled_at is null and award.expires_at <= now()) then
    raise exception 'این هدیه قابل تحویل نیست.';
  end if;
  if award.fulfilled_at is null then
    update public.customer_club_awards set fulfilled_at=now(),fulfilled_by=auth.uid() where id=award.id;
    insert into public.customer_club_events(org_id,event_type,title,customer_id,rule_id,payload)
    values(award.org_id,'gift_fulfilled','تحویل هدیه',award.customer_id,award.rule_id,jsonb_build_object('award_id',award.id,'title',award.title));
  end if;
end;
$$;

create or replace function public._customer_club_check_award_discount()
returns trigger language plpgsql security definer set search_path = public as $$
declare award public.customer_club_awards%rowtype;
begin
  select * into award from public.customer_club_awards where org_id=new.org_id and discount_code_id=new.discount_code_id for update;
  if not found then return new; end if;
  if tg_op='UPDATE' and (new.org_id,new.customer_id,new.invoice_id,new.discount_code_id,new.discount_amount)
    is not distinct from (old.org_id,old.customer_id,old.invoice_id,old.discount_code_id,old.discount_amount) then return new; end if;
  if award.customer_id<>new.customer_id or award.revoked_at is not null or award.expires_at<=now()
    or not exists(select 1 from public.invoices i where i.org_id=new.org_id and i.id=new.invoice_id and i.customer_id=award.customer_id) then
    raise exception 'این کد پاداش برای این فاکتور قابل استفاده نیست.';
  end if;
  if exists (select 1 from public.customer_discount_redemptions d where d.org_id=new.org_id and d.discount_code_id=new.discount_code_id and d.id<>new.id) then
    raise exception 'این کد پاداش قبلاً استفاده شده است.';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_customer_club_check_award_discount on public.customer_discount_redemptions;
create trigger trg_customer_club_check_award_discount before insert or update on public.customer_discount_redemptions for each row
  execute function public._customer_club_check_award_discount();

create or replace function public._customer_club_invoice_award_discount()
returns trigger language plpgsql security definer set search_path=public as $$
declare award public.customer_club_awards%rowtype; existing uuid;
begin
  if tg_op<>'INSERT' then
    if tg_op='DELETE' or new.loyalty_discount_code_id is distinct from old.loyalty_discount_code_id
      or new.customer_id is distinct from old.customer_id or new.status in ('canceled','cancelled') then
      delete from public.customer_discount_redemptions d using public.customer_club_awards a
      where d.org_id=old.org_id and d.invoice_id=old.id and a.org_id=d.org_id and a.discount_code_id=d.discount_code_id;
    end if;
    if tg_op='DELETE' then return old; end if;
  end if;
  if new.loyalty_discount_code_id is null or new.status in ('canceled','cancelled') then return new; end if;
  select * into award from public.customer_club_awards where org_id=new.org_id and discount_code_id=new.loyalty_discount_code_id for update;
  if not found then return new; end if;
  if award.customer_id is distinct from new.customer_id or new.loyalty_discount_amount <= 0 then
    raise exception 'کد پاداش به این مشتری یا فاکتور تعلق ندارد.';
  end if;
  select d.id into existing from public.customer_discount_redemptions d where d.org_id=new.org_id and d.invoice_id=new.id and d.discount_code_id=award.discount_code_id;
  if existing is null then
    insert into public.customer_discount_redemptions(org_id,discount_code_id,customer_id,invoice_id,discount_amount)
    values(new.org_id,award.discount_code_id,new.customer_id,new.id,new.loyalty_discount_amount);
  else
    update public.customer_discount_redemptions set discount_amount=new.loyalty_discount_amount
    where org_id=new.org_id and id=existing and discount_amount is distinct from new.loyalty_discount_amount;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_customer_club_invoice_award_discount on public.invoices;
create trigger trg_customer_club_invoice_award_discount after insert or delete or update of loyalty_discount_code_id,loyalty_discount_amount,customer_id,status
  on public.invoices for each row execute function public._customer_club_invoice_award_discount();

create or replace function public._customer_club_allocate_credit(p_org uuid,p_customer uuid,p_invoice uuid,p_amount numeric,p_previous numeric)
returns void language plpgsql security definer set search_path = public as $$
declare
  current_used numeric;
  debit_left numeric;
  unallocated numeric;
  lot record;
  change_amount numeric;
  old_buyer record;
begin
  for old_buyer in select u.award_id,a.customer_id from public.customer_club_award_credit_uses u
    join public.customer_club_awards a on a.org_id=u.org_id and a.id=u.award_id
    where u.org_id=p_org and u.invoice_id=p_invoice and a.customer_id is distinct from p_customer loop
    delete from public.customer_club_award_credit_uses where org_id=p_org and invoice_id=p_invoice and award_id=old_buyer.award_id;
  end loop;
  if p_customer is null then return; end if;
  if not exists(select 1 from public.customer_club_awards where org_id=p_org and customer_id=p_customer and kind='credit') then return; end if;
  select coalesce(sum(amount),0) into current_used from public.customer_club_award_credit_uses where org_id=p_org and invoice_id=p_invoice;
  if current_used > p_amount then
    for lot in select u.award_id,u.amount,a.usage_mode from public.customer_club_award_credit_uses u
      join public.customer_club_awards a on a.org_id=u.org_id and a.id=u.award_id where u.org_id=p_org and u.invoice_id=p_invoice
      order by a.expires_at desc nulls first,a.id
    loop
      change_amount := case when lot.usage_mode='once' then lot.amount else least(lot.amount,current_used-p_amount) end;
      if change_amount >= lot.amount then
        delete from public.customer_club_award_credit_uses where org_id=p_org and invoice_id=p_invoice and award_id=lot.award_id;
      else
        update public.customer_club_award_credit_uses set amount=amount-change_amount where org_id=p_org and invoice_id=p_invoice and award_id=lot.award_id;
      end if;
      current_used := current_used-change_amount;
      exit when current_used <= p_amount;
    end loop;
  end if;
  debit_left := greatest(0,p_amount-greatest(p_previous,current_used));
  if debit_left <= 0 then return; end if;
  for lot in select a.id,a.usage_mode,a.value-coalesce((select sum(u.amount) from public.customer_club_award_credit_uses u
    where u.org_id=a.org_id and u.award_id=a.id),0) as remaining
    from public.customer_club_awards a where a.org_id=p_org and a.customer_id=p_customer and a.kind='credit'
      and a.ledger_id is not null and a.revoked_at is null and (a.expires_at is null or a.expires_at>now())
    order by a.expires_at nulls last,a.issued_at,a.id for update
  loop
    if lot.remaining<=0 or (lot.usage_mode='once' and lot.remaining>debit_left) then continue; end if;
    change_amount := least(lot.remaining,debit_left);
    insert into public.customer_club_award_credit_uses(org_id,award_id,invoice_id,amount) values(p_org,lot.id,p_invoice,change_amount)
      on conflict(org_id,award_id,invoice_id) do update set amount=customer_club_award_credit_uses.amount+excluded.amount;
    debit_left := debit_left-change_amount;
    exit when debit_left <= 0;
  end loop;
  if debit_left > 0 then
    select coalesce(sum(case when entry_type='debit' then -amount else amount end),0)
      - coalesce((select sum(a.value-coalesce((select sum(u.amount) from public.customer_club_award_credit_uses u
          where u.org_id=a.org_id and u.award_id=a.id),0)) from public.customer_club_awards a
            where a.org_id=p_org and a.customer_id=p_customer and a.kind='credit' and a.ledger_id is not null),0)
    into unallocated from public.customer_loyalty_ledger l where l.org_id=p_org and l.customer_id=p_customer;
    if unallocated < -0.01 then raise exception 'اعتبار قابل استفاده کافی نیست؛ اعتبار یک‌بارمصرف باید به‌طور کامل در فاکتور مصرف شود.'; end if;
  end if;
end;
$$;

-- Phase 615 remains the source of the existing invoice eligibility checks. The overrides below
-- keep that behavior for legacy plans and route newly configured plans into the award ledger.


create or replace function public.log_customer_club_ledger_event() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if new.source_type = 'club_plan_award' then return new; end if;
  perform public.log_customer_club_event(
    case when new.entry_type = 'debit' then 'credit_redeemed' else 'credit_added' end,
    case when new.entry_type = 'debit' then 'مصرف اعتبار مشتری' else 'افزودن اعتبار مشتری' end,
    new.customer_id, new.rule_id, null, new.id, new.source_table, new.source_record_id,
    jsonb_build_object('amount', new.amount, 'entry_type', new.entry_type, 'source_type', new.source_type)
  );
  if new.entry_type = 'debit' then
    perform public.enqueue_customer_club_notifications(coalesce(new.metadata->'notifications', '{}'::jsonb), 'redemption', new.customer_id, jsonb_build_object('ledger_id', new.id, 'amount', new.amount));
  elsif new.rule_id is not null then
    perform public.enqueue_customer_club_notifications(coalesce((select config->'notifications' from public.customer_loyalty_rules where id = new.rule_id and org_id = public.current_org_id()), '{}'::jsonb), 'condition_met', new.customer_id, jsonb_build_object('ledger_id', new.id, 'rule_id', new.rule_id, 'amount', new.amount));
  else
    perform public.enqueue_customer_club_notifications(coalesce(new.metadata->'notifications', '{}'::jsonb), 'activation', new.customer_id, jsonb_build_object('ledger_id', new.id, 'amount', new.amount));
  end if;
  return new;
end; $$;

create or replace function public.log_customer_club_discount_event() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if new.metadata ? 'award_id' then return new; end if;
  perform public.log_customer_club_event(
    case when tg_op = 'INSERT' then 'discount_created' else 'discount_updated' end,
    case when tg_op = 'INSERT' then 'ایجاد کد تخفیف' else 'ویرایش کد تخفیف' end,
    new.customer_id, null, new.id, null, 'customer_discount_codes', new.id,
    jsonb_build_object('title', new.title, 'code', new.code, 'is_active', new.is_active)
  );
  if tg_op = 'INSERT' or (old.is_active is distinct from new.is_active and new.is_active) then
    perform public.enqueue_customer_club_notifications(coalesce(new.metadata->'notifications', '{}'::jsonb), 'activation', new.customer_id, jsonb_build_object('discount_code_id', new.id, 'discount_code', new.code));
  end if;
  return new;
end; $$;

create or replace function public.queue_customer_club_rule_reminders() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if new.config ? 'timing' then return new; end if;
  if tg_op = 'INSERT' or (old.is_active is distinct from new.is_active and new.is_active) then
    perform public.enqueue_customer_club_reminder_actions(coalesce(new.config->'notifications', '{}'::jsonb), null,
      jsonb_build_object('rule_id', new.id, 'rule_name', new.name, 'plan_expires_at', new.ends_at));
  end if;
  return new;
end; $$;

create or replace function public.log_customer_club_rule_event() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  perform public.log_customer_club_event(
    case when tg_op = 'INSERT' then 'rule_created' else 'rule_updated' end,
    case when tg_op = 'INSERT' then 'ایجاد طرح باشگاه' else 'ویرایش طرح باشگاه' end,
    null, new.id, null, null, 'customer_loyalty_rules', new.id,
    jsonb_build_object('name', new.name, 'is_active', new.is_active)
  );
  if tg_op = 'INSERT' or (old.is_active is distinct from new.is_active and new.is_active) then
    perform public.enqueue_customer_club_notifications(coalesce(new.config->'notifications', '{}'::jsonb), 'activation', null, jsonb_build_object('rule_id', new.id,
      'rule_name', new.name,'plan_activated_at',coalesce(new.club_activated_at,new.starts_at::timestamp at time zone 'Asia/Tehran'),
      'plan_duration_days',new.config #> '{timing,days}',
      'plan_expires_at',case when new.config #>> '{timing,mode}'='global'
        then ((new.club_activated_at at time zone 'Asia/Tehran')+make_interval(days=>(new.config #>> '{timing,days}')::integer)) at time zone 'Asia/Tehran'
        else (new.ends_at+1)::timestamp at time zone 'Asia/Tehran' end));
  end if;
  return new;
end; $$;

create or replace function public.apply_customer_loyalty_rewards_from_invoice() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_org_id uuid := new.org_id;
  v_rule public.customer_loyalty_rules%rowtype;
  v_amount numeric(18,2);
  v_target_customer_id uuid;
  v_has_prior_purchase boolean;
  v_applied_rule_ids uuid[] := '{}'::uuid[];
  v_sync_customer_ids uuid[] := '{}'::uuid[];
  v_customer_id uuid;
begin
  if v_org_id is null or (auth.role() = 'authenticated' and v_org_id is distinct from public.current_org_id()) then
    return new;
  end if;

  -- پاداش‌های بدون شرط، منبع سروری دارند. پاداش‌های دارای شرط با کلید
  -- conditioned_* جدا هستند؛ فقط هنگام نامعتبرشدن فاکتور باید آن‌ها هم حذف شوند.
  select coalesce(array_agg(distinct customer_id), '{}'::uuid[])
    into v_sync_customer_ids
  from public.customer_loyalty_ledger
  where org_id = v_org_id
    and source_table = 'invoices'
    and source_record_id = new.id
    and source_type in (
      'cashback_reward', 'first_purchase_reward', 'referral_reward',
      'conditioned_cashback_reward', 'conditioned_first_purchase_reward', 'conditioned_referral_reward'
    );


  delete from public.customer_loyalty_ledger ledger
  using public.customer_loyalty_rules rule
  where ledger.rule_id = rule.id and ledger.org_id = v_org_id and rule.org_id = v_org_id
    and ledger.source_table = 'invoices' and ledger.source_record_id = new.id
    and ledger.source_type in ('conditioned_cashback_reward','conditioned_first_purchase_reward','conditioned_referral_reward')
    and rule.config ? 'invoice_conditions';

  if new.customer_id is not null and public.is_customer_purchase_status(new.status) then
    for v_rule in
      select *
      from public.customer_loyalty_rules
      where org_id = v_org_id
        and is_active = true
        and rule_type in ('cashback', 'first_purchase', 'referral')
        and (starts_at is null or starts_at <= coalesce(new.invoice_date, new.created_at::date, current_date))
        and (ends_at is null or ends_at >= coalesce(new.invoice_date, new.created_at::date, current_date))
        and (case when config ? 'timing' then public._customer_club_rule_matches(
          to_jsonb(new),
          (select to_jsonb(c) from public.customers c where c.org_id = v_org_id and c.id = new.customer_id),
          config->'invoice_conditions', coalesce(config->'invoice_customer_conditions_all', conditions_all),
          coalesce(config->'invoice_customer_conditions_any', conditions_any)
        ) else public.customer_club_invoice_rule_conditions_match(
          to_jsonb(new),
          (select to_jsonb(c) from public.customers c where c.org_id = v_org_id and c.id = new.customer_id),
          config->'invoice_conditions',
          coalesce(config->'invoice_customer_conditions_all', conditions_all),
          coalesce(config->'invoice_customer_conditions_any', conditions_any)
        ) end)
    loop
      v_amount := case
        when v_rule.reward_type = 'percent' then round(coalesce(new.total_invoice_amount, 0) * coalesce(v_rule.reward_percent, 0) / 100, 2)
        else coalesce(v_rule.reward_amount, 0)
      end;
      if v_rule.max_reward_amount is not null then
        v_amount := least(v_amount, v_rule.max_reward_amount);
      end if;
      if v_amount <= 0 then
        continue;
      end if;

      v_target_customer_id := new.customer_id;
      if v_rule.rule_type = 'first_purchase' then
        if exists (
          select 1
          from public.customers c
          where c.id = new.customer_id
            and c.org_id = v_org_id
            and coalesce(c.previous_system_purchase_count, 0) > 0
        ) then
          continue;
        end if;
        select exists(
          select 1
          from public.invoices i
          where i.org_id = v_org_id
            and i.customer_id = new.customer_id
            and i.id <> new.id
            and public.is_customer_purchase_status(i.status)
            and coalesce(i.invoice_date, i.created_at::date) <= coalesce(new.invoice_date, new.created_at::date)
        ) into v_has_prior_purchase;
        if v_has_prior_purchase then
          continue;
        end if;
      elsif v_rule.rule_type = 'referral' then
        select c.referrer_customer_id
          into v_target_customer_id
        from public.customers c
        where c.id = new.customer_id
          and c.org_id = v_org_id
          and c.referrer_module = 'customers';
        if v_target_customer_id is null then
          continue;
        end if;
      end if;

      if v_rule.config ? 'timing' then
        perform public._customer_club_issue_plan(v_rule,v_target_customer_id,'invoice:' || new.id,
          null,new.id,new.customer_id,v_amount,coalesce(new.invoice_date,new.created_at::date,current_date));
        v_applied_rule_ids := array_append(v_applied_rule_ids, v_rule.id);
        continue;
      end if;

      insert into public.customer_loyalty_ledger (
        org_id, customer_id, rule_id, entry_type, source_type, source_table, source_record_id,
        amount, effective_date, idempotency_key, description, metadata
      ) values (
        v_org_id, v_target_customer_id, v_rule.id, 'credit', v_rule.rule_type || '_reward', 'invoices', new.id,
        v_amount, coalesce(new.invoice_date, new.created_at::date, current_date),
        v_rule.rule_type || '_reward:' || v_rule.id::text || ':' || new.id::text,
        case
          when v_rule.rule_type = 'referral' then 'پاداش معرفی مشتری'
          when v_rule.rule_type = 'cashback' then 'کش‌بک خرید'
          else 'هدیه اولین خرید'
        end,
        case when v_rule.rule_type = 'referral'
          then jsonb_build_object('introduced_customer_id', new.customer_id)
          else '{}'::jsonb
        end
      ) on conflict (org_id, idempotency_key) do update
        set customer_id = excluded.customer_id,
            amount = excluded.amount,
            effective_date = excluded.effective_date,
            description = excluded.description,
            metadata = excluded.metadata;

      v_applied_rule_ids := array_append(v_applied_rule_ids, v_rule.id);
      v_sync_customer_ids := array_append(v_sync_customer_ids, v_target_customer_id);
    end loop;
  end if;

  if new.customer_id is null or not public.is_customer_purchase_status(new.status) then
    -- لغو یا برگشت فاکتور، هیچ اعتبارِ منتسب به آن را باقی نمی‌گذارد؛ حتی اگر
    -- آن پاداش در زمان ذخیرهٔ دستی فاکتور با شرط‌های اختصاصی ایجاد شده باشد.
    delete from public.customer_loyalty_ledger ledger
    where ledger.org_id = v_org_id
      and ledger.source_table = 'invoices'
      and ledger.source_record_id = new.id
      and ledger.source_type in (
        'cashback_reward', 'first_purchase_reward', 'referral_reward',
        'conditioned_cashback_reward', 'conditioned_first_purchase_reward', 'conditioned_referral_reward'
      );
  else
    -- خروج از بازهٔ طرح یا تغییر معرف نباید اعتبار بدون شرطِ قدیمی را نگه دارد.
    delete from public.customer_loyalty_ledger ledger
    where ledger.org_id = v_org_id
      and ledger.source_table = 'invoices'
      and ledger.source_record_id = new.id
      and ledger.source_type in ('cashback_reward', 'first_purchase_reward', 'referral_reward')
      and coalesce(ledger.rule_id = any(v_applied_rule_ids), false) = false;
  end if;

  foreach v_customer_id in array v_sync_customer_ids loop
    if v_customer_id is null then
      continue;
    end if;
    perform public.sync_customer_loyalty_balance(v_customer_id);
  end loop;

  return new;
end;
$$;

create or replace function public.apply_customer_club_non_customer_referral_rewards_from_invoice() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_rule public.customer_loyalty_rules%rowtype;
  v_linked_customer uuid;
  v_org_id uuid := new.org_id;
  v_target_module text;
  v_target_id uuid;
  v_amount numeric(18,2);
  v_rule_ids uuid[] := '{}'::uuid[];
begin
  if v_org_id is null or (auth.role() = 'authenticated' and v_org_id is distinct from public.current_org_id()) then return new; end if;
  -- ابتدا تنها اقلام همین مسیر را پاک می‌کنیم؛ رکوردهای مشتری و پاداش‌های
  -- شرط‌دار در منبع مسئول خودشان باقی می‌مانند.

  delete from public.customer_club_entity_credits ledger
  using public.customer_loyalty_rules rule
  where ledger.rule_id = rule.id and ledger.org_id = v_org_id and rule.org_id = v_org_id
    and ledger.source_table = 'invoices' and ledger.source_record_id = new.id
    and ledger.source_type in ('conditioned_referral_reward')
    and rule.config ? 'invoice_conditions';

  if new.customer_id is null or not public.is_customer_purchase_status(new.status) then
    delete from public.customer_club_entity_credits
    where org_id = v_org_id and source_table = 'invoices' and source_record_id = new.id
      and source_type = 'referral_reward';
    return new;
  end if;

  select lower(trim(coalesce(c.referrer_module, ''))),
    case lower(trim(coalesce(c.referrer_module, '')))
      when 'employees' then c.referrer_employee_id
      when 'suppliers' then c.referrer_supplier_id
      else null
    end
  into v_target_module, v_target_id
  from public.customers c where c.id = new.customer_id and c.org_id = v_org_id;
  if v_target_module not in ('employees', 'suppliers') or v_target_id is null then
    delete from public.customer_club_entity_credits
    where org_id = v_org_id and source_table = 'invoices' and source_record_id = new.id
      and source_type = 'referral_reward';
    return new;
  end if;

  for v_rule in
    select * from public.customer_loyalty_rules
    where org_id = v_org_id and is_active = true and rule_type = 'referral'
      and (starts_at is null or starts_at <= coalesce(new.invoice_date, new.created_at::date, current_date))
      and (ends_at is null or ends_at >= coalesce(new.invoice_date, new.created_at::date, current_date))
      and public.customer_club_invoice_rule_conditions_match(
          to_jsonb(new),
          (select to_jsonb(c) from public.customers c where c.org_id = v_org_id and c.id = new.customer_id),
          config->'invoice_conditions',
          coalesce(config->'invoice_customer_conditions_all', conditions_all),
          coalesce(config->'invoice_customer_conditions_any', conditions_any)
        )
  loop
    v_amount := case when v_rule.reward_type = 'percent'
      then round(coalesce(new.total_invoice_amount, 0) * coalesce(v_rule.reward_percent, 0) / 100, 2)
      else coalesce(v_rule.reward_amount, 0) end;
    if v_rule.max_reward_amount is not null then v_amount := least(v_amount, v_rule.max_reward_amount); end if;
    if v_amount <= 0 then continue; end if;
    if v_rule.config ? 'timing' then
      if v_target_module='employees' then select linked_customer_id into v_linked_customer from public.employees where org_id=v_org_id and id=v_target_id;
      else select linked_customer_id into v_linked_customer from public.suppliers where org_id=v_org_id and id=v_target_id; end if;
      if v_linked_customer is not null then
        perform public._customer_club_issue_plan(v_rule,v_linked_customer,'invoice:' || new.id,null,new.id,new.customer_id,
          v_amount,coalesce(new.invoice_date,new.created_at::date,current_date));
        continue;
      end if;
    end if;
    perform public.record_customer_club_entity_credit(
      v_target_module, v_target_id, v_rule.id, 'credit', 'referral_reward', 'invoices', new.id,
      v_amount, coalesce(new.invoice_date, new.created_at::date, current_date),
      'referral_reward:' || v_rule.id::text || ':' || new.id::text,
      'پاداش معرفی مشتری', jsonb_build_object('introduced_customer_id', new.customer_id)
    );
    v_rule_ids := array_append(v_rule_ids, v_rule.id);
  end loop;

  delete from public.customer_club_entity_credits e
  where e.org_id = v_org_id and e.source_table = 'invoices' and e.source_record_id = new.id
    and e.source_type = 'referral_reward' and coalesce(e.rule_id = any(v_rule_ids), false) = false;
  return new;
end;
$$;

create or replace function public.apply_customer_loyalty_credit_from_invoice() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_org_id uuid := new.org_id;
  v_payment jsonb;
  v_amount numeric(18,2);
  v_status text;
  v_type text;
  v_row_key text;
  v_existing_balance numeric(18,2) := 0;
  v_existing_source_debit numeric(18,2) := 0;
  v_previous_credit_total numeric(18,2) := 0;
  v_credit_total numeric(18,2) := 0;
  v_customer_id uuid;
  v_old_customer_id uuid;
begin
  -- فقط اجرای داخلیِ قابل اعتماد (مانند callback درگاه) به این شاخه می‌رسد.
  -- کاربران عادی همچنان با RLS و org_id نشست خود محدود هستند.
  if v_org_id is null or (auth.role() = 'authenticated' and v_org_id is distinct from public.current_org_id()) then
    return new;
  end if;

  v_customer_id := new.customer_id;
  if tg_op = 'UPDATE' then
    v_old_customer_id := old.customer_id;
  end if;

  perform 1
  from public.customers
  where org_id = v_org_id
    and id = any(array_remove(array[v_old_customer_id, v_customer_id]::uuid[], null))
  order by id
  for update;

  if v_customer_id is null then
    perform public._customer_club_allocate_credit(v_org_id,null,new.id,0,0);
    delete from public.customer_loyalty_ledger
    where org_id = v_org_id
      and source_type = 'invoice_credit_payment'
      and source_table = 'invoices'
      and source_record_id = new.id;

    if v_old_customer_id is not null then
      perform public.sync_customer_loyalty_balance(v_old_customer_id);
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and v_old_customer_id is not distinct from v_customer_id then
    for v_payment in select value from jsonb_array_elements(coalesce(old.payments, '[]'::jsonb)) loop
      v_type := lower(trim(coalesce(v_payment->>'payment_type', '')));
      v_status := lower(trim(coalesce(v_payment->>'status', '')));
      if v_type <> 'credit'
         or ((v_payment ? 'status') and v_status <> '' and v_status not in ('received', 'paid', 'approved', 'cleared'))
      then
        continue;
      end if;
      begin
        v_amount := abs((v_payment->>'amount')::numeric);
      exception when others then
        v_amount := 0;
      end;
      if v_amount > 0 then
        v_previous_credit_total := v_previous_credit_total + v_amount;
      end if;
    end loop;
  end if;

  for v_payment in select value from jsonb_array_elements(coalesce(new.payments, '[]'::jsonb)) loop
    v_type := lower(trim(coalesce(v_payment->>'payment_type', '')));
    v_status := lower(trim(coalesce(v_payment->>'status', '')));
    if v_type <> 'credit'
       or ((v_payment ? 'status') and v_status <> '' and v_status not in ('received', 'paid', 'approved', 'cleared'))
    then
      continue;
    end if;
    begin
      v_amount := abs((v_payment->>'amount')::numeric);
    exception when others then
      v_amount := 0;
    end;
    if v_amount > 0 then
      v_credit_total := v_credit_total + v_amount;
    end if;
  end loop;

  select coalesce(sum(case when entry_type = 'debit' then -amount else amount end), 0)
    into v_existing_balance
  from public.customer_loyalty_ledger
  where org_id = v_org_id
    and customer_id = v_customer_id;

  select coalesce(sum(amount), 0)
    into v_existing_source_debit
  from public.customer_loyalty_ledger
  where org_id = v_org_id
    and customer_id = v_customer_id
    and entry_type = 'debit'
    and source_type = 'invoice_credit_payment'
    and source_table = 'invoices'
    and source_record_id = new.id;

  if abs(v_existing_source_debit - v_previous_credit_total) > 0.01 then
    if v_credit_total > v_existing_balance + v_existing_source_debit + 0.01 then
      raise exception 'اعتبار باشگاه مشتریان برای این دریافت کافی نیست.';
    end if;
  elsif v_credit_total - v_previous_credit_total > v_existing_balance + 0.01 then
    raise exception 'اعتبار باشگاه مشتریان برای افزایش مبلغ اعتباری کافی نیست.';
  end if;

  delete from public.customer_loyalty_ledger
  where org_id = v_org_id
    and source_type = 'invoice_credit_payment'
    and source_table = 'invoices'
    and source_record_id = new.id;

  if v_old_customer_id is not null and v_old_customer_id is distinct from v_customer_id then
    perform public.sync_customer_loyalty_balance(v_old_customer_id);
  end if;

  for v_payment in select value from jsonb_array_elements(coalesce(new.payments, '[]'::jsonb)) loop
    v_type := lower(trim(coalesce(v_payment->>'payment_type', '')));
    v_status := lower(trim(coalesce(v_payment->>'status', '')));
    if v_type <> 'credit'
       or ((v_payment ? 'status') and v_status <> '' and v_status not in ('received', 'paid', 'approved', 'cleared'))
    then
      continue;
    end if;
    begin
      v_amount := abs((v_payment->>'amount')::numeric);
    exception when others then
      v_amount := 0;
    end;
    if v_amount <= 0 then
      continue;
    end if;
    v_row_key := coalesce(nullif(v_payment->>'row_key', ''), nullif(v_payment->>'key', ''), md5(v_payment::text));

    insert into public.customer_loyalty_ledger (
      org_id, customer_id, entry_type, source_type, source_table, source_record_id,
      source_row_key, amount, effective_date, idempotency_key, description, metadata
    ) values (
      v_org_id, v_customer_id, 'debit', 'invoice_credit_payment', 'invoices', new.id,
      v_row_key, v_amount, coalesce(nullif(v_payment->>'date', '')::date, coalesce(new.invoice_date, current_date)),
      'invoice_credit_payment:' || new.id::text || ':' || v_row_key,
      'مصرف اعتبار در فاکتور فروش',
      jsonb_build_object('invoice_name', coalesce(new.name, new.system_code), 'payment_row', v_payment)
    )
    on conflict (org_id, idempotency_key) do update
      set amount = excluded.amount,
          effective_date = excluded.effective_date,
          metadata = excluded.metadata;
  end loop;

  perform public._customer_club_allocate_credit(v_org_id,v_customer_id,new.id,v_credit_total,
    least(v_previous_credit_total,v_existing_source_debit));
  perform public._customer_club_sync_award_balance(v_org_id,v_customer_id);
  return new;
end;
$$;


alter table public.customer_club_awards add column if not exists expiry_processed_at timestamptz;
create index if not exists idx_club_awards_expiry_pending on public.customer_club_awards(expires_at)
  where expiry_processed_at is null and kind='credit';
create index if not exists idx_customers_birthday_club on public.customers(birth_date,org_id,id) where birth_date is not null;

create or replace function public._customer_club_credit_group_balance(p_org uuid,p_kind text,p_id uuid)
returns numeric language sql stable security definer set search_path = public as $$
  with scope as (
    select * from public.get_customer_club_credit_scope(p_org,p_kind,p_id)
  ), amounts as (
    select coalesce(sum(case when l.entry_type='debit' then -l.amount else l.amount end),0) amount
      from public.customer_loyalty_ledger l join scope s on s.entity_type='customer' and s.entity_id=l.customer_id where l.org_id=p_org
    union all
    select coalesce(sum(case when e.entry_type='debit' then -e.amount else e.amount end),0)
      from public.customer_club_entity_credits e join scope s on s.entity_type=e.recipient_module_id and s.entity_id=e.recipient_record_id
      where e.org_id=p_org
    union all
    select -coalesce(sum(greatest(0,a.value-coalesce((select sum(u.amount) from public.customer_club_award_credit_uses u
      where u.org_id=p_org and u.award_id=a.id),0))),0)
      from public.customer_club_awards a join scope s on s.entity_type='customer' and s.entity_id=a.customer_id
      where a.org_id=p_org and a.ledger_id is not null and a.kind='credit' and (a.revoked_at is not null or a.expires_at<=now())
  ) select coalesce(sum(amount),0) from amounts;
$$;

create or replace function public._customer_club_sync_group(p_org uuid,p_kind text,p_id uuid)
returns numeric language plpgsql security definer set search_path = public as $$
declare balance numeric := public._customer_club_credit_group_balance(p_org,p_kind,p_id);
begin
  update public.customers c set loyalty_credit_balance=balance where c.org_id=p_org and c.loyalty_credit_balance is distinct from balance
    and c.id in (select entity_id from public.get_customer_club_credit_scope(p_org,p_kind,p_id) where entity_type='customer');
  update public.suppliers s set loyalty_credit_balance=balance where s.org_id=p_org and s.loyalty_credit_balance is distinct from balance
    and s.id in (select entity_id from public.get_customer_club_credit_scope(p_org,p_kind,p_id) where entity_type='supplier');
  update public.employees e set loyalty_credit_balance=balance where e.org_id=p_org and e.loyalty_credit_balance is distinct from balance
    and e.id in (select entity_id from public.get_customer_club_credit_scope(p_org,p_kind,p_id) where entity_type='employee');
  return balance;
end;
$$;

create or replace function public.sync_customer_club_credit_group(p_entity_type text,p_entity_id uuid)
returns numeric language sql security definer set search_path = public as $$
  select public._customer_club_sync_group(public.current_org_id(),lower(trim(p_entity_type)),p_entity_id);
$$;
create or replace function public._customer_club_sync_award_balance(p_org uuid,p_customer uuid)
returns numeric language sql security definer set search_path = public as $$
  select public._customer_club_sync_group(p_org,'customer',p_customer);
$$;

create or replace function public._customer_club_reconcile_invoice(p_invoice public.invoices)
returns void language plpgsql security definer set search_path = public as $$
declare award record; invoice_ok boolean := public.is_customer_purchase_status(p_invoice.status);
begin
  for award in
    update public.customer_club_awards a set revoked_at=now()
    where a.org_id=p_invoice.org_id and a.source_invoice_id=p_invoice.id and a.revoked_at is null
      and (not invoice_ok or a.source_customer_id is distinct from p_invoice.customer_id
        or exists(select 1 from public.customer_loyalty_rules r where r.id=a.rule_id and r.org_id=a.org_id
          and not public._customer_club_rule_matches(to_jsonb(p_invoice),
            (select to_jsonb(c) from public.customers c where c.org_id=a.org_id and c.id=p_invoice.customer_id),
            r.config->'invoice_conditions',coalesce(r.config->'invoice_customer_conditions_all',r.conditions_all),
            coalesce(r.config->'invoice_customer_conditions_any',r.conditions_any))))
    returning a.customer_id,a.org_id
  loop
    perform public._customer_club_sync_award_balance(award.org_id,award.customer_id);
  end loop;
end;
$$;

create or replace function public._customer_club_invoice_deleted()
returns trigger language plpgsql security definer set search_path = public as $$
declare cancelled public.invoices%rowtype := old;
begin
  cancelled.status := 'canceled';
  perform public._customer_club_reconcile_invoice(cancelled);
  return old;
end;
$$;
drop trigger if exists trg_customer_club_invoice_deleted on public.invoices;
create trigger trg_customer_club_invoice_deleted after delete on public.invoices for each row execute function public._customer_club_invoice_deleted();

create or replace function public.process_customer_club_award_expiries()
returns integer language plpgsql security definer set search_path = public as $$
declare award record; processed integer:=0;
begin
  for award in select id,org_id,customer_id from public.customer_club_awards
    where kind='credit' and expiry_processed_at is null and expires_at<=now()
    order by expires_at limit 100 for update skip locked
  loop
    update public.customer_club_awards set expiry_processed_at=now() where id=award.id;
    perform public._customer_club_sync_award_balance(award.org_id,award.customer_id);
    processed:=processed+1;
  end loop;
  return processed;
end;
$$;

create table if not exists public.customer_club_birthday_checks (
  org_id uuid not null references public.organizations(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  jalali_year integer not null,
  primary key(org_id,customer_id,jalali_year)
);
alter table public.customer_club_birthday_checks enable row level security;
revoke all on public.customer_club_birthday_checks from public,anon,authenticated;

create or replace function public.process_customer_club_birthdays(p_birth_dates date[],p_year integer)
returns integer language plpgsql security definer set search_path = public as $$
declare client public.customers%rowtype; rule public.customer_loyalty_rules%rowtype; processed integer:=0;
begin
  for client in select c.* from public.customers c where c.birth_date=any(p_birth_dates) and c.person_type='real'
    and public.org_has_plan_feature(c.org_id,'customer_club',true)
    and exists(select 1 from public.customer_loyalty_rules r where r.org_id=c.org_id and r.rule_type='birthday' and r.is_active and r.config ? 'timing')
    and not exists(select 1 from public.customer_club_birthday_checks b where b.org_id=c.org_id and b.customer_id=c.id and b.jalali_year=p_year)
    order by c.org_id,c.id limit 100 for update skip locked
  loop
    insert into public.customer_club_birthday_checks values(client.org_id,client.id,p_year) on conflict do nothing;
    if not found then continue; end if;
    for rule in select r.* from public.customer_loyalty_rules r where r.org_id=client.org_id and r.rule_type='birthday'
      and r.is_active and r.config ? 'timing'
      and public._customer_club_rule_matches('{}',to_jsonb(client),null,r.conditions_all,r.conditions_any)
    loop
      perform public._customer_club_issue_plan(rule,client.id,'birthday:' || p_year,null,null,null,rule.reward_amount,(now() at time zone 'Asia/Tehran')::date);
    end loop;
    processed:=processed+1;
  end loop;
  return processed;
end;
$$;

revoke all on function public._customer_club_rule_schedule(),public._customer_club_check_award_discount(),
  public._customer_club_invoice_award_discount(),
  public._customer_club_rule_matches(jsonb,jsonb,jsonb,jsonb,jsonb),
  public._customer_club_reminder_time(jsonb,timestamptz,timestamptz),public._customer_club_enqueue_awards(uuid,uuid,text,jsonb,jsonb),
  public._customer_club_issue_plan(public.customer_loyalty_rules,uuid,text,uuid,uuid,uuid,numeric,date),
  public._customer_club_level_awards(),public._customer_club_award_list(uuid,uuid,text,uuid,integer),
  public._customer_club_legacy_awards(uuid,uuid),
  public._customer_club_allocate_credit(uuid,uuid,uuid,numeric,numeric),public._customer_club_credit_group_balance(uuid,text,uuid),
  public._customer_club_sync_group(uuid,text,uuid),public._customer_club_sync_award_balance(uuid,uuid),
  public._customer_club_reconcile_invoice(public.invoices),public._customer_club_invoice_deleted(),
  public.process_customer_club_award_expiries(),public.process_customer_club_birthdays(date[],integer),
  public.get_customer_club_level_notifications(),public.save_customer_club_level_notifications(jsonb),
  public.get_customer_club_gift_awards(uuid,integer),public.fulfill_customer_club_gift(uuid)
  from public,anon,authenticated;
grant execute on function public.process_customer_club_award_expiries(),public.process_customer_club_birthdays(date[],integer) to service_role;
grant execute on function public.get_customer_club_level_notifications(),public.save_customer_club_level_notifications(jsonb),
  public.get_customer_club_gift_awards(uuid,integer),public.fulfill_customer_club_gift(uuid) to authenticated;

commit;
