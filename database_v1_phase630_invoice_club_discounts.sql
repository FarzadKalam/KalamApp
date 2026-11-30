begin;

alter table public.invoices
  add column if not exists club_discount_selections jsonb not null default '[]',
  add column if not exists club_discount_snapshot jsonb,
  add column if not exists taxpayer_financial_snapshot jsonb;
alter table public.customer_discount_codes
  add column if not exists invoice_conditions jsonb not null default '[]';
alter table public.customer_loyalty_rules drop constraint if exists chk_customer_loyalty_rules_type;
alter table public.customer_loyalty_rules add constraint chk_customer_loyalty_rules_type
  check (rule_type in ('referral','birthday','cashback','first_purchase','leveling','invoice_discount'));
alter table public.customer_loyalty_rules drop constraint if exists chk_customer_loyalty_invoice_discount;
alter table public.customer_loyalty_rules add constraint chk_customer_loyalty_invoice_discount check (
  rule_type<>'invoice_discount' or (
    coalesce(config#>>'{timing,mode}','') in ('fixed','global','personal')
    and (reward_type='amount' and reward_amount>0 or reward_type='percent' and reward_percent>0 and reward_percent<=100)
    and (max_reward_amount is null or max_reward_amount>=0)
    and coalesce(config->>'max_uses','1') ~ '^[1-9][0-9]{0,8}$'
    and coalesce(config->>'per_customer_max_uses','1') ~ '^[1-9][0-9]{0,8}$'
  )
);

create table if not exists public.customer_club_invoice_plan_uses (
  org_id uuid not null references public.organizations(id) on delete cascade,
  rule_id uuid not null references public.customer_loyalty_rules(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  amount numeric(18,2) not null,
  primary key (org_id,rule_id,invoice_id)
);
alter table public.customer_club_invoice_plan_uses enable row level security;
revoke all on public.customer_club_invoice_plan_uses from public,anon,authenticated;
create index if not exists idx_club_plan_uses_customer on public.customer_club_invoice_plan_uses(org_id,rule_id,customer_id);
create index if not exists idx_club_plan_uses_invoice on public.customer_club_invoice_plan_uses(invoice_id);
create index if not exists idx_club_discount_redemptions_invoice on public.customer_discount_redemptions(org_id,invoice_id)
  where invoice_id is not null;

create or replace function public._invoice_discount_number(p_value text)
returns numeric language sql immutable set search_path=public as $$
  select case when p_value ~ '^-?[0-9]{1,18}(\.[0-9]{1,12})?$' then p_value::numeric else 0 end;
$$;

create or replace function public._invoice_discount_amount(p_base numeric,p_type text,p_value numeric,p_cap numeric default null)
returns numeric language sql immutable set search_path=public as $$
  select greatest(0,least(coalesce(p_base,0),p_cap,round(
    case when p_type='percent' then p_base*coalesce(p_value,0)/100 else coalesce(p_value,0) end,2)));
$$;

create or replace function public._invoice_club_row_gross(p_item jsonb)
returns numeric language sql immutable set search_path=public as $$
  select greatest(0,round(coalesce(nullif(public._invoice_discount_number(p_item->>'unit_price'),0),
    nullif(public._invoice_discount_number(p_item->>'buy_price'),0),public._invoice_discount_number(p_item->>'price')) *
    coalesce(nullif(public._invoice_discount_number(p_item->>'quantity'),0),nullif(public._invoice_discount_number(p_item->>'usage'),0),
      nullif(public._invoice_discount_number(p_item->>'length')*public._invoice_discount_number(p_item->>'width'),0),
      nullif(public._invoice_discount_number(p_item->>'qty'),0),public._invoice_discount_number(p_item->>'stock')),2));
$$;

create or replace function public._invoice_club_discount_options(p_org uuid,p_customer uuid,p_invoice uuid,p_selections jsonb default null)
returns table (key text,id uuid,kind text,title text,code text,discount_type text,discount_value numeric,
  cap numeric,conditions jsonb,ends_at timestamptz,available boolean)
language sql stable set search_path=public as $$
  with today as (select (now() at time zone 'Asia/Tehran')::date as today_date),
  customer as (select to_jsonb(c) data from public.customers c where c.org_id=p_org and c.id=p_customer)
  select 'code:'||c.id,c.id,'code',c.title,c.code,c.discount_type,c.discount_value,c.max_discount_amount,c.invoice_conditions,
    least(c.club_valid_until,(c.ends_at+1)::timestamp at time zone 'Asia/Tehran'),
    ((a.id is null or (a.revoked_at is null and a.customer_id=p_customer))
      and (a.expires_at is null or a.expires_at>now())
      and (c.club_valid_until is null or c.club_valid_until>now())
      and (c.starts_at is null or c.starts_at<=t.today_date) and (c.ends_at is null or c.ends_at>=t.today_date)
      and (c.max_uses is null or use_count.total<c.max_uses)
      and (c.per_customer_max_uses is null or use_count.personal<c.per_customer_max_uses)
      and public._customer_club_rule_matches('{}',client.data,null,c.conditions_all,c.conditions_any))
  from public.customer_discount_codes c cross join today t cross join customer client
  left join public.customer_club_awards a on a.org_id=c.org_id and a.discount_code_id=c.id
  cross join lateral (
    select count(*) total,count(*) filter(where d.customer_id=p_customer) personal
    from public.customer_discount_redemptions d where d.org_id=p_org and d.discount_code_id=c.id
      and (p_invoice is null or d.invoice_id is distinct from p_invoice)
  ) use_count
  where c.org_id=p_org and c.is_active and c.discount_value>0 and (c.customer_id is null or c.customer_id=p_customer)
    and (case when p_selections is null then c.customer_id=p_customer
      else p_selections ? ('code:'||c.id) or p_selections ? ('text:'||upper(c.code)) end)
  union all
  select 'plan:'||r.id,r.id,'plan',r.name,null,r.reward_type,
    case when r.reward_type='percent' then r.reward_percent else r.reward_amount end,
    r.max_reward_amount,coalesce(r.config->'invoice_conditions','[]'),
    case r.config#>>'{timing,mode}'
      when 'global' then ((r.club_activated_at at time zone 'Asia/Tehran')+make_interval(days=>(r.config#>>'{timing,days}')::int)) at time zone 'Asia/Tehran'
      when 'personal' then a.expires_at
      else (r.ends_at+1)::timestamp at time zone 'Asia/Tehran' end,
    (case r.config#>>'{timing,mode}'
      when 'global' then r.club_activated_at+make_interval(days=>(r.config#>>'{timing,days}')::int)>now()
      when 'personal' then a.expires_at is null or a.expires_at>now()
      else (r.starts_at is null or r.starts_at<=t.today_date) and (r.ends_at is null or r.ends_at>=t.today_date) end
      and (r.config->>'max_uses' is null or use_count.total<(r.config->>'max_uses')::int)
      and (r.config->>'per_customer_max_uses' is null or use_count.personal<(r.config->>'per_customer_max_uses')::int)
      and (r.config->>'usage_mode' is distinct from 'once' or use_count.personal=0)
      and public._customer_club_rule_matches('{}',client.data,null,r.conditions_all,r.conditions_any))
  from public.customer_loyalty_rules r cross join today t cross join customer client
  left join public.customer_club_activations a on a.org_id=p_org and a.rule_id=r.id and a.customer_id=p_customer
  cross join lateral (
    select count(*) total,count(*) filter(where u.customer_id=p_customer) personal
    from public.customer_club_invoice_plan_uses u where u.org_id=p_org and u.rule_id=r.id
      and (p_invoice is null or u.invoice_id<>p_invoice)
  ) use_count
  where r.org_id=p_org and r.rule_type='invoice_discount' and r.is_active
    and (p_selections is null or p_selections ? ('plan:'||r.id));
$$;

create or replace function public._invoice_club_calculate(p_invoice jsonb,p_official boolean,p_lock boolean,p_existing jsonb default null)
returns jsonb language plpgsql set search_path=public as $$
declare
  organization uuid := (p_invoice->>'org_id')::uuid;
  client uuid := (p_invoice->>'customer_id')::uuid;
  invoice_id uuid := (p_invoice->>'id')::uuid;
  selections jsonb := coalesce(p_invoice->'club_discount_selections','[]');
  matched_options jsonb := '[]';
  applied jsonb := '[]';
  issues jsonb := '[]';
  row_data jsonb := '[]';
  rows_result jsonb := '[]';
  item jsonb;
  entry record;
  reward record;
  selected_rule jsonb;
  condition jsonb;
  eligible integer[];
  available_base numeric;
  discount numeric;
  allocated numeric;
  prev_allocated numeric;
  cumulative numeric;
  gross numeric;
  net numeric;
  tax numeric;
  club_row numeric;
  global_row numeric;
  regular_row numeric;
  vat_value numeric;
  row_total numeric;
  subtotal numeric := 0;
  tax_total numeric := 0;
  manual_global numeric;
  club_global numeric := 0;
  remainder numeric;
  is_row boolean;
  is_match boolean;
  retain_eligible boolean;
  item_fingerprint text;
begin
  if jsonb_typeof(selections)<>'array' or jsonb_array_length(selections)>20 then
    raise exception 'حداکثر ۲۰ پاداش را برای هر فاکتور انتخاب کنید.';
  end if;
  if jsonb_typeof(p_invoice->'invoiceItems') is distinct from 'array' then
    p_invoice := p_invoice||'{"invoiceItems":[]}'::jsonb;
  end if;
  if jsonb_typeof(p_invoice->'payments') is distinct from 'array' then
    p_invoice := p_invoice||'{"payments":[]}'::jsonb;
  end if;
  -- Conditions read the ordinary discount even when an earlier reward has
  -- reduced the balance used to calculate a later reward.
  select coalesce(jsonb_agg(case when jsonb_typeof(x.value)='object' then x.value||jsonb_build_object(
    'discount',public._invoice_discount_number(x.value->>'discount'),
    'discount_type',coalesce(x.value->>'discount_type','amount'),
    'discount_amount',d.amount,
    'discount_percent',case when g.gross>0 then round(d.amount*100/g.gross,4) else 0 end)
    else x.value end order by x.ordinality),'[]') into item
  from jsonb_array_elements(p_invoice->'invoiceItems') with ordinality x(value,ordinality)
  cross join lateral (select public._invoice_club_row_gross(x.value) gross) g
  cross join lateral (select public._invoice_discount_amount(g.gross,x.value->>'discount_type',
    public._invoice_discount_number(x.value->>'discount')) amount) d;
  p_invoice := jsonb_set(p_invoice,'{invoiceItems}',item);
  item_fingerprint := encode(extensions.digest(item::text,'sha256'),'hex');
  if jsonb_array_length(selections)>0 and (client is null
    or not public.org_has_plan_feature(organization,'customer_club',true)) and p_existing is null then
    raise exception 'برای اعمال پاداش، مشتری و باشگاه فعال لازم است.';
  end if;
  if p_official and p_existing is not null then
    matched_options := coalesce(p_existing->'applications','[]');
  elsif jsonb_array_length(selections)>0 then
    if p_lock then
      -- Re-read usage and definitions after taking locks in a stable order.
      for reward in select o.id,o.kind from public._invoice_club_discount_options(organization,client,invoice_id,selections) o order by o.key loop
        if reward.kind='code' then
          perform 1 from public.customer_discount_codes where org_id=organization and id=reward.id for update;
        else
          perform 1 from public.customer_loyalty_rules where org_id=organization and id=reward.id for update;
        end if;
      end loop;
    end if;
    for entry in select value,ordinality from jsonb_array_elements_text(selections) with ordinality loop
      select x into selected_rule from jsonb_array_elements(p_existing->'applications') x where x->>'key'=entry.value;
      retain_eligible := selected_rule is not null and item_fingerprint=p_existing->>'itemFingerprint';
      if selected_rule is null then
        select * into reward from public._invoice_club_discount_options(organization,client,invoice_id,jsonb_build_array(entry.value));
        if not found or reward.available is not true or not public.org_has_plan_feature(organization,'customer_club',true) then
          issues := issues||jsonb_build_array(jsonb_build_object('key',entry.value,'message','پاداش یا کد واردشده برای این مشتری قابل استفاده نیست.'));
          continue;
        end if;
        selected_rule := jsonb_build_object('key',reward.key,'id',reward.id,'kind',reward.kind,'title',reward.title,
          'type',reward.discount_type,'value',reward.discount_value,'cap',reward.cap,'conditions',reward.conditions);
      end if;
      if exists(select 1 from jsonb_array_elements(matched_options) x where x->>'key'=selected_rule->>'key') then continue; end if;
      condition := coalesce(selected_rule->'conditions','[]');
      is_match := not exists (select 1 from jsonb_array_elements(condition) c
        where not (retain_eligible is true and coalesce(c->>'field','')='invoiceItems')
          and public.record_scope_condition_matches(p_invoice,c) is not true);
      if not is_match then
        issues := issues||jsonb_build_array(jsonb_build_object('key',entry.value,'message','فاکتور با شرایط این پاداش منطبق نیست.'));
        continue;
      end if;
      is_row := exists(select 1 from jsonb_array_elements(condition) c where c->>'field'='invoiceItems');
      if retain_eligible then
        select coalesce(array_agg(x::int),'{}') into eligible from jsonb_array_elements_text(selected_rule->'rows') x;
      else
        select coalesce(array_agg(x.ordinality::int),'{}') into eligible
      from jsonb_array_elements(p_invoice->'invoiceItems') with ordinality x(value,ordinality)
      where is_row and jsonb_typeof(x.value)='object' and coalesce(x.value->>'deleted_at','')=''
        and not (x.value @> '{"is_deleted":true}' or x.value @> '{"deleted":true}' or x.value @> '{"_deleted":true}'
          or x.value @> '{"__deleted":true}' or x.value @> '{"_destroy":true}')
        and not exists (
        select 1 from jsonb_array_elements(condition) c
        cross join lateral jsonb_array_elements(case when c->>'field'='invoiceItems' then c->'value' else '[]' end) child
        where public.record_scope_condition_matches(x.value||jsonb_build_object('__condition_org_id',organization),child) is not true
        );
      end if;
      matched_options := matched_options||jsonb_build_array(selected_rule||jsonb_build_object(
        'rows',eligible,'scope',case when is_row then 'row' else 'invoice' end));
    end loop;
  end if;

  for item in select value from jsonb_array_elements(p_invoice->'invoiceItems') loop
    gross := public._invoice_club_row_gross(item);
    regular_row := public._invoice_discount_amount(gross,item->>'discount_type',public._invoice_discount_number(item->>'discount'));
    row_data := row_data||jsonb_build_array(jsonb_build_object('gross',gross,'regular',regular_row,'club',0,'global',0,
      'net',gross-regular_row,'vatType',coalesce(item->>'vat_type','percent'),'vatValue',greatest(0,public._invoice_discount_number(item->>'vat')),
      'parts','[]'::jsonb));
  end loop;

  for item in select value from jsonb_array_elements(matched_options) where value->>'scope'='row' loop
    select coalesce(sum((x.value->>'net')::numeric),0) into available_base
      from jsonb_array_elements(row_data) with ordinality x(value,ordinality)
      where item->'rows' @> to_jsonb(array[x.ordinality]);
    discount := public._invoice_discount_amount(available_base,item->>'type',(item->>'value')::numeric,(item->>'cap')::numeric);
    if discount=0 then
      issues := issues||jsonb_build_array(jsonb_build_object('key',item->>'key','message','مبلغ قابل تخفیف برای این پاداش وجود ندارد.'));
      continue;
    end if;
    cumulative := 0; prev_allocated := 0;
    for entry in select value,ordinality from jsonb_array_elements(row_data) with ordinality
      where item->'rows' @> to_jsonb(array[ordinality]) order by ordinality loop
      net := (entry.value->>'net')::numeric;
      cumulative := cumulative+net;
      allocated := round(discount*cumulative/available_base,2)-prev_allocated;
      prev_allocated := prev_allocated+allocated;
      if allocated=0 then continue; end if;
      row_data := jsonb_set(row_data,array[(entry.ordinality-1)::text],entry.value||jsonb_build_object(
        'net',net-allocated,'club',(entry.value->>'club')::numeric+allocated,'parts',(entry.value->'parts')||
          jsonb_build_array(jsonb_build_object('title',item->>'title','type',item->>'type','value',item->'value','amount',allocated))));
    end loop;
    applied := applied||jsonb_build_array(item||jsonb_build_object('amount',discount));
  end loop;

  select coalesce(sum((x->>'net')::numeric + case when p_official then 0
    when x->>'vatType'='percent' then round((x->>'net')::numeric*(x->>'vatValue')::numeric/100,2)
    else (x->>'vatValue')::numeric end),0)
  into subtotal from jsonb_array_elements(row_data) x;
  manual_global := public._invoice_discount_amount(subtotal,p_invoice->>'global_discount_type',
    public._invoice_discount_number(p_invoice->>'global_discount_value'));
  remainder := subtotal-manual_global;
  for item in select value from jsonb_array_elements(matched_options) where value->>'scope'='invoice' loop
    discount := public._invoice_discount_amount(remainder,item->>'type',(item->>'value')::numeric,(item->>'cap')::numeric);
    if discount=0 then
      issues := issues||jsonb_build_array(jsonb_build_object('key',item->>'key','message','مبلغ قابل تخفیف برای این پاداش وجود ندارد.'));
      continue;
    end if;
    remainder := remainder-discount;
    club_global := club_global+discount;
    applied := applied||jsonb_build_array(item||jsonb_build_object('amount',discount));
  end loop;

  cumulative := 0; prev_allocated := 0;
  for item in select value from jsonb_array_elements(row_data) loop
    net := (item->>'net')::numeric;
    global_row := 0;
    if p_official and subtotal>0 then
      cumulative := cumulative+net;
      global_row := round((manual_global+club_global)*cumulative/subtotal,2)-prev_allocated;
      prev_allocated := prev_allocated+global_row;
    end if;
    net := net-global_row;
    vat_value := (item->>'vatValue')::numeric;
    tax := case when item->>'vatType'='percent' then round(net*vat_value/100,2) else vat_value end;
    tax_total := tax_total+tax;
    row_total := net+tax;
    gross := (item->>'gross')::numeric;
    club_row := (item->>'club')::numeric;
    regular_row := (item->>'regular')::numeric;
    rows_result := rows_result||jsonb_build_array(jsonb_build_object('gross',gross,'manual',regular_row,
      'club',club_row,'global',global_row,'discount',regular_row+club_row+global_row,'net',net,'vat',tax,
      'vatRate',case when item->>'vatType'='percent' then vat_value else 0 end,'total',row_total,'parts',item->'parts'));
  end loop;
  return jsonb_build_object('rows',rows_result,'applications',applied,'issues',issues,'itemFingerprint',item_fingerprint,'manualGlobal',manual_global,
    'clubGlobal',club_global,'vat',tax_total,'total',remainder+case when p_official then tax_total else 0 end);
end;
$$;

create or replace function public._invoice_discount_code_template()
returns trigger language plpgsql security definer set search_path=public as $$
declare rule public.customer_loyalty_rules%rowtype; award public.customer_club_awards%rowtype; reward jsonb;
begin
  if auth.role()='authenticated' and pg_trigger_depth()=1 and not public._customer_club_can_edit() then
    raise exception 'اجازهٔ مدیریت کدهای تخفیف را ندارید.' using errcode='42501';
  end if;
  if tg_op='DELETE' then
    if pg_trigger_depth()=1 and old.metadata ? 'award_id' then raise exception 'برای متوقف‌کردن کد صادرشده، آن را غیرفعال کنید.'; end if;
    return old;
  end if;
  if new.discount_type='percent' and new.discount_value>100 then raise exception 'درصد تخفیف باید حداکثر ۱۰۰ باشد.'; end if;
  if new.max_uses<1 or new.per_customer_max_uses<1 or new.max_discount_amount<0 or new.starts_at>new.ends_at
    or jsonb_typeof(new.invoice_conditions)<>'array' then raise exception 'سقف مصرف، مبلغ، شرایط یا بازهٔ کد تخفیف معتبر نیست.'; end if;
  if tg_op='UPDATE' then
    if old.metadata ? 'award_id' and (new.customer_id,new.org_id,new.code,new.club_valid_until,new.metadata->>'award_id')
      is distinct from (old.customer_id,old.org_id,old.code,old.club_valid_until,old.metadata->>'award_id') then
      raise exception 'مالک، کد و زمان انقضای پاداش صادرشده ثابت است.';
    end if;
    if old.metadata ? 'award_id' and
      (new.title,new.discount_type,new.discount_value,new.max_discount_amount,new.invoice_conditions)
      is distinct from (old.title,old.discount_type,old.discount_value,old.max_discount_amount,old.invoice_conditions) then
      if exists(select 1 from public.customer_discount_redemptions d where d.org_id=old.org_id and d.discount_code_id=old.id) then
        raise exception 'مبلغ و شرایط کد مصرف‌شده قابل تغییر نیست.';
      end if;
      update public.customer_club_awards set title=new.title,discount_type=new.discount_type,value=new.discount_value
      where org_id=old.org_id and discount_code_id=old.id;
    end if;
    return new;
  end if;
  if new.metadata ? 'award_id' then
    select * into award from public.customer_club_awards where org_id=new.org_id and id::text=new.metadata->>'award_id'
      and customer_id=new.customer_id and discount_code_id is null and kind='discount';
    if not found then raise exception 'پاداش مرتبط با کد معتبر نیست.'; end if;
    select * into rule from public.customer_loyalty_rules where org_id=new.org_id and id=award.rule_id;
    select value into reward from jsonb_array_elements(rule.config->'rewards')
      where starts_with(award.issuance_key,rule.id::text||':'||(value->>'key')||':');
    new.invoice_conditions := coalesce(rule.config->'invoice_conditions','[]')||coalesce(reward->'invoice_conditions','[]');
    new.max_discount_amount := (reward->>'max_discount_amount')::numeric;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_invoice_discount_code_template on public.customer_discount_codes;
create trigger trg_invoice_discount_code_template before insert or update or delete on public.customer_discount_codes
  for each row execute function public._invoice_discount_code_template();

create or replace function public.save_customer_club_level_discounts(p_rule uuid,p_changes jsonb,p_apply_to_issued boolean default null)
returns integer language plpgsql security definer set search_path=public as $$
declare
  organization uuid := public.current_org_id();
  previous public.customer_loyalty_rules%rowtype;
  changes public.customer_loyalty_rules%rowtype;
  target record;
  affected integer := 0;
begin
  if organization is null or not public._customer_club_can_edit()
    or not public.org_has_plan_feature(organization,'customer_club',true) then
    raise exception 'اجازهٔ ویرایش پاداش سطح را ندارید.' using errcode='42501';
  end if;
  select * into strict previous from public.customer_loyalty_rules where org_id=organization and id=p_rule and rule_type='leveling';
  if p_changes ? 'expected_updated_at' and previous.updated_at is distinct from (p_changes->>'expected_updated_at')::timestamptz then
    raise exception 'طرح تغییر کرده است. آن را دوباره باز کنید.';
  end if;
  changes := jsonb_populate_record(previous,p_changes);
  for target in
    select c.id as code_id,a.id as award_id,r.value as reward
    from public.customer_club_awards a
    join public.customer_discount_codes c on c.org_id=a.org_id and c.id=a.discount_code_id
    join lateral jsonb_array_elements(changes.config->'rewards') r
      on starts_with(a.issuance_key,p_rule::text||':'||(r.value->>'key')||':') and r.value->>'kind'='discount'
    where a.org_id=organization and a.rule_id=p_rule and a.kind='discount' and a.revoked_at is null
      and (a.expires_at is null or a.expires_at>now()) and c.is_active
      and (c.club_valid_until is null or c.club_valid_until>now())
      and (c.ends_at is null or c.ends_at>=(now() at time zone 'Asia/Tehran')::date)
      and not exists(select 1 from public.customer_discount_redemptions d where d.org_id=organization and d.discount_code_id=c.id)
      and (c.title,c.discount_type,c.discount_value,c.max_discount_amount,c.invoice_conditions)
      is distinct from (r.value->>'title', r.value->>'discount_type', (r.value->>'value')::numeric,
        (r.value->>'max_discount_amount')::numeric, coalesce(changes.config->'invoice_conditions','[]')||coalesce(r.value->'invoice_conditions','[]'))
    order by c.id
  loop
    if p_apply_to_issued is true then
      perform 1 from public.customer_discount_codes where org_id=organization and id=target.code_id for update;
      if exists(select 1 from public.customer_discount_redemptions d where d.org_id=organization and d.discount_code_id=target.code_id)
        or not exists(select 1 from public.customer_club_awards a join public.customer_discount_codes c on c.org_id=a.org_id and c.id=a.discount_code_id
          where a.org_id=organization and a.id=target.award_id and a.revoked_at is null and (a.expires_at is null or a.expires_at>clock_timestamp())
            and c.is_active and (c.club_valid_until is null or c.club_valid_until>clock_timestamp())
            and (c.ends_at is null or c.ends_at>=(clock_timestamp() at time zone 'Asia/Tehran')::date)) then continue; end if;
      update public.customer_discount_codes set title=target.reward->>'title',discount_type=target.reward->>'discount_type',
        discount_value=(target.reward->>'value')::numeric,max_discount_amount=(target.reward->>'max_discount_amount')::numeric,
        invoice_conditions=coalesce(changes.config->'invoice_conditions','[]')||coalesce(target.reward->'invoice_conditions','[]')
      where org_id=organization and id=target.code_id;
      update public.customer_club_awards set title=target.reward->>'title',discount_type=target.reward->>'discount_type',
        value=(target.reward->>'value')::numeric,instructions=coalesce(target.reward->>'instructions','')
      where org_id=organization and id=target.award_id;
    end if;
    affected := affected+1;
  end loop;
  if p_apply_to_issued is not null then
    update public.customer_loyalty_rules set name=changes.name,reward_type=changes.reward_type,reward_amount=changes.reward_amount,
      reward_percent=changes.reward_percent,max_reward_amount=changes.max_reward_amount,conditions_all=changes.conditions_all,
      conditions_any=changes.conditions_any,config=changes.config,starts_at=changes.starts_at,ends_at=changes.ends_at,
      is_active=changes.is_active where id=p_rule and org_id=organization and updated_at=previous.updated_at;
    if not found then raise exception 'طرح تغییر کرده است. آن را دوباره باز کنید.'; end if;
  end if;
  return affected;
end;
$$;

create or replace function public._invoice_club_access(p_org uuid,p_invoice uuid,p_action text)
returns boolean language sql stable set search_path=public as $$
  select p_org is not null and p_org=public.current_org_id() and auth.uid() is not null
    and public.current_user_can_module_field('invoices',p_action,'invoiceItems')
    and (p_invoice is null or exists(select 1 from public.invoices i where i.id=p_invoice and i.org_id=p_org
      and public.kalam_can_view_module_record_by_assignee('invoices',i.org_id,i.assignee_type,i.assignee_id,i.assignee_role_id)));
$$;

create or replace function public.invoice_club_checkout(p_customer uuid,p_invoice uuid default null,p_draft jsonb default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  organization uuid := public.current_org_id();
  options jsonb;
  selected_options jsonb;
  calculation jsonb;
  saved public.invoices%rowtype;
begin
  if not coalesce(public._invoice_club_access(organization,p_invoice,'view')
      or (p_invoice is null and public._invoice_club_access(organization,null,'create')),false)
    or not public.kalam_can_view_related_communication_target('customers',p_customer,organization)
    or not public.org_has_plan_feature(organization,'customer_club',true) then
    return '{"options":[],"awards":[]}'::jsonb;
  end if;
  if p_draft is not null then
    select * into saved from public.invoices where id=p_invoice and org_id=organization;
    if p_customer=saved.customer_id and p_draft->'club_discount_selections'=saved.club_discount_selections
      and p_draft->'invoiceItems'=saved."invoiceItems" and coalesce(p_draft->'payments','[]')=coalesce(saved.payments,'[]')
      and coalesce(p_draft->>'global_discount_type','amount')=coalesce(saved.global_discount_type,'amount')
      and public._invoice_discount_number(p_draft->>'global_discount_value')=coalesce(saved.global_discount_value,0) then
      calculation := coalesce(saved.taxpayer_financial_snapshot,saved.club_discount_snapshot);
    end if;
    if calculation is null then
      calculation := public._invoice_club_calculate(coalesce(to_jsonb(saved),'{}')||p_draft||
        jsonb_build_object('id',p_invoice,'org_id',organization,'customer_id',p_customer),false,false,
        case when p_customer=saved.customer_id then saved.club_discount_snapshot end);
    end if;
    select coalesce(jsonb_agg(to_jsonb(o) order by o.title,o.key),'[]') into selected_options
    from public._invoice_club_discount_options(organization,p_customer,p_invoice,p_draft->'club_discount_selections') o
    where o.available;
    return jsonb_build_object('options',selected_options,'awards','[]'::jsonb,'calculation',calculation);
  end if;
  select coalesce(jsonb_agg(to_jsonb(o) order by o.title,o.key),'[]') into options
  from (select * from public._invoice_club_discount_options(organization,p_customer,p_invoice)
    where available order by title,key limit 100) o;
  return jsonb_build_object('options',options,'awards',public._customer_club_award_list(organization,p_customer,'available'));
end;
$$;

create or replace function public._invoice_club_before_save()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  previous jsonb;
  fiscal jsonb;
  draft jsonb;
  raw_subtotal numeric;
  changed boolean := true;
  approving boolean := current_setting('kalam.approve_taxpayer_invoice',true)=new.id::text;
begin
  if tg_op='UPDATE' then
    previous := old.club_discount_snapshot;
    fiscal := old.taxpayer_financial_snapshot;
    changed := (new.customer_id,new."invoiceItems",new.payments,new.global_discount_type,new.global_discount_value,new.club_discount_selections,new.status)
      is distinct from (old.customer_id,old."invoiceItems",old.payments,old.global_discount_type,old.global_discount_value,old.club_discount_selections,old.status);
    if ((new.customer_id,new."invoiceItems",new.global_discount_type,new.global_discount_value,new.club_discount_selections)
      is distinct from (old.customer_id,old."invoiceItems",old.global_discount_type,old.global_discount_value,old.club_discount_selections)
      or (new.status is distinct from old.status and new.status in ('canceled','cancelled')))
      and exists(select 1 from public.taxpayer_invoice_submissions s where s.org_id=old.org_id and s.invoice_id=old.id
        and s.status in ('sending','sent','accepted','accepted_with_warnings','success','inquired')) then
      raise exception 'برای تغییر فاکتور ارسال‌شده از صورتحساب اصلاحی یا ابطالی استفاده کنید.';
    end if;
  end if;
  new.club_discount_snapshot := previous;
  new.taxpayer_financial_snapshot := fiscal;
  draft := to_jsonb(new);
  if auth.role()='authenticated' then
    if new.loyalty_discount_code_id is not null and (tg_op='INSERT' or
      (new.loyalty_discount_code_id,new.loyalty_discount_amount) is distinct from (old.loyalty_discount_code_id,old.loyalty_discount_amount)) then
      raise exception 'کدهای تخفیف را از بخش پاداش‌های فاکتور اعمال کنید.';
    end if;
    if (tg_op='INSERT' and new.club_discount_selections<>'[]'::jsonb
      or tg_op='UPDATE' and new.club_discount_selections is distinct from old.club_discount_selections)
      and not public.current_user_can_module_field('invoices',case when tg_op='INSERT' then 'create' else 'edit' end,'invoiceItems') then
      raise exception 'اجازهٔ تغییر پاداش این فاکتور را ندارید.' using errcode='42501';
    end if;
  end if;
  if approving then
    if previous is null and new.loyalty_discount_code_id is not null then
      -- Legacy global amount already includes that code. The fiscal calculation counts it once.
      draft := draft||jsonb_build_object('club_discount_selections','[]'::jsonb);
    end if;
    new.taxpayer_financial_snapshot := public._invoice_club_calculate(draft,true,false,previous);
  elsif changed then
    if fiscal is not null and tg_op='UPDATE' and
      (new.customer_id,new."invoiceItems",new.global_discount_type,new.global_discount_value,new.club_discount_selections)
      is distinct from (old.customer_id,old."invoiceItems",old.global_discount_type,old.global_discount_value,old.club_discount_selections) then
      new.taxpayer_financial_snapshot := null;
    end if;
    if new.status in ('canceled','cancelled') then
      new.club_discount_snapshot := null;
      new.taxpayer_financial_snapshot := null;
    elsif new.taxpayer_financial_snapshot is null and new.club_discount_selections is distinct from '[]'::jsonb and
      (tg_op='INSERT' or previous is null or (new.customer_id,new."invoiceItems",new.payments,new.global_discount_type,new.global_discount_value,new.club_discount_selections)
         is distinct from (old.customer_id,old."invoiceItems",old.payments,old.global_discount_type,old.global_discount_value,old.club_discount_selections)) then
      if new.org_id is null then new.org_id := public.current_org_id(); end if;
      if auth.role()='authenticated' and (new.org_id is distinct from public.current_org_id()
        or not public.current_user_can_module_field('invoices',case when tg_op='INSERT' then 'create' else 'edit' end,'invoiceItems')
        or not public.kalam_can_view_related_communication_target('customers',new.customer_id,new.org_id)) then
        raise exception 'اجازهٔ اعمال پاداش در این فاکتور را ندارید.' using errcode='42501';
      end if;
      draft := to_jsonb(new);
      if new.loyalty_discount_code_id is not null then
        raise exception 'برای افزودن پاداش جدید، کد قدیمی را از فاکتور بردارید.';
      end if;
      new.club_discount_snapshot := public._invoice_club_calculate(draft,false,true,
        case when tg_op='UPDATE' and new.customer_id=old.customer_id then previous end);
      if new.club_discount_snapshot->'issues'<>'[]'::jsonb then
        raise exception '%',new.club_discount_snapshot#>>'{issues,0,message}';
      end if;
      select coalesce(jsonb_agg(x->>'key'),'[]') into new.club_discount_selections
        from jsonb_array_elements(new.club_discount_snapshot->'applications') x;
    elsif new.club_discount_selections='[]'::jsonb then
      new.club_discount_snapshot := null;
    end if;
  end if;
  if coalesce(new.taxpayer_financial_snapshot,new.club_discount_snapshot) is not null then
    new.total_invoice_amount := (coalesce(new.taxpayer_financial_snapshot,new.club_discount_snapshot)->>'total')::numeric;
    new.remaining_balance := new.total_invoice_amount-coalesce(new.total_received_amount,0);
  elsif previous is not null or fiscal is not null then
    select coalesce(sum(public._invoice_discount_number(x->>'total_price')),0) into raw_subtotal
    from jsonb_array_elements(coalesce(new."invoiceItems",'[]')) x;
    new.total_invoice_amount := greatest(0,raw_subtotal-public._invoice_discount_amount(raw_subtotal,new.global_discount_type,new.global_discount_value));
    new.remaining_balance := new.total_invoice_amount-coalesce(new.total_received_amount,0);
  end if;
  return new;
end;
$$;
drop trigger if exists zz_invoice_club_before_save on public.invoices;
create trigger zz_invoice_club_before_save before insert or update on public.invoices
  for each row execute function public._invoice_club_before_save();

create or replace function public._invoice_club_record_uses()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  application jsonb;
  target uuid;
  selection jsonb;
  rule public.customer_loyalty_rules%rowtype;
  code public.customer_discount_codes%rowtype;
  mode text;
  days integer;
  activated timestamptz;
  expires timestamptz;
  context jsonb;
begin
  if tg_op='UPDATE' and new.club_discount_snapshot is not distinct from old.club_discount_snapshot then return new; end if;
  selection := new.club_discount_snapshot->'applications';
  delete from public.customer_discount_redemptions d where d.org_id=new.org_id and d.invoice_id=new.id
    and d.metadata @> '{"invoice_club":true}' and (d.customer_id<>new.customer_id or not exists(
      select 1 from jsonb_array_elements(selection) a where a->>'kind'='code' and a->>'id'=d.discount_code_id::text));
  delete from public.customer_club_invoice_plan_uses u where u.org_id=new.org_id and u.invoice_id=new.id
    and (u.customer_id<>new.customer_id or not exists(
      select 1 from jsonb_array_elements(selection) a where a->>'kind'='plan' and a->>'id'=u.rule_id::text));
  for application in select value from jsonb_array_elements(selection) loop
    target := (application->>'id')::uuid;
    if application->>'kind'='code' then
      update public.customer_discount_redemptions d set discount_amount=(application->>'amount')::numeric
      where d.org_id=new.org_id and d.invoice_id=new.id and d.discount_code_id=target and d.discount_amount is distinct from (application->>'amount')::numeric;
      if not exists(select 1 from public.customer_discount_redemptions d where d.org_id=new.org_id and d.invoice_id=new.id and d.discount_code_id=target) then
        insert into public.customer_discount_redemptions(org_id,invoice_id,customer_id,discount_code_id,discount_amount,metadata)
        values(new.org_id,new.id,new.customer_id,target,(application->>'amount')::numeric,'{"invoice_club":true}');
        select * into code from public.customer_discount_codes where org_id=new.org_id and id=target;
        perform public._customer_club_enqueue_awards(new.org_id,new.customer_id,'redemption',code.metadata->'notifications',
          jsonb_build_object('invoice_id',new.id,'discount_code_id',target,'rule_name',code.title,'amount',application->'amount',
            'plan_activated_at',coalesce(code.starts_at::timestamp at time zone 'Asia/Tehran',code.created_at),
            'plan_expires_at',least(code.club_valid_until,(code.ends_at+1)::timestamp at time zone 'Asia/Tehran'),
            'plan_duration_days',case when code.starts_at is not null and code.ends_at is not null then code.ends_at-code.starts_at+1 end));
      end if;
    else
      select * into rule from public.customer_loyalty_rules where org_id=new.org_id and id=target;
      mode := rule.config#>>'{timing,mode}';
      days := (rule.config#>>'{timing,days}')::int;
      if mode='personal' then
        insert into public.customer_club_activations(org_id,rule_id,customer_id,activated_at,expires_at)
        values(new.org_id,target,new.customer_id,now(),((now() at time zone 'Asia/Tehran')+make_interval(days=>days)) at time zone 'Asia/Tehran')
        on conflict do nothing;
        select a.activated_at,a.expires_at into activated,expires from public.customer_club_activations a
          where a.org_id=new.org_id and a.rule_id=target and a.customer_id=new.customer_id;
      elsif mode='global' then
        activated := rule.club_activated_at;
        expires := ((activated at time zone 'Asia/Tehran')+make_interval(days=>days)) at time zone 'Asia/Tehran';
      else
        activated := coalesce(rule.starts_at::timestamp at time zone 'Asia/Tehran',rule.created_at);
        expires := (rule.ends_at+1)::timestamp at time zone 'Asia/Tehran';
        days := rule.ends_at-rule.starts_at+1;
      end if;
      insert into public.customer_club_invoice_plan_uses(org_id,invoice_id,customer_id,rule_id,amount)
      values(new.org_id,new.id,new.customer_id,target,(application->>'amount')::numeric)
      on conflict (org_id,rule_id,invoice_id) do nothing;
      if found then
        context := jsonb_build_object('invoice_id',new.id,'rule_id',target,'rule_name',rule.name,'amount',application->'amount',
          'plan_activated_at',activated,'plan_expires_at',expires,'plan_duration_days',days);
        perform public._customer_club_enqueue_awards(new.org_id,new.customer_id,'condition_met',rule.config->'notifications',context);
        perform public._customer_club_enqueue_awards(new.org_id,new.customer_id,'redemption',rule.config->'notifications',context);
        perform public._customer_club_enqueue_awards(new.org_id,new.customer_id,'reminder',rule.config->'notifications',context);
      else
        update public.customer_club_invoice_plan_uses set amount=(application->>'amount')::numeric
        where org_id=new.org_id and invoice_id=new.id and rule_id=target;
      end if;
    end if;
  end loop;
  return new;
end;
$$;
drop trigger if exists trg_customer_club_invoice_record_uses on public.invoices;
create trigger trg_customer_club_invoice_record_uses after insert or update on public.invoices
  for each row execute function public._invoice_club_record_uses();

-- The application and its consumption are written together by the invoice trigger.
revoke insert,update,delete on public.customer_discount_redemptions from authenticated;

create or replace function public.invoice_taxpayer_financials(p_invoice uuid,p_confirmed_revision text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  organization uuid := public.current_org_id();
  inv public.invoices%rowtype;
  base jsonb;
  official jsonb;
  revision text;
begin
  if not coalesce(public._invoice_club_access(organization,p_invoice,'edit'),false)
    or not public.org_has_plan_feature(organization,'taxpayer_system',true) then
    raise exception 'اجازهٔ آماده‌سازی فاکتور رسمی را ندارید.' using errcode='42501';
  end if;
  select * into strict inv from public.invoices where id=p_invoice and org_id=organization for update;
  if exists(select 1 from public.taxpayer_invoice_submissions s where s.org_id=organization and s.invoice_id=p_invoice
    and s.status in ('sending','sent','accepted','accepted_with_warnings','success','inquired')) then
    raise exception 'برای فاکتور ارسال‌شده از گردش اصلاح یا ابطال استفاده کنید.';
  end if;
  revision := inv.updated_at::text;
  base := coalesce(inv.taxpayer_financial_snapshot,inv.club_discount_snapshot,
    public._invoice_club_calculate(to_jsonb(inv),false,false));
  official := public._invoice_club_calculate(to_jsonb(inv),true,false,inv.club_discount_snapshot);
  if p_confirmed_revision is not null then
    if p_confirmed_revision<>revision then raise exception 'فاکتور تغییر کرده است. مبالغ جدید را دوباره بررسی کنید.'; end if;
    perform set_config('kalam.approve_taxpayer_invoice',p_invoice::text,true);
    update public.invoices set taxpayer_financial_snapshot=official where id=p_invoice and org_id=organization;
    perform set_config('kalam.approve_taxpayer_invoice','',true);
  end if;
  return jsonb_build_object('revision',revision,'oldTotal',inv.total_invoice_amount,'newTotal',official->'total',
    'oldVat',base->'vat','newVat',official->'vat','discount',official->'manualGlobal','clubDiscount',official->'clubGlobal');
end;
$$;

create or replace function public.get_public_invoice_club_discount(p_system_code text)
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('clubGlobal',s.data->'clubGlobal','manualGlobal',s.data->'manualGlobal',
    'fiscal',i.taxpayer_financial_snapshot is not null,
    'rows',(select coalesce(jsonb_agg(jsonb_build_object('club',x.row->'club','total',x.row->'total','vat',x.row->'vat')
      order by case when item.row->>'order_index' ~ '^-?[0-9]+(\.[0-9]+)?$' then (item.row->>'order_index')::numeric else x.ordinality end),'[]')
      from jsonb_array_elements(s.data->'rows') with ordinality x(row,ordinality)
      join jsonb_array_elements(i."invoiceItems") with ordinality item(row,ordinality) using(ordinality)))
  from public.invoices i cross join lateral (select coalesce(i.taxpayer_financial_snapshot,i.club_discount_snapshot) data) s
  where i.org_id=public._resolve_org_for_public_invoice(p_system_code,'invoices')
    and (i.public_slug=p_system_code or i.public_token=p_system_code) and s.data is not null limit 1;
$$;

create or replace function public.invoice_taxpayer_can_send(p_invoice uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select public._invoice_club_access(public.current_org_id(),p_invoice,'edit')
    and public.org_has_plan_feature(public.current_org_id(),'taxpayer_system',true);
$$;

create or replace function public._invoice_taxpayer_claim_send()
returns trigger language plpgsql security definer set search_path=public as $$
declare inv public.invoices%rowtype;
begin
  if new.status<>'sending' or coalesce(new.invoice_subject,'1') not in ('1','4') then return new; end if;
  if auth.role()='authenticated' then raise exception 'ارسال فاکتور باید از مسیر سامانه مؤدیان انجام شود.' using errcode='42501'; end if;
  select * into inv from public.invoices where id=new.invoice_id and org_id=new.org_id for update;
  if not found or inv.taxpayer_financial_snapshot is null or
    inv.updated_at is distinct from (new.request_payload#>>'{_kalam_debug,invoice_revision}')::timestamptz then
    raise exception 'فاکتور تغییر کرده است. محاسبهٔ رسمی را دوباره تأیید کنید.';
  end if;
  if exists(select 1 from public.taxpayer_invoice_submissions s where s.org_id=new.org_id and s.invoice_id=new.invoice_id
    and s.status in ('sending','sent','accepted','accepted_with_warnings','success','inquired')) then
    raise exception 'ارسال صورتحساب قبلاً ثبت شده است.';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_invoice_taxpayer_claim_send on public.taxpayer_invoice_submissions;
create trigger trg_invoice_taxpayer_claim_send before insert on public.taxpayer_invoice_submissions
  for each row execute function public._invoice_taxpayer_claim_send();

revoke all on function public._invoice_discount_number(text),public._invoice_discount_amount(numeric,text,numeric,numeric),
  public._invoice_club_row_gross(jsonb),
  public._invoice_club_discount_options(uuid,uuid,uuid,jsonb),public._invoice_club_calculate(jsonb,boolean,boolean,jsonb),
  public._invoice_club_access(uuid,uuid,text),public._invoice_club_before_save(),public._invoice_club_record_uses(),
  public._invoice_discount_code_template(),public.save_customer_club_level_discounts(uuid,jsonb,boolean),
  public.invoice_taxpayer_can_send(uuid),public._invoice_taxpayer_claim_send(),
  public.invoice_club_checkout(uuid,uuid,jsonb),public.invoice_taxpayer_financials(uuid,text),public.get_public_invoice_club_discount(text)
  from public,anon,authenticated;
grant execute on function public.invoice_club_checkout(uuid,uuid,jsonb),public.invoice_taxpayer_financials(uuid,text),
  public.save_customer_club_level_discounts(uuid,jsonb,boolean),public.invoice_taxpayer_can_send(uuid) to authenticated;
grant execute on function public.get_public_invoice_club_discount(text) to anon,authenticated;

commit;
