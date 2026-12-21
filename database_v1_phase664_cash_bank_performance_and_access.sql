begin;
set local lock_timeout = '5s';

create or replace function public.can_read_cash_bank() returns boolean
language sql stable set search_path = public as $$
  select public.current_org_id() is not null
    and public.current_org_has_plan_module('cash_bank_operations',false)
    and public.current_user_can_module_field('__accounting','view','cash_bank_page')
    and public.current_user_can_module_field('cash_bank_operations','view','amount');
$$;

create or replace view public.cash_bank_unified_ledger with (security_invoker = true) as
with access_flags as materialized (
  select
    public.current_org_id() as tenant_id,
    public.can_read_cash_bank() as can_read,
    (select coalesce(array_agg(m), array[]::text[])
     from unnest(array['invoices','purchase_invoices','sales_return_invoices','purchase_return_invoices',
       'expense_documents','employee_advances','payroll_slips']) m
     where public.current_user_can_module_field(m,'view','payments')) as payment_modules,
    public.current_user_can_module_field('cheques','view','amount') as can_cheque,
    public.current_user_can_module_field('barters','view','initial_amount') as can_barter,
    public.current_user_can_module_field('bank_accounts','view','opening_balance') as can_bank,
    public.current_user_can_module_field('cash_boxes','view','opening_balance') as can_cash_box,
    public.current_user_can_module_field('petty_funds','view','opening_balance') as can_petty_fund,
    public.current_user_can_module_field('customers','view','previous_system_balance_total') as can_customer,
    public.current_user_can_module_field('suppliers','view','previous_system_balance_total') as can_supplier,
    public.current_user_can_module_field('employees','view','previous_system_balance_total') as can_employee,
    public.current_user_can_module_field('cash_bank_operations','view','description') as can_op_description,
    public.current_user_can_module_field('cash_bank_operations','view','cheque_id') as can_op_cheque,
    public.current_user_can_module_field('cash_bank_operations','view','customer_id') as can_op_customer,
    public.current_user_can_module_field('cash_bank_operations','view','supplier_id') as can_op_supplier,
    public.current_user_can_module_field('cash_bank_operations','view','employee_id') as can_op_employee
), account_directory as (
  select id::text, 'bank_accounts'::text module_id, concat_ws(' ', nullif(btrim(bank_name), ''), case when nullif(btrim(account_number), '') is not null then '(' || account_number || ')' end) label
  from public.bank_accounts where org_id = (select tenant_id from access_flags)
  union all
  select id::text, 'cash_boxes'::text, concat_ws(' ', nullif(btrim(name), ''), case when nullif(btrim(code), '') is not null then '(' || code || ')' end)
  from public.cash_boxes where org_id = (select tenant_id from access_flags)
  union all
  select id::text, 'petty_funds'::text, concat_ws(' ', nullif(btrim(name), ''), case when nullif(btrim(code), '') is not null then '(' || code || ')' end)
  from public.petty_funds where org_id = (select tenant_id from access_flags)
), party_directory as (
  select id::text, 'customers'::text module_id, coalesce(nullif(btrim(concat_ws(' ', first_name, last_name)), ''), nullif(btrim(business_name), ''), nullif(btrim(system_code), ''), 'بدون عنوان') label from public.customers where org_id = (select tenant_id from access_flags)
  union all select id::text, 'suppliers'::text, coalesce(nullif(btrim(business_name), ''), nullif(btrim(full_name), ''), nullif(btrim(system_code), ''), 'بدون عنوان') from public.suppliers where org_id = (select tenant_id from access_flags)
  union all select id::text, 'profiles'::text, coalesce(nullif(btrim(full_name), ''), nullif(btrim(concat_ws(' ', first_name, last_name)), ''), 'بدون عنوان') from public.profiles where org_id = (select tenant_id from access_flags)
  union all select id::text, 'employees'::text, coalesce(nullif(btrim(concat_ws(' ', first_name, last_name)), ''), nullif(btrim(system_code), ''), 'بدون عنوان') from public.employees where org_id = (select tenant_id from access_flags)
), cheque_directory as materialized (
  select id::text, coalesce(nullif(concat_ws(' ', serial_no,
    case when sayad_id is not null then '(' || sayad_id || ')' end), ''), '-') label
  from public.cheques
  where org_id = (select tenant_id from access_flags)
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
  where i.org_id = (select tenant_id from access_flags)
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
  where i.org_id = (select tenant_id from access_flags)
  union all
  select 'expense',e.id,e.created_at,e.payments,e.expense_date,
    coalesce(nullif(e.name,''),nullif(e.system_code,''),'-'),
    case when e.customer_id is not null then 'customers' else 'suppliers' end,
    coalesce(e.customer_id,e.supplier_id),'source_account','expense_documents','payment','پرداخت سند هزینه'
  from public.expense_documents e where e.org_id = (select tenant_id from access_flags)
  union all
  select 'advance',a.id,a.created_at,a.payments,a.request_date,'مساعده',
    'employees',a.employee_id,'source_account','employee_advances','payment','پرداخت مساعده'
  from public.employee_advances a where a.org_id = (select tenant_id from access_flags)
  union all
  select 'payroll',s.id,s.created_at,s.payments,s.period_end,'فیش حقوقی',
    'employees',s.employee_id,'source_account','payroll_slips','payment','پرداخت حقوق'
  from public.payroll_slips s where s.org_id = (select tenant_id from access_flags)
), document_payments as materialized (
  select d.*,p.item,p.ordinality
  from documents d
  cross join access_flags af
  cross join lateral jsonb_array_elements(case when jsonb_typeof(d.payments)='array'
    then d.payments else '[]'::jsonb end) with ordinality p(item,ordinality)
  where af.can_read
    and d.module_id = any(af.payment_modules)
    and jsonb_typeof(p.item)='object'
    and (d.module_id<>'payroll_slips' or nullif(p.item->>'employee_advance_id','') is null)
), linked_auto_ops as materialized (
  select distinct d.item->>'_cash_bank_operation_id' as op_id
  from document_payments d
  where d.item->>'_cash_bank_operation_id' is not null
), source_rows as (
  select
    'op_' || op.id::text || part.suffix row_key, 'cash_bank_operation'::text kind,
    case when part.suffix<>'' then 'payment' when op.operation_type = 'transfer' and part.suffix='' then 'transfer' when op.operation_type = 'payment' then 'payment' else 'receipt' end row_type,
    case when part.suffix<>'' then 'کارمزد انتقال' when op.operation_type = 'transfer' and part.suffix='' then 'انتقال مستقیم نقد و بانک' else 'ثبت مستقیم نقد و بانک' end source_label,
    op.id::text source_record_id, coalesce(op.payment_type, '') payment_type, coalesce(op.status, '') status, op.operation_date row_date, part.amount amount,
    '-'::text invoice_label,
    case
      when op.operation_type = 'transfer' and part.suffix='' then '-'
      when (op.customer_id is not null and not af.can_op_customer)
        or (op.supplier_id is not null and not af.can_op_supplier)
        or (op.customer_id is null and op.supplier_id is null and op.employee_id is not null and not af.can_op_employee) then '-'
      else coalesce(party.label, '-')
    end person_label,
    case when op.operation_type = 'transfer' and part.suffix='' then concat_ws(' ← ', nullif(pay_account.label, ''), nullif(receive_account.label, '')) else coalesce(account.label, '-') end bank_label,
    case when af.can_op_cheque then coalesce(nullif(concat_ws(' ', cheque.serial_no, case when cheque.sayad_id is not null then '(' || cheque.sayad_id || ')' end), ''), '-') else '-' end cheque_label,
    case when af.can_op_description then coalesce(op.description, '') else '' end description, op.created_at,
    null::text invoice_module_id, null::text invoice_record_id,
    case
      when op.operation_type = 'transfer' and part.suffix='' then null
      when (op.customer_id is not null and not af.can_op_customer)
        or (op.supplier_id is not null and not af.can_op_supplier)
        or (op.customer_id is null and op.supplier_id is null and op.employee_id is not null and not af.can_op_employee) then null
      else party.module_id
    end person_module_id,
    case
      when op.operation_type = 'transfer' and part.suffix='' then null
      when (op.customer_id is not null and not af.can_op_customer)
        or (op.supplier_id is not null and not af.can_op_supplier)
        or (op.customer_id is null and op.supplier_id is null and op.employee_id is not null and not af.can_op_employee) then null
      else party.id
    end person_record_id,
    case when op.operation_type = 'transfer' and part.suffix='' then null else account.module_id end bank_module_id,
    case when op.operation_type = 'transfer' and part.suffix='' then null else account.id end bank_record_id,
    case when op.operation_type = 'transfer' and part.suffix='' then coalesce((select jsonb_agg(item) from (values
      (case when pay_account.id is not null then jsonb_build_object('moduleId', pay_account.module_id, 'recordId', pay_account.id, 'label', pay_account.label) end),
      (case when receive_account.id is not null then jsonb_build_object('moduleId', receive_account.module_id, 'recordId', receive_account.id, 'label', receive_account.label) end)
    ) relation_values(item) where item is not null), '[]'::jsonb) else '[]'::jsonb end bank_relations,
    case when af.can_op_cheque and cheque.id is not null then cheque.id::text end cheque_record_id
  from public.cash_bank_operations op
  cross join access_flags af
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
  left join public.cheques cheque on cheque.id = op.cheque_id and cheque.org_id = af.tenant_id
  where af.can_read
    and op.org_id = af.tenant_id
    and (part.suffix='' or (op.operation_type in ('payment','transfer') and part.amount>0))
    and coalesce(op.metadata->>'is_auto_generated','false') <> 'true'
    and not exists (select 1 from linked_auto_ops lao where lao.op_id = op.id::text)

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
  cross join access_flags af
  left join party_directory party on party.id = cheque.party_id::text and party.module_id = case cheque.party_type
    when 'customer' then 'customers' when 'supplier' then 'suppliers'
    when 'customers' then 'customers' when 'suppliers' then 'suppliers'
    else coalesce((select p.module_id from party_directory p where p.id=cheque.party_id::text
      order by case p.module_id when 'employees' then 0 when 'profiles' then 1 else 2 end limit 1),'employees') end
  left join account_directory account on account.id = cheque.bank_account_id::text
  where af.can_read and af.can_cheque and cheque.org_id = af.tenant_id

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
  cross join access_flags af
  left join public.invoices sales on sales.id = barter.source_invoice_id and sales.org_id = af.tenant_id
  left join public.purchase_invoices purchase on purchase.id = barter.source_purchase_invoice_id and purchase.org_id = af.tenant_id
  left join party_directory customer on customer.id = barter.customer_id::text and customer.module_id = 'customers'
  left join party_directory supplier on supplier.id = barter.supplier_id::text and supplier.module_id = 'suppliers'
  left join party_directory employee on employee.id = barter.employee_id::text and employee.module_id = 'profiles'
  where af.can_read and af.can_barter and barter.org_id = af.tenant_id

  union all
  select
    'opening_bank_' || account.id::text, 'bank_account_opening', 'opening', 'مانده اول دوره حساب بانکی', account.id::text,
    ''::text, 'opening'::text, account.created_at::date, abs(coalesce(account.opening_balance, 0)),
    '-'::text, '-'::text, coalesce(directory.label, '-'), '-'::text, 'مانده اول دوره حساب بانکی'::text, account.created_at,
    null, null, null, null, 'bank_accounts', account.id::text, '[]'::jsonb, null
  from public.bank_accounts account
  cross join access_flags af
  left join account_directory directory on directory.id = account.id::text and directory.module_id = 'bank_accounts'
  where af.can_read and af.can_bank and account.org_id = af.tenant_id and coalesce(account.opening_balance, 0) <> 0

  union all
  select
    'opening_cash_' || account.id::text, 'cash_box_opening', 'opening', 'مانده اول دوره صندوق', account.id::text,
    ''::text, 'opening'::text, account.created_at::date, abs(coalesce(account.opening_balance, 0)),
    '-'::text, '-'::text, coalesce(directory.label, '-'), '-'::text, 'مانده اول دوره صندوق'::text, account.created_at,
    null, null, null, null, 'cash_boxes', account.id::text, '[]'::jsonb, null
  from public.cash_boxes account
  cross join access_flags af
  left join account_directory directory on directory.id = account.id::text and directory.module_id = 'cash_boxes'
  where af.can_read and af.can_cash_box and account.org_id = af.tenant_id and coalesce(account.opening_balance, 0) <> 0

  union all
  select
    'opening_petty_' || account.id::text, 'petty_fund_opening', 'opening', 'مانده اول دوره تنخواه', account.id::text,
    ''::text, 'opening'::text, account.created_at::date, abs(coalesce(account.opening_balance, 0)),
    '-'::text, '-'::text, coalesce(directory.label, '-'), '-'::text, 'مانده اول دوره تنخواه'::text, account.created_at,
    null, null, null, null, 'petty_funds', account.id::text, '[]'::jsonb, null
  from public.petty_funds account
  cross join access_flags af
  left join account_directory directory on directory.id = account.id::text and directory.module_id = 'petty_funds'
  where af.can_read and af.can_petty_fund and account.org_id = af.tenant_id and coalesce(account.opening_balance, 0) <> 0

  union all
  select
    'opening_customer_' || party.id::text, 'customer_opening', 'opening', 'مانده اول دوره مشتری', party.id::text,
    ''::text, 'opening'::text, party.created_at::date, abs(coalesce(party.previous_system_balance_total, 0)),
    '-'::text, coalesce(directory.label, '-'), '-'::text, '-'::text, case when party.previous_system_balance_total >= 0 then 'مانده اول دوره مشتری: طلب از مشتری' else 'مانده اول دوره مشتری: بدهی به مشتری' end, party.created_at,
    null, null, 'customers', party.id::text, null, null, '[]'::jsonb, null
  from public.customers party
  cross join access_flags af
  left join party_directory directory on directory.id = party.id::text and directory.module_id = 'customers'
  where af.can_read and af.can_customer and party.org_id = af.tenant_id and coalesce(party.previous_system_balance_total, 0) <> 0

  union all
  select
    'opening_supplier_' || party.id::text, 'supplier_opening', 'opening', 'مانده اول دوره تأمین‌کننده', party.id::text,
    ''::text, 'opening'::text, party.created_at::date, abs(coalesce(party.previous_system_balance_total, 0)),
    '-'::text, coalesce(directory.label, '-'), '-'::text, '-'::text, case when party.previous_system_balance_total >= 0 then 'مانده اول دوره تأمین‌کننده: بدهی به تأمین‌کننده' else 'مانده اول دوره تأمین‌کننده: طلب از تأمین‌کننده' end, party.created_at,
    null, null, 'suppliers', party.id::text, null, null, '[]'::jsonb, null
  from public.suppliers party
  cross join access_flags af
  left join party_directory directory on directory.id = party.id::text and directory.module_id = 'suppliers'
  where af.can_read and af.can_supplier and party.org_id = af.tenant_id and coalesce(party.previous_system_balance_total, 0) <> 0

  union all
  select
    'opening_employee_' || party.id::text, 'employee_opening', 'opening', 'مانده اول دوره کارمند', party.id::text,
    ''::text, 'opening'::text, party.created_at::date, abs(coalesce(party.previous_system_balance_total, 0)),
    '-'::text, coalesce(directory.label, '-'), '-'::text, '-'::text, case when party.previous_system_balance_total >= 0 then 'مانده اول دوره کارمند: بدهی به کارمند' else 'مانده اول دوره کارمند: طلب از کارمند' end, party.created_at,
    null, null, 'employees', party.id::text, null, null, '[]'::jsonb, null
  from public.employees party
  cross join access_flags af
  left join party_directory directory on directory.id = party.id::text and directory.module_id = 'employees'
  where af.can_read and af.can_employee and party.org_id = af.tenant_id and coalesce(party.previous_system_balance_total, 0) <> 0
)
select * from source_rows;

-- Parse filters once in PL/pgSQL so PostgreSQL uses the optimized view plan instead of
-- failing to inline a SQL function with SET search_path.
create or replace function public.cash_bank_unified_ledger_filtered(p_filters jsonb default '{}'::jsonb)
returns setof public.cash_bank_unified_ledger
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_filters jsonb := coalesce(p_filters, '{}'::jsonb);
  v_row_types text[];
  v_payment_types text[];
  v_statuses text[];
  v_source_query text := nullif(btrim(coalesce(v_filters->>'source_query', '')), '');
  v_invoice_query text := nullif(btrim(coalesce(v_filters->>'invoice_query', '')), '');
  v_person_query text := nullif(btrim(coalesce(v_filters->>'person_query', '')), '');
  v_bank_query text := nullif(btrim(coalesce(v_filters->>'bank_query', '')), '');
  v_cheque_query text := nullif(btrim(coalesce(v_filters->>'cheque_query', '')), '');
  v_description_query text := nullif(btrim(coalesce(v_filters->>'description_query', '')), '');
  v_date_from_text text := nullif(btrim(coalesce(v_filters->>'date_from', '')), '');
  v_date_to_text text := nullif(btrim(coalesce(v_filters->>'date_to', '')), '');
  v_amount_from_text text := nullif(btrim(coalesce(v_filters->>'amount_from', '')), '');
  v_amount_to_text text := nullif(btrim(coalesce(v_filters->>'amount_to', '')), '');
  v_date_from date;
  v_date_to date;
  v_amount_from numeric;
  v_amount_to numeric;
begin
  if v_org_id is null then
    return;
  end if;

  if jsonb_typeof(v_filters->'row_types') = 'array' and jsonb_array_length(v_filters->'row_types') > 0 then
    select array_agg(value) into v_row_types from jsonb_array_elements_text(v_filters->'row_types') as value;
  end if;
  if jsonb_typeof(v_filters->'payment_types') = 'array' and jsonb_array_length(v_filters->'payment_types') > 0 then
    select array_agg(value) into v_payment_types from jsonb_array_elements_text(v_filters->'payment_types') as value;
  end if;
  if jsonb_typeof(v_filters->'statuses') = 'array' and jsonb_array_length(v_filters->'statuses') > 0 then
    select array_agg(value) into v_statuses from jsonb_array_elements_text(v_filters->'statuses') as value;
  end if;

  if v_date_from_text is not null then
    v_date_from := v_date_from_text::date;
  end if;
  if v_date_to_text is not null then
    v_date_to := v_date_to_text::date;
  end if;
  if v_amount_from_text is not null then
    v_amount_from := v_amount_from_text::numeric;
  end if;
  if v_amount_to_text is not null then
    v_amount_to := v_amount_to_text::numeric;
  end if;

  return query
  select row_item.*
  from public.cash_bank_unified_ledger row_item
  where (v_row_types is null or row_item.row_type = any(v_row_types))
    and (v_payment_types is null or row_item.payment_type = any(v_payment_types))
    and (v_statuses is null or row_item.status = any(v_statuses))
    and (v_source_query is null or lower(row_item.source_label) like '%' || lower(v_source_query) || '%')
    and (v_invoice_query is null or lower(row_item.invoice_label) like '%' || lower(v_invoice_query) || '%')
    and (v_person_query is null or lower(row_item.person_label) like '%' || lower(v_person_query) || '%')
    and (v_bank_query is null or lower(row_item.bank_label) like '%' || lower(v_bank_query) || '%')
    and (v_cheque_query is null or lower(row_item.cheque_label) like '%' || lower(v_cheque_query) || '%')
    and (v_description_query is null or lower(row_item.description) like '%' || lower(v_description_query) || '%')
    and (v_date_from is null or row_item.row_date >= v_date_from)
    and (v_date_to is null or row_item.row_date <= v_date_to)
    and (v_amount_from is null or row_item.amount >= v_amount_from)
    and (v_amount_to is null or row_item.amount <= v_amount_to);
end;
$$;

create or replace function public.get_cash_bank_unified_ledger_page(
  p_page integer default 1,
  p_page_size integer default 20,
  p_sort_field text default 'date',
  p_sort_order text default 'desc',
  p_filters jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_page_size integer := least(greatest(coalesce(p_page_size, 20), 10), 200);
  v_sort_field text := case lower(coalesce(p_sort_field, ''))
    when 'row_type' then 'row_type' when 'source_label' then 'source_label'
    when 'payment_type' then 'payment_type' when 'status' then 'status'
    when 'date' then 'date' when 'amount' then 'amount'
    when 'invoice_label' then 'invoice_label' when 'person_label' then 'person_label'
    when 'bank_label' then 'bank_label' when 'cheque_label' then 'cheque_label'
    when 'description' then 'description' else 'date' end;
  v_sort_order text := case when lower(coalesce(p_sort_order, '')) = 'asc' then 'asc' else 'desc' end;
begin
  if v_org_id is null then
    return jsonb_build_object('rows', '[]'::jsonb, 'total', 0);
  end if;

  return (
    with filtered as materialized (
      select * from public.cash_bank_unified_ledger_filtered(p_filters)
    ), ordered as (
      select * from filtered
      order by
        case when row_type = 'opening' then 0 else 1 end asc,
        case when v_sort_field = 'row_type' and v_sort_order = 'asc' then row_type end asc, case when v_sort_field = 'row_type' and v_sort_order = 'desc' then row_type end desc,
        case when v_sort_field = 'source_label' and v_sort_order = 'asc' then source_label end asc, case when v_sort_field = 'source_label' and v_sort_order = 'desc' then source_label end desc,
        case when v_sort_field = 'payment_type' and v_sort_order = 'asc' then payment_type end asc, case when v_sort_field = 'payment_type' and v_sort_order = 'desc' then payment_type end desc,
        case when v_sort_field = 'status' and v_sort_order = 'asc' then status end asc, case when v_sort_field = 'status' and v_sort_order = 'desc' then status end desc,
        case when v_sort_field = 'date' and v_sort_order = 'asc' then row_date end asc nulls last, case when v_sort_field = 'date' and v_sort_order = 'desc' then row_date end desc nulls last,
        case when v_sort_field = 'amount' and v_sort_order = 'asc' then amount end asc, case when v_sort_field = 'amount' and v_sort_order = 'desc' then amount end desc,
        case when v_sort_field = 'invoice_label' and v_sort_order = 'asc' then invoice_label end asc, case when v_sort_field = 'invoice_label' and v_sort_order = 'desc' then invoice_label end desc,
        case when v_sort_field = 'person_label' and v_sort_order = 'asc' then person_label end asc, case when v_sort_field = 'person_label' and v_sort_order = 'desc' then person_label end desc,
        case when v_sort_field = 'bank_label' and v_sort_order = 'asc' then bank_label end asc, case when v_sort_field = 'bank_label' and v_sort_order = 'desc' then bank_label end desc,
        case when v_sort_field = 'cheque_label' and v_sort_order = 'asc' then cheque_label end asc, case when v_sort_field = 'cheque_label' and v_sort_order = 'desc' then cheque_label end desc,
        case when v_sort_field = 'description' and v_sort_order = 'asc' then description end asc, case when v_sort_field = 'description' and v_sort_order = 'desc' then description end desc,
        row_key asc
    ), paged as (
      select * from ordered limit v_page_size offset (v_page - 1) * v_page_size
    )
    select jsonb_build_object('rows', coalesce(jsonb_agg(to_jsonb(paged)), '[]'::jsonb), 'total', (select count(*) from filtered)) from paged
  );
end;
$$;

-- Fix ambiguous column reference "id" inside role_tree query when RETURNS TABLE defines id.
create or replace function public.get_accessible_sms_delivery_reports_page(
  p_limit integer default 80,
  p_before_at timestamptz default null,
  p_before_id uuid default null
)
returns table (
  id uuid, title text, module_id text, record_id text, related_module_id text, related_record_id uuid, customer_id uuid,
  assignee_id uuid, assignee_type text, assignee_role_id uuid, direction text, provider text, provider_message_id text,
  sender text, recipient text, phone_number text, phone_number_id uuid, phone_match_status text, message_text text,
  status text, error_message text, metadata jsonb, sent_at timestamptz, received_at timestamptz, message_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_org_id uuid := public.current_org_id();
  v_role_id uuid;
  v_permissions jsonb := '{}'::jsonb;
  v_profile_mobile_1 text;
  v_profile_mobile text;
  v_profile_phone text := '';
  v_profile_phone_tail text := '';
  v_allowed_role_ids uuid[] := array[]::uuid[];
  v_allowed_user_ids uuid[] := array[]::uuid[];
begin
  if v_user_id is null or v_org_id is null then
    return;
  end if;

  select
    profile.role_id,
    profile.mobile_1,
    profile.mobile,
    coalesce(role.permissions, '{}'::jsonb)
  into v_role_id, v_profile_mobile_1, v_profile_mobile, v_permissions
  from public.profiles profile
  left join public.org_roles role
    on role.id = profile.role_id
   and role.org_id = profile.org_id
  where profile.id = v_user_id
    and profile.org_id = v_org_id
  limit 1;

  if not found then
    return;
  end if;

  v_profile_phone := public.kalam_normalize_phone_digits(coalesce(v_profile_mobile_1, v_profile_mobile, ''));
  v_profile_phone_tail := case when length(v_profile_phone) >= 10 then right(v_profile_phone, 10) else v_profile_phone end;

  with recursive role_tree as (
    select role.id
    from public.org_roles role
    where role.id = v_role_id
      and role.org_id = v_org_id
    union all
    select child.id
    from public.org_roles child
    join role_tree parent on child.parent_id = parent.id
    where child.org_id = v_org_id
  )
  select coalesce(array_agg(role_tree.id), array[]::uuid[])
    into v_allowed_role_ids
  from role_tree;

  select coalesce(array_agg(profile.id), array[]::uuid[])
    into v_allowed_user_ids
  from public.profiles profile
  where profile.org_id = v_org_id
    and (
      profile.id = v_user_id
      or profile.role_id = any(v_allowed_role_ids)
    );

  return query
  with limits as (
    select least(greatest(coalesce(p_limit, 80), 1), 200) as effective_limit
  ), candidate_messages as (
    select
      message.*,
      coalesce(message.received_at, message.sent_at, message.created_at) as resolved_message_at
    from public.outbound_messages message
    cross join limits
    where message.org_id = v_org_id
      and message.channel_type = 'sms'
      and (
        p_before_at is null
        or coalesce(message.received_at, message.sent_at, message.created_at) < p_before_at
        or (
          coalesce(message.received_at, message.sent_at, message.created_at) = p_before_at
          and p_before_id is not null
          and message.id < p_before_id
        )
      )
    order by coalesce(message.received_at, message.sent_at, message.created_at) desc nulls last,
      message.created_at desc,
      message.id desc
    limit least(greatest((select effective_limit from limits) * 20, 400), 2000)
  ), visible_messages as (
    select message.*
    from candidate_messages message
    where public.kalam_can_view_module_record_from_context(
      v_permissions,
      v_user_id,
      v_role_id,
      v_allowed_user_ids,
      v_allowed_role_ids,
      'sms_delivery_reports',
      message.assignee_type,
      message.assignee_id,
      message.assignee_role_id
    )
    or (
      v_profile_phone <> ''
      and (
        public.kalam_normalize_phone_digits(message.sender) like '%' || v_profile_phone
        or public.kalam_normalize_phone_digits(message.recipient) like '%' || v_profile_phone
        or public.kalam_normalize_phone_digits(
          case when coalesce(nullif(message.direction, ''), 'outbound') = 'inbound' then message.sender else message.recipient end
        ) like '%' || v_profile_phone
        or (
          v_profile_phone_tail <> ''
          and (
            right(public.kalam_normalize_phone_digits(message.sender), 10) = v_profile_phone_tail
            or right(public.kalam_normalize_phone_digits(message.recipient), 10) = v_profile_phone_tail
            or right(public.kalam_normalize_phone_digits(
              case when coalesce(nullif(message.direction, ''), 'outbound') = 'inbound' then message.sender else message.recipient end
            ), 10) = v_profile_phone_tail
          )
        )
      )
    )
    or (
      lower(coalesce(message.module_id, '')) = 'profiles'
      and public.kalam_try_uuid(message.record_id) = v_user_id
    )
    or (
      lower(coalesce(message.related_module_id, '')) = 'profiles'
      and public.kalam_try_uuid(message.related_record_id) = v_user_id
    )
    or exists (
      select 1
      from (
        select
          'customers'::text as target_module_id,
          customer.assignee_type,
          customer.assignee_id,
          customer.assignee_role_id
        from public.customers customer
        where customer.org_id = v_org_id
          and customer.id = any(array[
            case when lower(coalesce(message.module_id, '')) = 'customers' then public.kalam_try_uuid(message.record_id) end,
            case when lower(coalesce(message.related_module_id, '')) = 'customers' then public.kalam_try_uuid(message.related_record_id) end,
            message.customer_id
          ]::uuid[])

        union all

        select
          'suppliers'::text,
          supplier.assignee_type,
          supplier.assignee_id,
          supplier.assignee_role_id
        from public.suppliers supplier
        where supplier.org_id = v_org_id
          and supplier.id = any(array[
            case when lower(coalesce(message.module_id, '')) = 'suppliers' then public.kalam_try_uuid(message.record_id) end,
            case when lower(coalesce(message.related_module_id, '')) = 'suppliers' then public.kalam_try_uuid(message.related_record_id) end
          ]::uuid[])

        union all

        select
          'employees'::text,
          employee.assignee_type,
          employee.assignee_id,
          employee.assignee_role_id
        from public.employees employee
        where employee.org_id = v_org_id
          and employee.id = any(array[
            case when lower(coalesce(message.module_id, '')) = 'employees' then public.kalam_try_uuid(message.record_id) end,
            case when lower(coalesce(message.related_module_id, '')) = 'employees' then public.kalam_try_uuid(message.related_record_id) end
          ]::uuid[])
      ) target
      where public.kalam_can_view_module_record_from_context(
        v_permissions,
        v_user_id,
        v_role_id,
        v_allowed_user_ids,
        v_allowed_role_ids,
        target.target_module_id,
        target.assignee_type,
        target.assignee_id,
        target.assignee_role_id
      )
    )
  )
  select
    message.id,
    coalesce(nullif(message.title, ''), nullif(message.sender, ''), nullif(message.recipient, ''), 'پیامک'),
    message.module_id,
    message.record_id,
    message.related_module_id,
    public.kalam_try_uuid(message.related_record_id),
    message.customer_id,
    message.assignee_id,
    message.assignee_type,
    message.assignee_role_id,
    coalesce(nullif(message.direction, ''), 'outbound'),
    message.provider,
    message.provider_message_id,
    message.sender,
    message.recipient,
    case when coalesce(nullif(message.direction, ''), 'outbound') = 'inbound' then message.sender else message.recipient end,
    message.phone_number_id,
    message.phone_match_status,
    message.message_text,
    message.status,
    message.error_message,
    message.metadata,
    message.sent_at,
    message.received_at,
    message.resolved_message_at,
    message.created_at,
    message.updated_at
  from visible_messages message
  order by message.resolved_message_at desc nulls last, message.created_at desc, message.id desc
  limit (select effective_limit from limits);
end;
$$;

revoke all on public.cash_bank_unified_ledger from public, anon;
grant select on public.cash_bank_unified_ledger to authenticated;
revoke all on function public.cash_bank_unified_ledger_filtered(jsonb) from public, anon;
revoke all on function public.get_cash_bank_unified_ledger_page(integer, integer, text, text, jsonb) from public, anon;
grant execute on function public.cash_bank_unified_ledger_filtered(jsonb) to authenticated;
grant execute on function public.get_cash_bank_unified_ledger_page(integer, integer, text, text, jsonb) to authenticated;
revoke all on function public.get_accessible_sms_delivery_reports_page(integer, timestamptz, uuid) from public, anon;
grant execute on function public.get_accessible_sms_delivery_reports_page(integer, timestamptz, uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
