begin;
set local lock_timeout = '5s';

alter table public.cash_bank_operations drop constraint if exists chk_cash_bank_operations_status;
alter table public.cash_bank_operations add constraint chk_cash_bank_operations_status
  check (status in ('pending','approved','received','returned','canceled')) not valid;

create index if not exists idx_cash_bank_active_cheque
  on public.cash_bank_operations(org_id, cheque_id)
  where operation_type='payment' and status in ('received','approved') and cheque_id is not null;

-- Keep the tenant policy and intersect direct reads with the module entitlement.
drop policy if exists cash_bank_role_read on public.cash_bank_operations;
create policy cash_bank_role_read on public.cash_bank_operations as restrictive for select to authenticated
  using (org_id=public.current_org_id() and (select public.current_org_has_plan_module('cash_bank_operations',false))
    and (select public.current_user_can_module_field('cash_bank_operations','view','amount')));

create or replace function public.validate_cash_bank_operation() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.payment_type <> 'cheque' and new.cheque_id is not null then new.cheque_id := null; end if;
  if new.payment_type <> 'barter' then new.barter_id := null; end if;
  if new.payment_type='barter' and new.operation_type='receipt'
     and new.metadata->>'is_auto_generated'='true' then
    if new.status not in ('received','approved') then
      new.barter_id := null;
    elsif new.barter_id is null then
      if tg_op='UPDATE' and old.operation_type='receipt' and old.payment_type='barter' then
        new.barter_id := old.barter_id;
      end if;
      if new.barter_id is null then
        insert into public.barters(org_id,name,barter_date,initial_amount,remaining_amount,
          customer_id,supplier_id,source_invoice_id,source_purchase_invoice_id,notes,attachment_url,metadata)
        values(new.org_id,coalesce(nullif(new.metadata->>'barter_title',''),'تهاتر دریافتی'),new.operation_date,
          new.amount,new.amount,new.customer_id,new.supplier_id,new.sales_invoice_id,new.purchase_invoice_id,
          new.description,new.attachment_url,jsonb_build_object('auto_generated_from',jsonb_build_object(
            'table',new.metadata->>'source_table','record_id',new.metadata->>'source_record_id',
            'block',new.metadata->>'source_block_id','operation_id',new.id))) returning id into new.barter_id;
      end if;
    end if;
  end if;
  if new.operation_type='receipt' then new.transfer_fee := 0; end if;
  if new.cheque_id is distinct from old.cheque_id and
     coalesce(new.metadata->>'is_auto_generated','false') <> 'true' then
    if new.cheque_id is null then
      if old.cheque_id is not null then new.image_url := null; new.attachment_url := null; end if;
    else
      select image_url into new.image_url from public.cheques where id=new.cheque_id and org_id=new.org_id;
      if not found then raise exception 'cash_bank_cheque_unavailable'; end if;
      new.attachment_url := new.image_url;
    end if;
  end if;
  if new.amount <= 0 and new.status not in ('returned','canceled')
     and (tg_op='INSERT' or new.amount is distinct from old.amount or new.status is distinct from old.status) then
    raise exception 'cash_bank_invalid_amount';
  end if;
  if new.operation_type='transfer' and (
    num_nonnulls(new.payment_bank_account_id,new.payment_cash_box_id,new.payment_petty_fund_id) <> 1
    or num_nonnulls(new.receipt_bank_account_id,new.receipt_cash_box_id,new.receipt_petty_fund_id) <> 1
    or coalesce(new.payment_bank_account_id,new.payment_cash_box_id,new.payment_petty_fund_id)
      = coalesce(new.receipt_bank_account_id,new.receipt_cash_box_id,new.receipt_petty_fund_id)
  ) then raise exception 'cash_bank_invalid_transfer'; end if;
  return new;
end $$;
drop trigger if exists validate_cash_bank_operation on public.cash_bank_operations;
create trigger validate_cash_bank_operation before insert or update of amount,status,operation_type,payment_type,cheque_id,barter_id,transfer_fee,
  payment_bank_account_id,payment_cash_box_id,payment_petty_fund_id,
  receipt_bank_account_id,receipt_cash_box_id,receipt_petty_fund_id
  on public.cash_bank_operations for each row execute function public.validate_cash_bank_operation();

create or replace function public.set_cheque_collection_date() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status='cleared' and (tg_op='INSERT' or old.status is distinct from 'cleared') then
    new.cleared_at := coalesce(new.cleared_at,now());
  end if;
  return new;
end $$;

-- Lock the cheque itself before claiming it. Existing historical duplicates are
-- left intact and can be canceled without releasing the other active claim.
create or replace function public.mark_payment_cheque_as_spent() returns trigger
language plpgsql set search_path = public as $$
declare
  previous_id uuid;
  next_id uuid;
  cheque_status text;
  tenant uuid := coalesce(new.org_id,old.org_id);
begin
  if tg_op <> 'INSERT' and old.operation_type='payment' and old.status in ('received','approved') then
    previous_id := old.cheque_id;
  end if;
  if tg_op <> 'DELETE' and new.operation_type='payment' and new.status in ('received','approved') then
    next_id := new.cheque_id;
  end if;
  if previous_id is not distinct from next_id then return null; end if;
  perform 1 from public.cheques where org_id=tenant and id in (previous_id,next_id) order by id for update;
  if next_id is not null then
    select status into cheque_status from public.cheques where org_id=tenant and id=next_id;
    if cheque_status is distinct from 'new' or exists (
      select 1 from public.cash_bank_operations where org_id=tenant and cheque_id=next_id
        and id<>new.id and operation_type='payment' and status in ('received','approved')
    ) then raise exception 'cash_bank_cheque_unavailable'; end if;
    update public.cheques set status='paid', spent_date=new.operation_date,
      metadata=metadata || jsonb_build_object('spent_out',true,'spent_out_at',now(),
        'spent_out_source_table',new.metadata->>'source_table',
        'spent_out_source_record_id',new.metadata->>'source_record_id')
      where org_id=tenant and id=next_id and status='new';
    if not found then raise exception 'cash_bank_cheque_unavailable'; end if;
  end if;
  if previous_id is not null and not exists (
    select 1 from public.cash_bank_operations where org_id=tenant and cheque_id=previous_id
      and operation_type='payment' and status in ('received','approved')
  ) then
    update public.cheques set status='new',spent_date=null,
      metadata=metadata - array['spent_out','spent_out_at','spent_out_source_table','spent_out_source_record_id']
      where org_id=tenant and id=previous_id and status='paid';
  end if;
  return null;
end $$;
drop trigger if exists trg_mark_payment_cheque_as_spent on public.cash_bank_operations;
create trigger trg_mark_payment_cheque_as_spent after insert or delete or update of operation_type,status,cheque_id
  on public.cash_bank_operations for each row execute function public.mark_payment_cheque_as_spent();

-- Reconcile outgoing allocations under the same transaction as the operation.
create or replace function public.sync_cash_bank_barter() returns trigger
language plpgsql set search_path = public as $$
declare
  prior uuid;
  target uuid;
  tenant uuid := coalesce(new.org_id,old.org_id);
  item public.barters%rowtype;
  allocation jsonb;
  kept jsonb;
  used numeric;
  prior_key text;
  next_key text;
begin
  if tg_op <> 'INSERT' and old.operation_type in ('payment','receipt') and old.payment_type='barter' and old.status in ('received','approved') then
    prior := old.barter_id;
    prior_key := coalesce(old.metadata->>'allocation_key',old.metadata->>'source_row_key',old.id::text);
  end if;
  if tg_op <> 'DELETE' and new.operation_type in ('payment','receipt') and new.payment_type='barter' and new.status in ('received','approved') then
    target := new.barter_id;
    next_key := coalesce(new.metadata->>'allocation_key',new.metadata->>'source_row_key',new.id::text);
    if target is null and new.operation_type='payment' then raise exception 'cash_bank_barter_changed'; end if;
  end if;
  if prior is null and target is null then return null; end if;
  for item in select * from public.barters where org_id=tenant and id in (prior,target) order by id for update loop
    used := item.spent_amount;
    kept := item.allocations;
    if item.id=prior then
      select coalesce(jsonb_agg(a order by n),'[]') into kept
      from jsonb_array_elements(kept) with ordinality t(a,n)
      where not (a->>'operation_id' is not distinct from old.id::text
        or (a->>'id' is not distinct from prior_key and a->>'source_record_id' is not distinct from old.metadata->>'source_record_id'));
      if old.operation_type='payment' and kept<>item.allocations then used := greatest(0,used-old.amount); end if;
      if old.operation_type='receipt' and (target is distinct from prior or new.operation_type<>'receipt')
         and item.metadata->'auto_generated_from'->>'record_id'=old.metadata->>'source_record_id'
         and coalesce(item.metadata->'auto_generated_from'->>'operation_id',old.id::text)=old.id::text then
        if used>0 then raise exception 'cash_bank_barter_changed'; end if;
        item.status := 'canceled';
      end if;
    end if;
    if item.id=target then
      if item.status='canceled' then raise exception 'cash_bank_barter_changed'; end if;
      if new.operation_type='payment' then
        used := used+new.amount;
      elsif item.metadata->'auto_generated_from'->>'record_id'=new.metadata->>'source_record_id'
        and coalesce(item.metadata->'auto_generated_from'->>'operation_id',new.id::text)=new.id::text then
        item.initial_amount := new.amount;
      end if;
      allocation := jsonb_build_object('id',next_key,'operation_id',new.id,'operation_type',new.operation_type,
        'source_table',new.metadata->>'source_table','source_record_id',new.metadata->>'source_record_id',
        'source_block_id',new.metadata->>'source_block_id','date',new.operation_date,'status',new.status,
        'source_invoice_id',new.sales_invoice_id,'source_purchase_invoice_id',new.purchase_invoice_id,
        'supplier_id',new.supplier_id,'customer_id',new.customer_id,'employee_id',new.employee_id,
        'expense_account_id',new.metadata->>'expense_account_id','amount',new.amount,
        'description',new.description,'attachment_url',new.attachment_url,'updated_at',now());
      kept := kept || jsonb_build_array(allocation);
    end if;
    if used>item.initial_amount then raise exception 'cash_bank_barter_changed'; end if;
    update public.barters set initial_amount=item.initial_amount,spent_amount=used,remaining_amount=item.initial_amount-used,allocations=kept,
      status=case when item.status='canceled' then item.status when used=item.initial_amount then 'closed' when used>0 then 'partial' else 'open' end
      where id=item.id and org_id=tenant;
    if not found then raise exception 'cash_bank_barter_changed'; end if;
  end loop;
  if target is not null and not exists(select 1 from public.barters where org_id=tenant and id=target) then
    raise exception 'cash_bank_barter_changed';
  end if;
  return null;
end $$;
drop trigger if exists sync_cash_bank_barter on public.cash_bank_operations;
create trigger sync_cash_bank_barter after insert or delete or update of operation_type,payment_type,status,amount,barter_id,operation_date
  on public.cash_bank_operations for each row execute function public.sync_cash_bank_barter();

create or replace function public.cash_bank_date(value text, fallback date) returns date
language plpgsql stable set search_path = public as $$
begin
  if value ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' then return left(value,10)::date; end if;
  return fallback;
exception when invalid_datetime_format or datetime_field_overflow then return fallback;
end $$;

create or replace function public.cash_bank_number(value text) returns numeric
language sql immutable set search_path = public as $$
  select case when cleaned ~ '^-?[0-9]{1,30}([.][0-9]{1,12})?$' then cleaned::numeric else 0 end
  from (select translate(btrim(value),'۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩٫٬,','01234567890123456789.') cleaned) v;
$$;

create or replace function public.can_read_cash_bank() returns boolean
language sql stable set search_path = public as $$
  select public.current_org_id() is not null
    and public.current_org_has_plan_module('cash_bank_operations',false)
    and public.current_user_can_module_field('__accounting','view','cash_bank_page')
    and public.current_user_can_module_field('cash_bank_operations','view','amount')
    and not exists (
      select 1 from unnest(array['operation_type','payment_type','status','operation_date','description',
        'payment_account_id','receipt_account_id','customer_id','supplier_id','employee_id','cheque_id','transfer_fee']) f
      where not public.current_user_can_module_field('cash_bank_operations','view',f)
    );
$$;

create or replace view public.cash_bank_unified_ledger with (security_invoker = true) as
with account_directory as (
      select id::text, 'bank_accounts'::text module_id, concat_ws(' ', nullif(btrim(bank_name), ''), case when nullif(btrim(account_number), '') is not null then '(' || account_number || ')' end) label
      from public.bank_accounts where org_id = (select public.current_org_id())
      union all
      select id::text, 'cash_boxes'::text, concat_ws(' ', nullif(btrim(name), ''), case when nullif(btrim(code), '') is not null then '(' || code || ')' end)
      from public.cash_boxes where org_id = (select public.current_org_id())
      union all
      select id::text, 'petty_funds'::text, concat_ws(' ', nullif(btrim(name), ''), case when nullif(btrim(code), '') is not null then '(' || code || ')' end)
      from public.petty_funds where org_id = (select public.current_org_id())
    ), party_directory as (
      select id::text, 'customers'::text module_id, coalesce(nullif(btrim(concat_ws(' ', first_name, last_name)), ''), nullif(btrim(business_name), ''), nullif(btrim(system_code), ''), 'بدون عنوان') label from public.customers where org_id = (select public.current_org_id())
      union all select id::text, 'suppliers'::text, coalesce(nullif(btrim(business_name), ''), nullif(btrim(full_name), ''), nullif(btrim(system_code), ''), 'بدون عنوان') from public.suppliers where org_id = (select public.current_org_id())
      union all select id::text, 'profiles'::text, coalesce(nullif(btrim(full_name), ''), nullif(btrim(concat_ws(' ', first_name, last_name)), ''), 'بدون عنوان') from public.profiles where org_id = (select public.current_org_id())
      union all select id::text, 'employees'::text, coalesce(nullif(btrim(concat_ws(' ', first_name, last_name)), ''), nullif(btrim(system_code), ''), 'بدون عنوان') from public.employees where org_id = (select public.current_org_id())
    ), cheque_directory as materialized (
      select id::text, coalesce(nullif(concat_ws(' ', serial_no,
        case when sayad_id is not null then '(' || sayad_id || ')' end), ''), '-') label
      from public.cheques
      where org_id = (select public.current_org_id())
    ), documents as (
      select 'sales' as prefix, i.id, i.created_at, i.payments, i.invoice_date as document_date,
        coalesce(nullif(btrim(i.name),''),nullif(btrim(i.system_code),''),'-') as title,
        'customers' as party_module, i.customer_id as party_id, 'target_account' as account_field,
        case when r.is_return then 'sales_return_invoices' else 'invoices' end as module_id,
        case when r.is_return then 'payment' else 'receipt' end as direction,
        case when r.is_return then 'پرداخت برگشت از فروش' else 'دریافت فاکتور فروش' end as label
      from public.invoices i
      cross join lateral (select i.taxpayer_invoice_subject::text='4'
        or (i.taxpayer_invoice_pattern::text='2' and i.source_invoice_id is not null) as is_return) r
      where i.org_id=(select public.current_org_id())
      union all
      select 'purchase', i.id,i.created_at,i.payments,i.invoice_date,
        coalesce(nullif(btrim(i.name),''),nullif(btrim(i.system_code),''),'-'),
        'suppliers',i.supplier_id,'source_account',
        case when r.is_return then 'purchase_return_invoices' else 'purchase_invoices' end,
        case when r.is_return then 'receipt' else 'payment' end,
        case when r.is_return then 'دریافت برگشت از خرید' else 'پرداخت فاکتور خرید' end
      from public.purchase_invoices i
      cross join lateral (select i.taxpayer_invoice_subject::text='4'
        or (i.taxpayer_invoice_pattern::text='2' and i.source_invoice_id is not null) as is_return) r
      where i.org_id=(select public.current_org_id())
      union all
      select 'expense',e.id,e.created_at,e.payments,e.expense_date,
        coalesce(nullif(e.name,''),nullif(e.system_code,''),'-'),
        case when e.customer_id is not null then 'customers' else 'suppliers' end,
        coalesce(e.customer_id,e.supplier_id),'source_account','expense_documents','payment','پرداخت سند هزینه'
      from public.expense_documents e where e.org_id=(select public.current_org_id())
      union all
      select 'advance',a.id,a.created_at,a.payments,a.request_date,'مساعده',
        'employees',a.employee_id,'source_account','employee_advances','payment','پرداخت مساعده'
      from public.employee_advances a where a.org_id=(select public.current_org_id())
      union all
      select 'payroll',s.id,s.created_at,s.payments,s.period_end,'فیش حقوقی',
        'employees',s.employee_id,'source_account','payroll_slips','payment','پرداخت حقوق'
      from public.payroll_slips s where s.org_id=(select public.current_org_id())
    ), document_payments as materialized (
      select d.*,p.item,p.ordinality
      from documents d
      cross join lateral jsonb_array_elements(case when jsonb_typeof(d.payments)='array'
        then d.payments else '[]'::jsonb end) with ordinality p(item,ordinality)
      where jsonb_typeof(p.item)='object'
        and (d.module_id<>'payroll_slips' or nullif(p.item->>'employee_advance_id','') is null)
    ), source_rows as (
      select
        'op_' || op.id::text || part.suffix row_key, 'cash_bank_operation'::text kind,
        case when part.suffix<>'' then 'payment' when op.operation_type = 'transfer' and part.suffix='' then 'transfer' when op.operation_type = 'payment' then 'payment' else 'receipt' end row_type,
        case when part.suffix<>'' then 'کارمزد انتقال' when op.operation_type = 'transfer' and part.suffix='' then 'انتقال مستقیم نقد و بانک' else 'ثبت مستقیم نقد و بانک' end source_label,
        op.id::text source_record_id, coalesce(op.payment_type, '') payment_type, coalesce(op.status, '') status, op.operation_date row_date, part.amount amount,
        '-'::text invoice_label,
        case when op.operation_type = 'transfer' and part.suffix='' then '-' else coalesce(party.label, '-') end person_label,
        case when op.operation_type = 'transfer' and part.suffix='' then concat_ws(' ← ', nullif(pay_account.label, ''), nullif(receive_account.label, '')) else coalesce(account.label, '-') end bank_label,
        coalesce(nullif(concat_ws(' ', cheque.serial_no, case when cheque.sayad_id is not null then '(' || cheque.sayad_id || ')' end), ''), '-') cheque_label,
        coalesce(op.description, '') description, op.created_at,
        null::text invoice_module_id, null::text invoice_record_id,
        case when op.operation_type = 'transfer' and part.suffix='' then null else party.module_id end person_module_id,
        case when op.operation_type = 'transfer' and part.suffix='' then null else party.id end person_record_id,
        case when op.operation_type = 'transfer' and part.suffix='' then null else account.module_id end bank_module_id,
        case when op.operation_type = 'transfer' and part.suffix='' then null else account.id end bank_record_id,
        case when op.operation_type = 'transfer' and part.suffix='' then coalesce((select jsonb_agg(item) from (values
          (case when pay_account.id is not null then jsonb_build_object('moduleId', pay_account.module_id, 'recordId', pay_account.id, 'label', pay_account.label) end),
          (case when receive_account.id is not null then jsonb_build_object('moduleId', receive_account.module_id, 'recordId', receive_account.id, 'label', receive_account.label) end)
        ) relation_values(item) where item is not null), '[]'::jsonb) else '[]'::jsonb end bank_relations,
        case when cheque.id is not null then cheque.id::text end cheque_record_id
      from public.cash_bank_operations op
      cross join lateral (values ('',op.amount),('_fee',op.transfer_fee)) part(suffix,amount)
      left join party_directory party on party.id=coalesce(op.customer_id,op.supplier_id,op.employee_id)::text
        and party.module_id=case when op.customer_id is not null then 'customers'
          when op.supplier_id is not null then 'suppliers' else 'profiles' end
      left join account_directory account on account.id=coalesce(
        case when op.operation_type='receipt' then coalesce(op.receipt_bank_account_id,op.receipt_cash_box_id,op.receipt_petty_fund_id)
          else coalesce(op.payment_bank_account_id,op.payment_cash_box_id,op.payment_petty_fund_id) end,
        op.bank_account_id,op.cash_box_id,op.petty_fund_id)::text
      left join account_directory pay_account on pay_account.id = coalesce(op.payment_bank_account_id, op.payment_cash_box_id, op.payment_petty_fund_id)::text
      left join account_directory receive_account on receive_account.id = coalesce(op.receipt_bank_account_id, op.receipt_cash_box_id, op.receipt_petty_fund_id)::text
      left join public.cheques cheque on cheque.id = op.cheque_id and cheque.org_id = (select public.current_org_id())
      where op.org_id = (select public.current_org_id())
        and (part.suffix='' or (op.operation_type in ('payment','transfer') and part.amount>0))
        and coalesce(op.metadata->>'is_auto_generated','false') <> 'true'
        and op.id::text not in (select d.item->>'_cash_bank_operation_id' from document_payments d
          where d.item->>'_cash_bank_operation_id' is not null)

      union all
      select
        d.prefix || '_' || d.id::text || '_' || d.ordinality::text || part.suffix,
        d.prefix || '_payment',d.direction,case when part.suffix='' then d.label else 'کارمزد پرداخت' end,d.id::text,
        coalesce(d.item->>'payment_type',''),lower(btrim(coalesce(d.item->>'status',''))),
        public.cash_bank_date(d.item->>'date',d.document_date),part.amount,
        d.title,coalesce(person.label,'-'),coalesce(account.label,'-'),coalesce(c.label,'-'),
        coalesce(d.item->>'description',''),d.created_at,d.module_id,d.id::text,
        d.party_module,d.party_id::text,account.module_id,account.id,'[]'::jsonb,c.id
      from document_payments d
      cross join lateral (values
        ('',abs(public.cash_bank_number(d.item->>'amount'))),
        ('_fee',public.cash_bank_number(d.item->>'transfer_fee'))
      ) part(suffix,amount)
      left join party_directory person on person.id=d.party_id::text and person.module_id=d.party_module
      left join account_directory account on account.id=coalesce(nullif(d.item->>d.account_field,''),
        nullif(d.item->>'receipt_account_id',''),nullif(d.item->>'payment_account_id',''),
        nullif(d.item->>'bank_account_id',''),nullif(d.item->>'cash_box_id',''),nullif(d.item->>'petty_fund_id',''))
      left join cheque_directory c on c.id=d.item->>'cheque_id'
      where (part.suffix='' or (d.direction='payment' and part.amount>0))

      union all
      select
        'cheque_' || cheque.id::text, 'cheque', 'cheque', case when cheque.cheque_type = 'issued' then 'چک پرداختی' else 'چک دریافتی' end, cheque.id::text,
        'cheque', coalesce(cheque.status, ''), coalesce(cheque.due_date, cheque.issue_date), coalesce(cheque.amount, 0), '-', coalesce(party.label, '-'), coalesce(account.label, '-'),
        coalesce(nullif(concat_ws(' ', cheque.serial_no, case when cheque.sayad_id is not null then '(' || cheque.sayad_id || ')' end), ''), '-'), coalesce(cheque.notes, ''), cheque.created_at,
        null, null, party.module_id, party.id, account.module_id, account.id, '[]'::jsonb, cheque.id::text
      from public.cheques cheque
      left join party_directory party on party.id = cheque.party_id::text and party.module_id = case cheque.party_type
        when 'customer' then 'customers' when 'supplier' then 'suppliers'
        when 'customers' then 'customers' when 'suppliers' then 'suppliers'
        else coalesce((select p.module_id from party_directory p where p.id=cheque.party_id::text
          order by case p.module_id when 'employees' then 0 when 'profiles' then 1 else 2 end limit 1),'employees') end
      left join account_directory account on account.id = cheque.bank_account_id::text
      where cheque.org_id = (select public.current_org_id())

      union all
      select
        'barter_' || barter.id::text, 'barter', 'barter', case when barter.barter_type = 'outgoing' then 'تهاتر پرداختی' else 'تهاتر دریافتی' end, barter.id::text,
        'barter', coalesce(barter.status, ''), barter.barter_date, coalesce(barter.initial_amount, 0),
        coalesce(nullif(btrim(sales.name), ''), nullif(btrim(sales.system_code), ''), nullif(btrim(purchase.name), ''), nullif(btrim(purchase.system_code), ''), '-'),
        coalesce(customer.label, supplier.label, employee.label, '-'), '-', '-', coalesce(barter.notes, ''), barter.created_at,
        case when barter.source_invoice_id is not null then 'invoices' when barter.source_purchase_invoice_id is not null then 'purchase_invoices' end,
        coalesce(barter.source_invoice_id, barter.source_purchase_invoice_id)::text,
        coalesce(customer.module_id, supplier.module_id, employee.module_id), coalesce(customer.id, supplier.id, employee.id), null, null, '[]'::jsonb, null
      from public.barters barter
      left join public.invoices sales on sales.id = barter.source_invoice_id and sales.org_id = (select public.current_org_id())
      left join public.purchase_invoices purchase on purchase.id = barter.source_purchase_invoice_id and purchase.org_id = (select public.current_org_id())
      left join party_directory customer on customer.id = barter.customer_id::text and customer.module_id = 'customers'
      left join party_directory supplier on supplier.id = barter.supplier_id::text and supplier.module_id = 'suppliers'
      left join party_directory employee on employee.id = barter.employee_id::text and employee.module_id = 'profiles'
      where barter.org_id = (select public.current_org_id())

      union all
      select
        'opening_bank_' || account.id::text, 'bank_account_opening', 'opening', 'مانده اول دوره حساب بانکی', account.id::text,
        ''::text, 'opening'::text, account.created_at::date, abs(coalesce(account.opening_balance, 0)),
        '-'::text, '-'::text, coalesce(directory.label, '-'), '-'::text, 'مانده اول دوره حساب بانکی'::text, account.created_at,
        null, null, null, null, 'bank_accounts', account.id::text, '[]'::jsonb, null
      from public.bank_accounts account
      left join account_directory directory on directory.id = account.id::text and directory.module_id = 'bank_accounts'
      where account.org_id = (select public.current_org_id()) and coalesce(account.opening_balance, 0) <> 0

      union all
      select
        'opening_cash_' || account.id::text, 'cash_box_opening', 'opening', 'مانده اول دوره صندوق', account.id::text,
        ''::text, 'opening'::text, account.created_at::date, abs(coalesce(account.opening_balance, 0)),
        '-'::text, '-'::text, coalesce(directory.label, '-'), '-'::text, 'مانده اول دوره صندوق'::text, account.created_at,
        null, null, null, null, 'cash_boxes', account.id::text, '[]'::jsonb, null
      from public.cash_boxes account
      left join account_directory directory on directory.id = account.id::text and directory.module_id = 'cash_boxes'
      where account.org_id = (select public.current_org_id()) and coalesce(account.opening_balance, 0) <> 0

      union all
      select
        'opening_petty_' || account.id::text, 'petty_fund_opening', 'opening', 'مانده اول دوره تنخواه', account.id::text,
        ''::text, 'opening'::text, account.created_at::date, abs(coalesce(account.opening_balance, 0)),
        '-'::text, '-'::text, coalesce(directory.label, '-'), '-'::text, 'مانده اول دوره تنخواه'::text, account.created_at,
        null, null, null, null, 'petty_funds', account.id::text, '[]'::jsonb, null
      from public.petty_funds account
      left join account_directory directory on directory.id = account.id::text and directory.module_id = 'petty_funds'
      where account.org_id = (select public.current_org_id()) and coalesce(account.opening_balance, 0) <> 0

      union all
      select
        'opening_customer_' || party.id::text, 'customer_opening', 'opening', 'مانده اول دوره مشتری', party.id::text,
        ''::text, 'opening'::text, party.created_at::date, abs(coalesce(party.previous_system_balance_total, 0)),
        '-'::text, coalesce(directory.label, '-'), '-'::text, '-'::text, case when party.previous_system_balance_total >= 0 then 'مانده اول دوره مشتری: طلب از مشتری' else 'مانده اول دوره مشتری: بدهی به مشتری' end, party.created_at,
        null, null, 'customers', party.id::text, null, null, '[]'::jsonb, null
      from public.customers party
      left join party_directory directory on directory.id = party.id::text and directory.module_id = 'customers'
      where party.org_id = (select public.current_org_id()) and coalesce(party.previous_system_balance_total, 0) <> 0

      union all
      select
        'opening_supplier_' || party.id::text, 'supplier_opening', 'opening', 'مانده اول دوره تأمین‌کننده', party.id::text,
        ''::text, 'opening'::text, party.created_at::date, abs(coalesce(party.previous_system_balance_total, 0)),
        '-'::text, coalesce(directory.label, '-'), '-'::text, '-'::text, case when party.previous_system_balance_total >= 0 then 'مانده اول دوره تأمین‌کننده: بدهی به تأمین‌کننده' else 'مانده اول دوره تأمین‌کننده: طلب از تأمین‌کننده' end, party.created_at,
        null, null, 'suppliers', party.id::text, null, null, '[]'::jsonb, null
      from public.suppliers party
      left join party_directory directory on directory.id = party.id::text and directory.module_id = 'suppliers'
      where party.org_id = (select public.current_org_id()) and coalesce(party.previous_system_balance_total, 0) <> 0

      union all
      select
        'opening_employee_' || party.id::text, 'employee_opening', 'opening', 'مانده اول دوره کارمند', party.id::text,
        ''::text, 'opening'::text, party.created_at::date, abs(coalesce(party.previous_system_balance_total, 0)),
        '-'::text, coalesce(directory.label, '-'), '-'::text, '-'::text, case when party.previous_system_balance_total >= 0 then 'مانده اول دوره کارمند: بدهی به کارمند' else 'مانده اول دوره کارمند: طلب از کارمند' end, party.created_at,
        null, null, 'employees', party.id::text, null, null, '[]'::jsonb, null
      from public.employees party
      left join party_directory directory on directory.id = party.id::text and directory.module_id = 'employees'
      where party.org_id = (select public.current_org_id()) and coalesce(party.previous_system_balance_total, 0) <> 0
    )
select * from source_rows where (select public.can_read_cash_bank())
  and case
    when kind='cash_bank_operation' then true
    when kind like '%_payment' then invoice_module_id in (
      select m from unnest(array['invoices','purchase_invoices','sales_return_invoices','purchase_return_invoices',
        'expense_documents','employee_advances','payroll_slips']) m
      where public.current_user_can_module_field(m,'view','payments'))
    when kind='cheque' then (select public.current_user_can_module_field('cheques','view','amount'))
    when kind='barter' then (select public.current_user_can_module_field('barters','view','initial_amount'))
    when bank_module_id is not null then public.current_user_can_module_field(bank_module_id,'view','opening_balance')
    else public.current_user_can_module_field(person_module_id,'view','previous_system_balance_total')
  end;

create or replace function public.get_cash_bank_dashboard_stats() RETURNS jsonb
    LANGUAGE sql
    SET search_path TO 'public'
    AS $$
  select jsonb_build_object(
    'createModules', (select coalesce(jsonb_agg(m),'[]'::jsonb)
      from unnest(array['cash_bank_operations','cheques','barters']) m
      where public.current_org_has_plan_module(m,false) and public.current_user_can_module_field(m,'create')),
    'bankAccounts', (select count(*) from public.bank_accounts where (select public.current_user_can_module_field('bank_accounts','view')) and org_id = public.current_org_id() and is_active = true),
    'cashBoxes', (select count(*) from public.cash_boxes where (select public.current_user_can_module_field('cash_boxes','view')) and org_id = public.current_org_id() and is_active = true),
    'pettyFunds', (select count(*) from public.petty_funds where (select public.current_user_can_module_field('petty_funds','view')) and org_id = public.current_org_id() and is_active = true),
    'openCheques', (select count(*) from public.cheques where (select public.current_user_can_module_field('cheques','view')) and org_id = public.current_org_id() and status in ('new', 'in_bank')),
    'chequesAmount', (select coalesce(sum(amount), 0) from public.cheques where (select public.current_user_can_module_field('cheques','view','amount')) and org_id = public.current_org_id() and status in ('new', 'in_bank')),
    'openBarters', (select count(*) from public.barters where (select public.current_user_can_module_field('barters','view')) and org_id = public.current_org_id() and status in ('open', 'partial')),
    'bartersAmount', (select coalesce(sum(remaining_amount), 0) from public.barters where (select public.current_user_can_module_field('barters','view','remaining_amount')) and org_id = public.current_org_id() and status in ('open', 'partial'))
  )
  where public.can_read_cash_bank();
$$;

create or replace function public.get_cash_bank_unified_ledger_totals(p_filters jsonb default '{}'::jsonb)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'receiptTotal', coalesce(sum(amount) filter (where row_type = 'receipt'), 0)::text,
    'paymentTotal', coalesce(sum(amount) filter (where row_type = 'payment'), 0)::text,
    'rowCount', count(*)
  ) from public.cash_bank_unified_ledger_filtered(p_filters)
  where status in ('received','approved','paid','settled','completed','cleared','done');
$$;

-- Keep draft, lines and source link atomic under the caller's RLS policies.
create or replace function public.issue_treasury_draft(
  p_module text,p_record uuid,p_title text,p_date date,p_year uuid,p_number text,
  p_lines jsonb,p_warnings jsonb,p_updated_at timestamptz
) returns jsonb language plpgsql security invoker set search_path=public as $$
declare
  tenant uuid := public.current_org_id();
  entry uuid;
  source jsonb;
  event text := p_module || '_manual_posted';
begin
  if tenant is null or p_module is null or p_module not in
    ('cash_bank_operations','cheques','barters','bank_accounts','cash_boxes','petty_funds','customers','suppliers','employees')
    or not public.current_user_can_module_field(p_module,'view')
    or not public.current_user_can_module_field('journal_entries','create')
    then raise insufficient_privilege; end if;
  execute format('select to_jsonb(s) from public.%I s where s.id=$1 and s.org_id=$2 for share',p_module)
    into source using p_record,tenant;
  if source is null then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(tenant::text || event || p_record::text,0));
  select journal_entry_id into entry from public.journal_entry_links where org_id=tenant
    and source_table=p_module and source_record_id=p_record and event_key=event;
  if entry is not null then return jsonb_build_object('id',entry,'created',false); end if;
  if (source->>'updated_at')::timestamptz is distinct from p_updated_at then
    raise exception 'اطلاعات رکورد تغییر کرده است. صفحه را تازه کنید.';
  end if;
  if p_module='cash_bank_operations' and (source->>'status' not in ('received','approved')
    or source->'metadata'->>'is_auto_generated'='true' or not public.can_read_cash_bank()) then
    raise insufficient_privilege;
  end if;
  if p_year is not null and not exists(select 1 from public.fiscal_years where id=p_year and org_id=tenant and not is_closed
      and p_date between start_date and end_date) then raise exception 'سال مالی سند معتبر نیست.'; end if;
  if coalesce(jsonb_array_length(p_lines),0)=0 or exists(
    select 1 from jsonb_array_elements(p_lines) l where not exists(
      select 1 from public.chart_of_accounts a where a.org_id=tenant and a.id=(l->>'account_id')::uuid)
  ) then raise exception 'حساب‌های سند معتبر نیستند.'; end if;
  if p_module='cash_bank_operations' and
    (select sum((l->>'debit')::numeric - (l->>'credit')::numeric) from jsonb_array_elements(p_lines) l)<>0
    then raise exception 'جمع بدهکار و بستانکار سند برابر نیست.'; end if;
  insert into public.journal_entries(org_id,entry_no,entry_date,fiscal_year_id,description,status,
    source_module,source_table,source_record_id,source_record_title,metadata)
  values(tenant,p_number,p_date,p_year,'پیش‌نویس سند دستی - ' || p_title,'draft',
    p_module,p_module,p_record,p_title,jsonb_build_object('posting_mode','manual','posting_warnings',p_warnings,
      'incomplete',jsonb_array_length(p_warnings)>0,'source_event_key',event)) returning id into entry;
  insert into public.journal_lines(entry_id,line_no,account_id,debit,credit,description)
    select entry,n,(l->>'account_id')::uuid,(l->>'debit')::numeric,(l->>'credit')::numeric,l->>'description'
    from jsonb_array_elements(p_lines) with ordinality t(l,n);
  insert into public.journal_entry_links(org_id,event_key,source_table,source_record_id,journal_entry_id)
    values(tenant,event,p_module,p_record,entry);
  return jsonb_build_object('id',entry,'created',true);
end $$;
revoke all on function public.issue_treasury_draft(text,uuid,text,date,uuid,text,jsonb,jsonb,timestamptz) from public,anon;
grant execute on function public.issue_treasury_draft(text,uuid,text,date,uuid,text,jsonb,jsonb,timestamptz) to authenticated;

commit;
