begin;

-- Keep existing shared messages available to levels that have not yet been configured.
create or replace function public._customer_club_level_message_config(p_notifications jsonb, p_level_key text)
returns jsonb language sql immutable set search_path = public as $$
  select coalesce(p_notifications->'by_level'->p_level_key,
    (case when jsonb_typeof(p_notifications->'promotion')='object' then jsonb_build_object('promotion',p_notifications->'promotion') else '{}' end)
    || (case when jsonb_typeof(p_notifications->'downgrade')='object' then jsonb_build_object('downgrade',p_notifications->'downgrade') else '{}' end));
$$;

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
  if exists (select 1 from jsonb_each(p_notifications) n where n.key not in ('promotion','downgrade')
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

revoke all on function public._customer_club_level_message_config(jsonb,text),
  public.save_customer_club_level_message_config(text,jsonb,jsonb) from public, anon;
grant execute on function public.save_customer_club_level_message_config(text,jsonb,jsonb) to authenticated;


create or replace function public.save_customer_club_level_notifications(p_notifications jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare org uuid := public.current_org_id();
begin
  if not public._customer_club_can_edit() then raise exception 'اجازهٔ ویرایش پیام‌های سطح را ندارید.'; end if;
  if jsonb_typeof(p_notifications) is distinct from 'object' then raise exception 'تنظیم پیام معتبر نیست.'; end if;
  insert into public.customer_club_level_settings(org_id,settings,notifications)
  values(org,public._customer_club_levels(org)-'revision',p_notifications-'by_level')
  on conflict(org_id) do update set notifications=excluded.notifications ||
    case when customer_club_level_settings.notifications ? 'by_level' then
      jsonb_build_object('by_level',customer_club_level_settings.notifications->'by_level') else '{}' end;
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
  if current_level.ordinality is null or current_level.ordinality=previous_level.ordinality then return new; end if;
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
  perform public._customer_club_enqueue_awards(new.org_id,new.customer_id,level_event_type,
    public._customer_club_level_message_config(settings,new.payload->>'to'),jsonb_build_object(
    'level_event_id',new.id,'previous_level_name',coalesce(previous_level.value->>'label','عادی'),
    'current_level_name',current_level.value->>'label'));
  return new;
end;
$$;

-- The same row matcher is used for checkout, invoice-based credits and payment gates.
create or replace function public._customer_club_condition_items(p_items jsonb)
returns jsonb language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(case when jsonb_typeof(x.value)='object' then x.value||jsonb_build_object(
    'discount',public._invoice_discount_number(x.value->>'discount'),
    'discount_type',coalesce(x.value->>'discount_type','amount'),
    'discount_amount',d.amount,
    'discount_percent',case when g.gross>0 then round(d.amount*100/g.gross,4) else 0 end)
    else x.value end order by x.ordinality),'[]')
  from jsonb_array_elements(case when jsonb_typeof(p_items)='array' then p_items else '[]' end) with ordinality x(value,ordinality)
  cross join lateral (select public._invoice_club_row_gross(x.value) gross) g
  cross join lateral (select public._invoice_discount_amount(g.gross,x.value->>'discount_type',
    public._invoice_discount_number(x.value->>'discount')) amount) d;
$$;

create or replace function public._customer_club_matching_rows(p_invoice jsonb,p_conditions jsonb,p_table text)
returns integer[] language sql stable set search_path = public as $$
  with table_conditions as (
    select value from jsonb_array_elements(p_conditions) where value->>'field'=p_table
      and value->>'operator' in ('table_any','table_all')
  ), row_conditions as (
    select child from table_conditions c
    cross join lateral jsonb_array_elements(case when jsonb_typeof(c.value->'value')='array' then c.value->'value' else '[]' end) child
  )
  select coalesce(array_agg(r.ordinality::integer order by r.ordinality),'{}')
  from jsonb_array_elements(case when jsonb_typeof(p_invoice->p_table)='array' then p_invoice->p_table else '[]' end)
    with ordinality r(value,ordinality)
  where p_table in ('invoiceItems','payments') and exists(select 1 from table_conditions)
    and not exists (select 1 from table_conditions c where jsonb_typeof(c.value->'value') is distinct from 'array' or c.value->'value'='[]')
    and jsonb_typeof(r.value)='object' and coalesce(r.value->>'deleted_at','')=''
    and not (r.value @> '{"is_deleted":true}' or r.value @> '{"deleted":true}' or r.value @> '{"_deleted":true}'
      or r.value @> '{"__deleted":true}' or r.value @> '{"_destroy":true}')
    and not exists(select 1 from row_conditions c where c.child->>'operator' in ('table_any','table_all')
      or public.record_scope_condition_matches(r.value||jsonb_build_object('__condition_org_id',p_invoice->'org_id'),c.child) is not true);
$$;

create or replace function public._customer_club_invoice_conditions_match(p_invoice jsonb,p_conditions jsonb,p_saved_item_scope boolean default false)
returns boolean language sql stable set search_path = public as $$
  select case when jsonb_typeof(p_conditions) is distinct from 'array' then false else
    not exists (select 1 from jsonb_array_elements(p_conditions) c
      where not (coalesce(c->>'field','') in ('invoiceItems','payments') and coalesce(c->>'operator','') in ('table_any','table_all'))
      and public.record_scope_condition_matches(p_invoice,c) is not true)
    and not exists (
      select 1 from jsonb_array_elements(p_conditions) c
      where c->>'field'='payments' and c->>'operator' in ('table_any','table_all')
      and cardinality(public._customer_club_matching_rows(p_invoice,p_conditions,'payments'))=0)
    and (p_saved_item_scope or not exists (
      select 1 from jsonb_array_elements(p_conditions) c
      where c->>'field'='invoiceItems' and c->>'operator' in ('table_any','table_all')
      and cardinality(public._customer_club_matching_rows(p_invoice,p_conditions,'invoiceItems'))=0))
  end;
$$;

create or replace function public._customer_club_invoice_reward_amount(
  p_invoice jsonb,p_conditions jsonb,p_type text,p_amount numeric,p_percent numeric,p_cap numeric
) returns numeric language plpgsql stable set search_path = public as $$
declare
  items jsonb;
  eligible integer[];
  snapshot jsonb := coalesce(nullif(p_invoice->'taxpayer_financial_snapshot','null'),nullif(p_invoice->'club_discount_snapshot','null'));
  invoice_total numeric := greatest(0,public._invoice_discount_number(p_invoice->>'total_invoice_amount'));
  base numeric := invoice_total;
  line_count integer := 1;
begin
  if jsonb_typeof(p_conditions)='array' and exists (select 1 from jsonb_array_elements(p_conditions) c
    where c->>'field'='invoiceItems' and c->>'operator' in ('table_any','table_all')) then
    items := public._customer_club_condition_items(p_invoice->'invoiceItems');
    eligible := public._customer_club_matching_rows(p_invoice||jsonb_build_object('invoiceItems',items),p_conditions,'invoiceItems');
    line_count := cardinality(eligible);
    if p_type='percent' and line_count>0 then
      -- Apply document-wide adjustments proportionally, using the recorded line totals.
      with totals as (
        select r.ordinality, greatest(0,coalesce(
          nullif(snapshot->'rows'->((r.ordinality-1)::integer)->>'total','')::numeric,
          nullif(r.value->>'total_price','')::numeric,
          public._invoice_club_row_gross(r.value)-public._invoice_discount_number(r.value->>'discount_amount'))) as total
        from jsonb_array_elements(items) with ordinality r(value,ordinality)
        where jsonb_typeof(r.value)='object' and coalesce(r.value->>'deleted_at','')=''
          and not (r.value @> '{"is_deleted":true}' or r.value @> '{"deleted":true}' or r.value @> '{"_deleted":true}'
            or r.value @> '{"__deleted":true}' or r.value @> '{"_destroy":true}')
      )
      select coalesce(sum(total) filter (where ordinality=any(eligible)),0)
        * coalesce(least(1,invoice_total/nullif(sum(total),0)),0) into base from totals;
    end if;
  end if;
  if line_count=0 then return 0; end if;
  return least(p_cap, case when p_type='percent' then round(base*coalesce(p_percent,0)/100,2)
    else coalesce(p_amount,0)*line_count end);
end;
$$;

revoke all on function public._customer_club_condition_items(jsonb),
  public._customer_club_matching_rows(jsonb,jsonb,text), public._customer_club_invoice_conditions_match(jsonb,jsonb,boolean),
  public._customer_club_invoice_reward_amount(jsonb,jsonb,text,numeric,numeric,numeric) from public, anon;
grant execute on function public._customer_club_condition_items(jsonb),
  public._customer_club_matching_rows(jsonb,jsonb,text), public._customer_club_invoice_conditions_match(jsonb,jsonb,boolean),
  public._customer_club_invoice_reward_amount(jsonb,jsonb,text,numeric,numeric,numeric) to authenticated, service_role;


create or replace function public.customer_club_invoice_rule_conditions_match(
  p_invoice jsonb, p_customer jsonb, p_invoice_conditions jsonb, p_customer_all jsonb, p_customer_any jsonb
)
returns boolean language sql stable security invoker set search_path = public
as $$
  select case
    when p_invoice_conditions is null then
      jsonb_array_length(coalesce(p_customer_all, '[]'::jsonb)) = 0
      and jsonb_array_length(coalesce(p_customer_any, '[]'::jsonb)) = 0
    when jsonb_typeof(p_invoice_conditions) is distinct from 'array' then false
    when jsonb_array_length(p_invoice_conditions) = 0 then false
    else public._customer_club_invoice_conditions_match(
      case when p_invoice ? 'invoiceItems' then jsonb_set(p_invoice,'{invoiceItems}',public._customer_club_condition_items(p_invoice->'invoiceItems'))
        else p_invoice end,p_invoice_conditions
    ) and not exists (
      select 1 from jsonb_array_elements(coalesce(p_customer_all, '[]'::jsonb)) cond
      where public.record_scope_condition_matches(p_customer, cond) is not true
    ) and (
      jsonb_array_length(coalesce(p_customer_any, '[]'::jsonb)) = 0 or exists (
        select 1 from jsonb_array_elements(p_customer_any) cond
        group by cond->>'field'
        having case
          when bool_and(cond->>'operator' in ('neq', 'not_in', 'not_contains', 'is_false', 'is_null'))
            then bool_and(public.record_scope_condition_matches(p_customer, cond) is true)
          else bool_or(public.record_scope_condition_matches(p_customer, cond) is true)
        end
      )
    )
  end;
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
  item := public._customer_club_condition_items(p_invoice->'invoiceItems');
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
      is_match := public._customer_club_invoice_conditions_match(p_invoice,condition,retain_eligible);
      if not is_match then
        issues := issues||jsonb_build_array(jsonb_build_object('key',entry.value,'message','فاکتور با شرایط این پاداش منطبق نیست.'));
        continue;
      end if;
      is_row := exists(select 1 from jsonb_array_elements(condition) c where c->>'field'='invoiceItems' and c->>'operator' in ('table_any','table_all'));
      if retain_eligible then
        select coalesce(array_agg(x::int),'{}') into eligible from jsonb_array_elements_text(selected_rule->'rows') x;
      else
        eligible := public._customer_club_matching_rows(p_invoice,condition,'invoiceItems');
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

-- Removing a plan stops new issuance while preserving the records that reference it.
create or replace function public.archive_customer_club_rule(p_rule_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare organization uuid := public.current_org_id();
begin
  if public._customer_club_can_edit() is not true then
    raise exception 'اجازهٔ حذف طرح باشگاه را ندارید.' using errcode='42501';
  end if;
  update public.customer_loyalty_rules r set is_active=false,
    config=coalesce(r.config,'{}')||jsonb_build_object('archived_at',now())
  where r.org_id=organization and r.id=p_rule_id and r.config->>'archived_at' is null;
end;
$$;
revoke all on function public.archive_customer_club_rule(uuid) from public, anon;
grant execute on function public.archive_customer_club_rule(uuid) to authenticated;


create or replace function public._customer_club_rule_schedule()
returns trigger language plpgsql security definer set search_path = public as $$
declare timing jsonb := new.config->'timing'; item jsonb;
begin
  if auth.role() = 'authenticated' and (new.org_id is distinct from public.current_org_id() or not public._customer_club_can_edit()) then
    raise exception 'اجازهٔ ویرایش طرح باشگاه را ندارید.';
  end if;
  if tg_op='UPDATE' and old.config ? 'archived_at'
    and (new.is_active or old.config->'archived_at' is distinct from new.config->'archived_at') then
    raise exception 'طرح حذف‌شده قابل فعال‌سازی نیست.';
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
  if new.config ? 'extra_gifts' then
    if jsonb_typeof(new.config->'extra_gifts') is distinct from 'array'
      or jsonb_array_length(new.config->'extra_gifts')>30 then raise exception 'فهرست هدایای طرح معتبر نیست.'; end if;
    if exists (select 1 from jsonb_array_elements(new.config->'extra_gifts') g
      where jsonb_typeof(g) is distinct from 'object' or coalesce(length(trim(g->>'key')),0) not between 1 and 80
        or coalesce(length(trim(g->>'title')),0) not between 1 and 120
        or coalesce(length(trim(g->>'instructions')),0) not between 1 and 1000)
      or exists (select 1 from jsonb_array_elements(new.config->'extra_gifts') g group by g->>'key' having count(*)>1) then
      raise exception 'نام یا راهنمای هدیه معتبر نیست.';
    end if;
  end if;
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
      jsonb_build_array(jsonb_build_object('key','credit','title',p_rule.name,'kind','credit','value',p_amount,'instructions','در پرداخت فاکتور از اعتبار باشگاه استفاده کنید.'))
      || coalesce((select jsonb_agg(jsonb_build_object('key','gift:'||(g->>'key'),'kind','gift',
        'title',g->>'title','instructions',g->>'instructions'))
        from jsonb_array_elements(p_rule.config->'extra_gifts') g),'[]'::jsonb) end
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
  if item_count > 0 and p_rule.rule_type <> 'invoice_discount' then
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
      v_amount := public._customer_club_invoice_reward_amount(to_jsonb(new),v_rule.config->'invoice_conditions',
        v_rule.reward_type,v_rule.reward_amount,v_rule.reward_percent,v_rule.max_reward_amount);
      if v_amount <= 0 and coalesce(jsonb_array_length(v_rule.config->'extra_gifts'),0)=0 then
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

  if new.customer_id is not null and public.is_customer_purchase_status(new.status) then
    for v_rule in select r.* from public.customer_loyalty_rules r
      join jsonb_array_elements(new.club_discount_snapshot->'applications') application
        on application->>'kind'='plan' and application->>'id'=r.id::text
      where r.org_id=v_org_id and r.rule_type='invoice_discount' and r.is_active
        and coalesce(jsonb_array_length(r.config->'extra_gifts'),0)>0
    loop
      perform public._customer_club_issue_plan(v_rule,new.customer_id,'invoice:' || new.id,
        null,new.id,new.customer_id,0,coalesce(new.invoice_date,new.created_at::date,current_date));
    end loop;
  end if;
  update public.customer_club_awards a set revoked_at=now()
  from public.customer_loyalty_rules r
  where a.org_id=v_org_id and a.source_invoice_id=new.id and a.kind='gift'
    and a.fulfilled_at is null and a.revoked_at is null and r.org_id=a.org_id and r.id=a.rule_id
    and (not public.is_customer_purchase_status(new.status) or a.source_customer_id is distinct from new.customer_id
      or (r.rule_type='invoice_discount' and not exists (
        select 1 from jsonb_array_elements(new.club_discount_snapshot->'applications') application
        where application->>'kind'='plan' and application->>'id'=r.id::text))
      or not public._customer_club_rule_matches(to_jsonb(new),
        (select to_jsonb(c) from public.customers c where c.org_id=v_org_id and c.id=new.customer_id),
        r.config->'invoice_conditions',coalesce(r.config->'invoice_customer_conditions_all',r.conditions_all),
        coalesce(r.config->'invoice_customer_conditions_any',r.conditions_any)));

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
    v_amount := public._customer_club_invoice_reward_amount(to_jsonb(new),v_rule.config->'invoice_conditions',
      v_rule.reward_type,v_rule.reward_amount,v_rule.reward_percent,v_rule.max_reward_amount);
    if v_amount <= 0 and coalesce(jsonb_array_length(v_rule.config->'extra_gifts'),0)=0 then continue; end if;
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

commit;
