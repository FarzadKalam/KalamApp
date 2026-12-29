-- ============================================================================
-- Phase 692: Informational opening_credit ledger fix, Enterprise Messaging plans
-- (Model 2: including 1 active Instagram page), Account Overview quotas, and
-- missing SaaS catalog add-ons.
-- Idempotent / transactional migration. Prices are in IRT (تومان).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Cancel stale non-treasury cash_bank_operations rows for opening_credit
-- ----------------------------------------------------------------------------
update public.cash_bank_operations
set status = 'canceled',
    updated_at = now()
where lower(coalesce(payment_type, '')) = 'opening_credit'
  and lower(coalesce(status, '')) <> 'canceled';

-- ----------------------------------------------------------------------------
-- 2. Update central operational financial history RPC helper:
--    - Exclude opening_credit from cash_bank_operations & legacy_payment
--    - Emit informational opening_credit rows (debit=0, credit=0,
--      opening_credit_amount = payment amount) so balance is never double-counted
-- ----------------------------------------------------------------------------
create or replace function public._get_operational_financial_history(
  p_org_id uuid,
  p_entity_type text,
  p_entity_id uuid
) returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_result jsonb;
begin
  if p_org_id is null
    or p_entity_id is null
    or p_entity_type not in ('customer', 'supplier', 'employee')
  then
    return jsonb_build_object(
      'rows', '[]'::jsonb,
      'summary', jsonb_build_object('total_debit', 0, 'total_credit', 0, 'final_balance', 0, 'source', 'central_financial_history')
    );
  end if;

  with recursive financial_link_pairs as (
    select 'customer'::text source_type, c.id source_id, 'supplier'::text target_type, c.linked_supplier_id target_id
    from public.customers c where c.org_id = p_org_id and c.linked_supplier_id is not null
    union all
    select 'customer', c.id, 'employee', c.linked_employee_id
    from public.customers c where c.org_id = p_org_id and c.linked_employee_id is not null
    union all
    select 'supplier', s.id, 'customer', s.linked_customer_id
    from public.suppliers s where s.org_id = p_org_id and s.linked_customer_id is not null
    union all
    select 'supplier', s.id, 'employee', s.linked_employee_id
    from public.suppliers s where s.org_id = p_org_id and s.linked_employee_id is not null
    union all
    select 'employee', e.id, 'customer', e.linked_customer_id
    from public.employees e where e.org_id = p_org_id and e.linked_customer_id is not null
    union all
    select 'employee', e.id, 'supplier', e.linked_supplier_id
    from public.employees e where e.org_id = p_org_id and e.linked_supplier_id is not null
  ), financial_links as (
    select source_type, source_id, target_type, target_id from financial_link_pairs
    union all
    select target_type, target_id, source_type, source_id from financial_link_pairs
  ), entity_scope(entity_type, entity_id) as (
    select p_entity_type, p_entity_id
    union
    select link.target_type, link.target_id
    from financial_links link
    join entity_scope current_entity
      on current_entity.entity_type = link.source_type
      and current_entity.entity_id = link.source_id
  ), scoped_customers as (
    select entity_id id from entity_scope where entity_type = 'customer'
  ), scoped_suppliers as (
    select entity_id id from entity_scope where entity_type = 'supplier'
  ), scoped_employees as (
    select e.id, e.related_profile_id
    from public.employees e
    join entity_scope scope on scope.entity_type = 'employee' and scope.entity_id = e.id
    where e.org_id = p_org_id
  ), scoped_sales_invoices as (
    select i.id
    from public.invoices i
    where i.org_id = p_org_id and i.customer_id in (select id from scoped_customers)
  ), scoped_purchase_invoices as (
    select i.id
    from public.purchase_invoices i
    where i.org_id = p_org_id and i.supplier_id in (select id from scoped_suppliers)
  ), scoped_expense_documents as (
    select e.id
    from public.expense_documents e
    where e.org_id = p_org_id and (
      e.customer_id in (select id from scoped_customers)
      or e.supplier_id in (select id from scoped_suppliers)
      or e.employee_id in (select id from scoped_employees)
      or e.employee_id in (select related_profile_id from scoped_employees where related_profile_id is not null)
    )
  ), scoped_payroll_slips as (
    select p.id
    from public.payroll_slips p
    where p.org_id = p_org_id and p.employee_id in (select id from scoped_employees)
  ), scoped_employee_advances as (
    select a.id
    from public.employee_advances a
    where a.org_id = p_org_id and a.employee_id in (select id from scoped_employees)
  ), raw_rows as (
    select
      'opening'::text row_type,
      'مانده اول دوره'::text source_label,
      'customers'::text source_module_id,
      c.id::text source_record_id,
      ''::text payment_type,
      'opening'::text status,
      ''::text cheque_status,
      c.created_at::date row_date,
      case when coalesce(c.previous_system_balance_total, 0) >= 0 then abs(c.previous_system_balance_total) else 0 end debit,
      case when coalesce(c.previous_system_balance_total, 0) < 0 then abs(c.previous_system_balance_total) else 0 end credit,
      0::numeric opening_credit_amount,
      coalesce(nullif(btrim(c.system_code), ''), nullif(btrim(c.business_name), ''), nullif(btrim(c.full_name), ''), 'بدون عنوان') invoice_label,
      '-'::text bank_label,
      'مانده اول دوره سیستم قبلی'::text description,
      c.created_at,
      null::text bank_module_id,
      null::text bank_record_id,
      'opening_customer_' || c.id::text key
    from public.customers c
    where c.org_id = p_org_id and c.id in (select id from scoped_customers)
      and coalesce(c.previous_system_balance_total, 0) <> 0

    union all

    select
      'opening', 'مانده اول دوره', 'suppliers', s.id::text, '', 'opening', '', s.created_at::date,
      case when coalesce(s.previous_system_balance_total, 0) < 0 then abs(s.previous_system_balance_total) else 0 end,
      case when coalesce(s.previous_system_balance_total, 0) >= 0 then abs(s.previous_system_balance_total) else 0 end,
      0::numeric,
      coalesce(nullif(btrim(s.system_code), ''), nullif(btrim(s.business_name), ''), nullif(btrim(s.full_name), ''), 'بدون عنوان'),
      '-', 'مانده اول دوره سیستم قبلی', s.created_at, null, null, 'opening_supplier_' || s.id::text
    from public.suppliers s
    where s.org_id = p_org_id and s.id in (select id from scoped_suppliers)
      and coalesce(s.previous_system_balance_total, 0) <> 0

    union all

    select
      'opening', 'مانده اول دوره', 'employees', e.id::text, '', 'opening', '', e.created_at::date,
      case when coalesce(e.previous_system_balance_total, 0) < 0 then abs(e.previous_system_balance_total) else 0 end,
      case when coalesce(e.previous_system_balance_total, 0) >= 0 then abs(e.previous_system_balance_total) else 0 end,
      0::numeric,
      coalesce(nullif(btrim(e.system_code), ''), nullif(btrim(e.full_name), ''), 'بدون عنوان'),
      '-', 'مانده اول دوره سیستم قبلی', e.created_at, null, null, 'opening_employee_' || e.id::text
    from public.employees e
    where e.org_id = p_org_id and e.id in (select id from scoped_employees)
      and coalesce(e.previous_system_balance_total, 0) <> 0

    union all

    select
      'invoice', 'صدور فاکتور فروش', 'invoices', i.id::text, '', i.status, '', i.invoice_date,
      abs(coalesce(i.total_invoice_amount, 0)), 0, 0::numeric,
      coalesce(public.financial_history_document_reference(i.system_code, i.name), 'بدون عنوان'), '-',
      concat('فاکتور فروش', case when coalesce(i.remaining_balance, 0) <> 0 then ' | مانده: ' || i.remaining_balance else '' end),
      i.created_at, null, null, 'invoice_' || i.id::text
    from public.invoices i
    where i.org_id = p_org_id and i.customer_id in (select id from scoped_customers)
      and i.status in ('confirmed', 'final', 'settled', 'completed')
      and coalesce(i.total_invoice_amount, 0) > 0

    union all

    select
      'invoice', 'ثبت فاکتور خرید', 'purchase_invoices', i.id::text, '', i.status, '', i.invoice_date,
      0, abs(coalesce(i.total_invoice_amount, 0)), 0::numeric,
      coalesce(public.financial_history_document_reference(i.system_code, i.name), 'بدون عنوان'), '-',
      concat('فاکتور خرید', case when coalesce(i.remaining_balance, 0) <> 0 then ' | مانده: ' || i.remaining_balance else '' end),
      i.created_at, null, null, 'purchase_invoice_' || i.id::text
    from public.purchase_invoices i
    where i.org_id = p_org_id and i.supplier_id in (select id from scoped_suppliers)
      and i.status in ('confirmed', 'final', 'settled', 'completed')
      and coalesce(i.total_invoice_amount, 0) > 0

    union all

    select
      'payroll_slip', 'فیش حقوقی', 'payroll_slips', p.id::text, '', p.status, '', p.period_end,
      0, abs(coalesce(p.gross_amount, p.earnings_total - p.deduction_total, 0)), 0::numeric,
      coalesce(public.financial_history_document_reference(p.system_code, p.name), 'بدون عنوان'), '-',
      'تعهد پرداخت حقوق', p.created_at, null, null, 'payroll_' || p.id::text
    from public.payroll_slips p
    where p.org_id = p_org_id and p.employee_id in (select id from scoped_employees)
      and p.status in ('approved', 'paid', 'posted')
      and coalesce(p.gross_amount, p.earnings_total - p.deduction_total, 0) > 0

    union all

    select
      'expense', 'ثبت هزینه', 'expense_documents', e.id::text, '', e.status, '', e.expense_date,
      0, abs(coalesce(e.total_amount, 0)), 0::numeric,
      coalesce(public.financial_history_document_reference(e.system_code, e.name), 'بدون عنوان'), '-',
      concat('هزینه', case when coalesce(e.remaining_amount, 0) <> 0 then ' | مانده: ' || e.remaining_amount else '' end),
      e.created_at, null, null, 'expense_' || e.id::text
    from public.expense_documents e
    where e.org_id = p_org_id and e.status in ('approved', 'paid', 'posted', 'settled', 'completed')
      and coalesce(e.total_amount, 0) > 0
      and (
        e.customer_id in (select id from scoped_customers)
        or e.supplier_id in (select id from scoped_suppliers)
        or e.employee_id in (select id from scoped_employees)
        or e.employee_id in (select related_profile_id from scoped_employees where related_profile_id is not null)
      )

    union all

    select
      'barter', 'تهاتر', 'barters', b.id::text, 'barter', b.status, '', b.barter_date,
      case when b.barter_type = 'outgoing' then abs(coalesce(b.initial_amount, 0)) else 0 end,
      case when b.barter_type = 'incoming' then abs(coalesce(b.initial_amount, 0)) else 0 end,
      0::numeric,
      coalesce(public.financial_history_document_reference(b.system_code, b.name), 'بدون عنوان'), '-', coalesce(b.notes, ''),
      b.created_at, null, null, 'barter_' || b.id::text
    from public.barters b
    where b.org_id = p_org_id and b.status <> 'canceled'
      and (
        b.customer_id in (select id from scoped_customers)
        or b.supplier_id in (select id from scoped_suppliers)
        or b.employee_id in (select id from scoped_employees)
        or b.employee_id in (select related_profile_id from scoped_employees where related_profile_id is not null)
      )

    union all

    select
      case when operation.operation_type = 'payment' then 'payment' else 'receipt' end,
      case
        when operation.sales_invoice_id is not null then 'دریافت فاکتور فروش'
        when operation.purchase_invoice_id is not null then 'پرداخت فاکتور خرید'
        when operation.expense_document_id is not null then 'پرداخت هزینه'
        when operation.employee_advance_id is not null then 'پرداخت مساعده'
        when operation.payroll_slip_id is not null then 'پرداخت فیش حقوقی'
        else 'ثبت مستقیم نقد و بانک'
      end,
      case
        when operation.sales_invoice_id is not null then 'invoices'
        when operation.purchase_invoice_id is not null then 'purchase_invoices'
        when operation.expense_document_id is not null then 'expense_documents'
        when operation.employee_advance_id is not null then 'employee_advances'
        when operation.payroll_slip_id is not null then 'payroll_slips'
        else 'cash_bank_operations'
      end,
      coalesce(operation.sales_invoice_id, operation.purchase_invoice_id, operation.expense_document_id, operation.employee_advance_id, operation.payroll_slip_id, operation.id)::text,
      coalesce(operation.payment_type, ''), coalesce(operation.status, ''), coalesce(cheque.status, ''), operation.operation_date,
      case when operation.operation_type = 'payment' then abs(coalesce(operation.amount, 0)) else 0 end,
      case when operation.operation_type = 'receipt' then abs(coalesce(operation.amount, 0)) else 0 end,
      0::numeric,
      coalesce(
        public.financial_history_document_reference(sales.system_code, sales.name),
        public.financial_history_document_reference(purchase.system_code, purchase.name),
        public.financial_history_document_reference(expense.system_code, expense.name),
        public.financial_history_document_reference(advance.system_code, advance.name),
        public.financial_history_document_reference(payroll.system_code, payroll.name),
        '-'
      ),
      case
        when bank.id is not null then concat(coalesce(nullif(btrim(bank.bank_name), ''), 'بانک'), case when nullif(btrim(bank.account_number), '') is not null then ' (' || bank.account_number || ')' else '' end)
        when cash.id is not null then concat(coalesce(nullif(btrim(cash.name), ''), 'صندوق'), case when nullif(btrim(cash.code), '') is not null then ' (' || cash.code || ')' else '' end)
        when petty.id is not null then concat(coalesce(nullif(btrim(petty.name), ''), 'تنخواه'), case when nullif(btrim(petty.code), '') is not null then ' (' || petty.code || ')' else '' end)
        else '-'
      end,
      coalesce(operation.description, ''), operation.created_at,
      case when bank.id is not null then 'bank_accounts' when cash.id is not null then 'cash_boxes' when petty.id is not null then 'petty_funds' else null end,
      coalesce(bank.id, cash.id, petty.id)::text,
      'operation_' || operation.id::text
    from public.cash_bank_operations operation
    left join public.invoices sales on sales.id = operation.sales_invoice_id and sales.org_id = p_org_id
    left join public.purchase_invoices purchase on purchase.id = operation.purchase_invoice_id and purchase.org_id = p_org_id
    left join public.expense_documents expense on expense.id = operation.expense_document_id and expense.org_id = p_org_id
    left join public.employee_advances advance on advance.id = operation.employee_advance_id and advance.org_id = p_org_id
    left join public.payroll_slips payroll on payroll.id = operation.payroll_slip_id and payroll.org_id = p_org_id
    left join public.cheques cheque on cheque.id = operation.cheque_id and cheque.org_id = p_org_id
    left join public.bank_accounts bank on bank.org_id = p_org_id and bank.id = coalesce(operation.payment_bank_account_id, operation.receipt_bank_account_id, operation.bank_account_id)
    left join public.cash_boxes cash on cash.org_id = p_org_id and cash.id = coalesce(operation.payment_cash_box_id, operation.receipt_cash_box_id, operation.cash_box_id)
    left join public.petty_funds petty on petty.org_id = p_org_id and petty.id = coalesce(operation.payment_petty_fund_id, operation.receipt_petty_fund_id, operation.petty_fund_id)
    where operation.org_id = p_org_id
      and operation.operation_type <> 'transfer'
      and lower(coalesce(operation.payment_type, '')) <> 'opening_credit'
      and lower(coalesce(operation.status, '')) in ('received', 'approved', 'paid', 'settled', 'cleared', 'completed')
      and not (lower(coalesce(operation.payment_type, '')) = 'cheque' and lower(coalesce(cheque.status, '')) in ('bounced', 'returned'))
      and (
        operation.customer_id in (select id from scoped_customers)
        or operation.supplier_id in (select id from scoped_suppliers)
        or operation.sales_invoice_id in (select id from scoped_sales_invoices)
        or operation.purchase_invoice_id in (select id from scoped_purchase_invoices)
        or operation.expense_document_id in (select id from scoped_expense_documents)
        or operation.payroll_slip_id in (select id from scoped_payroll_slips)
        or operation.employee_advance_id in (select id from scoped_employee_advances)
        or exists (
          select 1 from scoped_employees employee
          where operation.employee_id = employee.id or operation.employee_id = employee.related_profile_id
        )
      )

    union all

    select
      case when source.operation_type = 'receipt' then 'receipt' else 'payment' end,
      source.source_label, source.module_id, source.id::text,
      coalesce(payment.item ->> 'payment_type', ''), coalesce(payment.item ->> 'status', 'received'), coalesce(payment.item ->> 'cheque_status', ''),
      public.financial_history_payment_event_date(payment.item),
      case when source.operation_type = 'payment' then public.financial_history_payment_amount(payment.item) else 0 end,
      case when source.operation_type = 'receipt' then public.financial_history_payment_amount(payment.item) else 0 end,
      0::numeric,
      source.invoice_label, '-', coalesce(payment.item ->> 'description', ''), source.created_at, null, null,
      'legacy_payment_' || source.module_id || '_' || source.id::text || '_' || payment.ordinality::text
    from (
      select 'invoices'::text module_id, 'receipt'::text operation_type, 'دریافت فاکتور فروش'::text source_label,
        i.id, i.invoice_date row_date, i.created_at, i.payments,
        coalesce(public.financial_history_document_reference(i.system_code, i.name), 'بدون عنوان') invoice_label
      from public.invoices i
      where i.org_id = p_org_id and i.customer_id in (select id from scoped_customers)
      union all
      select 'purchase_invoices', 'payment', 'پرداخت فاکتور خرید', i.id, i.invoice_date, i.created_at, i.payments,
        coalesce(public.financial_history_document_reference(i.system_code, i.name), 'بدون عنوان')
      from public.purchase_invoices i
      where i.org_id = p_org_id and i.supplier_id in (select id from scoped_suppliers)
      union all
      select 'expense_documents', 'payment', 'پرداخت هزینه', e.id, e.expense_date, e.created_at, e.payments,
        coalesce(public.financial_history_document_reference(e.system_code, e.name), 'بدون عنوان')
      from public.expense_documents e
      where e.org_id = p_org_id and (
        e.customer_id in (select id from scoped_customers)
        or e.supplier_id in (select id from scoped_suppliers)
        or e.employee_id in (select id from scoped_employees)
        or e.employee_id in (select related_profile_id from scoped_employees where related_profile_id is not null)
      )
      union all
      select 'payroll_slips', 'payment', 'پرداخت فیش حقوقی', p.id, p.period_end, p.created_at, p.payments,
        coalesce(public.financial_history_document_reference(p.system_code, p.name), 'بدون عنوان')
      from public.payroll_slips p
      where p.org_id = p_org_id and p.employee_id in (select id from scoped_employees)
    ) source
    cross join lateral jsonb_array_elements(coalesce(source.payments, '[]'::jsonb)) with ordinality payment(item, ordinality)
    where public.financial_history_payment_is_final(payment.item)
      and public.financial_history_payment_amount(payment.item) > 0
      and lower(coalesce(payment.item ->> 'payment_type', '')) <> 'opening_credit'
      -- مساعدهٔ متصل به فیش، همان پرداخت مساعده است و ردیف جداگانهٔ نقد/بانک نمی‌سازد.
      and not (source.module_id = 'payroll_slips' and nullif(trim(coalesce(payment.item ->> 'employee_advance_id', '')), '') is not null)
      and not exists (
        select 1
        from public.cash_bank_operations operation
        where operation.org_id = p_org_id
          and lower(coalesce(operation.status, '')) <> 'canceled'
          and (
            operation.id::text = nullif(payment.item ->> '_cash_bank_operation_id', '')
            or (
              operation.metadata ->> 'source_table' = source.module_id
              and operation.metadata ->> 'source_record_id' = source.id::text
              and operation.metadata ->> 'source_row_key' = coalesce(
                nullif(payment.item ->> 'row_key', ''),
                nullif(payment.item ->> '_cash_bank_operation_id', ''),
                'legacy_' || (payment.ordinality - 1)::text
              )
            )
          )
      )

    union all

    -- ردیف اطلاع‌رسانی تسویه فاکتور از اعتبار اول دوره (بدون اثر مجدد روی بدهکار/بستانکار/مانده)
    select
      'opening_credit'::text,
      'تسویه از اعتبار اول دوره'::text,
      'invoices'::text,
      i.id::text,
      'opening_credit'::text,
      coalesce(payment.item ->> 'status', 'received'),
      ''::text,
      coalesce(public.financial_history_payment_event_date(payment.item), i.invoice_date),
      0::numeric,
      0::numeric,
      public.financial_history_payment_amount(payment.item),
      coalesce(public.financial_history_document_reference(i.system_code, i.name), 'بدون عنوان'),
      '-'::text,
      concat(
        'تسویه فاکتور از اعتبار اول دوره | مبلغ: ',
        public.financial_history_payment_amount(payment.item),
        ' (اطلاع‌رسانی؛ در مانده اول دوره لحاظ شده است)',
        case
          when nullif(btrim(coalesce(payment.item ->> 'description', '')), '') is not null
            then ' — ' || btrim(payment.item ->> 'description')
          else ''
        end
      ),
      i.created_at,
      null::text,
      null::text,
      'opening_credit_invoice_' || i.id::text || '_' || payment.ordinality::text
    from public.invoices i
    cross join lateral jsonb_array_elements(coalesce(i.payments, '[]'::jsonb)) with ordinality payment(item, ordinality)
    where i.org_id = p_org_id
      and i.customer_id in (select id from scoped_customers)
      and i.status in ('confirmed', 'final', 'settled', 'completed')
      and lower(coalesce(payment.item ->> 'payment_type', '')) = 'opening_credit'
      and public.financial_history_payment_is_final(payment.item)
      and public.financial_history_payment_amount(payment.item) > 0

    union all

    select
      'payment', 'پرداخت مساعده', 'employee_advances', advance.id::text,
      coalesce(payment.item ->> 'payment_type', 'credit'), coalesce(payment.item ->> 'status', advance.status), coalesce(payment.item ->> 'cheque_status', ''),
      public.financial_history_payment_event_date(payment.item),
      public.financial_history_payment_amount(payment.item), 0, 0::numeric,
      coalesce(public.financial_history_document_reference(advance.system_code, advance.name), 'بدون عنوان'), '-',
      coalesce(payment.item ->> 'description', 'پرداخت مساعده'), advance.created_at, null, null,
      'advance_payment_' || advance.id::text || '_' || payment.ordinality::text
    from public.employee_advances advance
    cross join lateral (
      select item, ordinality
      from jsonb_array_elements(coalesce(advance.payments, '[]'::jsonb)) with ordinality payment_source(item, ordinality)
      union all
      select jsonb_build_object('amount', advance.paid_amount, 'status', advance.status), 0::bigint
      where jsonb_array_length(coalesce(advance.payments, '[]'::jsonb)) = 0
        and coalesce(advance.paid_amount, 0) > 0
    ) payment(item, ordinality)
    where advance.org_id = p_org_id
      and advance.employee_id in (select id from scoped_employees)
      and lower(coalesce(advance.status, '')) in ('paid', 'settled', 'completed', 'posted')
      and public.financial_history_payment_is_final(payment.item)
      and public.financial_history_payment_amount(payment.item) > 0
      and not exists (
        select 1
        from public.cash_bank_operations operation
        where operation.org_id = p_org_id
          and lower(coalesce(operation.status, '')) <> 'canceled'
          and (
            operation.id::text = nullif(payment.item ->> '_cash_bank_operation_id', '')
            or operation.employee_advance_id = advance.id
            or (
              operation.metadata ->> 'source_table' = 'employee_advances'
              and operation.metadata ->> 'source_record_id' = advance.id::text
              and operation.metadata ->> 'source_row_key' = coalesce(
                nullif(payment.item ->> 'row_key', ''),
                nullif(payment.item ->> '_cash_bank_operation_id', ''),
                'legacy_' || greatest(payment.ordinality - 1, 0)::text
              )
            )
          )
      )
  ), ranked_rows as (
    select
      raw_rows.*,
      sum(coalesce(raw_rows.debit, 0) - coalesce(raw_rows.credit, 0)) over (
        order by (raw_rows.row_type = 'opening') desc, coalesce(raw_rows.row_date, raw_rows.created_at::date), raw_rows.key
        rows between unbounded preceding and current row
      ) balance
    from raw_rows
  )
  select jsonb_build_object(
    'rows', coalesce(
      jsonb_agg(jsonb_build_object(
        'key', key,
        'row_type', row_type,
        'source_label', source_label,
        'source_module_id', source_module_id,
        'source_record_id', source_record_id,
        'payment_type', payment_type,
        'status', status,
        'cheque_status', cheque_status,
        'date', row_date,
        'debit', debit,
        'credit', credit,
        'opening_credit_amount', opening_credit_amount,
        'balance', balance,
        'invoice_label', invoice_label,
        'bank_label', bank_label,
        'description', description,
        'created_at', created_at,
        'bank_module_id', bank_module_id,
        'bank_record_id', bank_record_id
      ) order by (row_type = 'opening') desc, coalesce(row_date, created_at::date), key),
      '[]'::jsonb
    ),
    'summary', jsonb_build_object(
      'total_debit', coalesce(sum(debit), 0),
      'total_credit', coalesce(sum(credit), 0),
      'final_balance', coalesce(sum(debit - credit), 0),
      'source', 'central_financial_history'
    )
  ) into v_result
  from ranked_rows;

  return coalesce(v_result, jsonb_build_object(
    'rows', '[]'::jsonb,
    'summary', jsonb_build_object('total_debit', 0, 'total_credit', 0, 'final_balance', 0, 'source', 'central_financial_history')
  ));
end;
$$;

revoke all on function public._get_operational_financial_history(uuid, text, uuid) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Exclude opening_credit from operational_account_turnovers view function
-- ----------------------------------------------------------------------------
create or replace function public._operational_account_turnovers_rows()
returns table (
  id uuid,
  org_id uuid,
  name text,
  system_code text,
  mobile text,
  primary_entity_type text,
  primary_entity_id uuid,
  roles jsonb,
  is_multi_role boolean,
  customer_id uuid,
  supplier_id uuid,
  employee_id uuid,
  opening_debit numeric,
  opening_credit numeric,
  opening_balance numeric,
  turnover_debit numeric,
  turnover_credit numeric,
  total_debit numeric,
  total_credit numeric,
  final_balance numeric,
  final_balance_abs numeric,
  balance_status text,
  transaction_count integer,
  last_activity_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_can_view_accounting boolean := false;
  v_can_view_module boolean := false;
  v_can_view_customers boolean := false;
  v_can_view_suppliers boolean := false;
  v_can_view_employees boolean := false;
begin
  if v_org_id is null then
    return;
  end if;

  v_can_view_accounting := public.current_user_has_role_permission_entry('__accounting', 'view', null, true);
  v_can_view_module := public.current_user_has_role_permission_entry('operational_account_turnovers', 'view', null, true);
  if not (v_can_view_accounting and v_can_view_module) then
    return;
  end if;

  v_can_view_customers := public.current_user_has_role_permission_entry('customers', 'view', null, true);
  v_can_view_suppliers := public.current_user_has_role_permission_entry('suppliers', 'view', null, true);
  v_can_view_employees := public.current_user_has_role_permission_entry('employees', 'view', null, true);

  if not (v_can_view_customers or v_can_view_suppliers or v_can_view_employees) then
    return;
  end if;

  return query
  with recursive all_nodes as (
    select
      'customer'::text as entity_type,
      c.id as entity_id,
      '1:' || c.id::text as node_key,
      coalesce(nullif(btrim(c.business_name), ''), nullif(btrim(c.full_name), ''), nullif(btrim(c.system_code), ''), 'مشتری بدون عنوان') as display_name,
      nullif(btrim(c.system_code), '') as sys_code,
      coalesce(nullif(btrim(c.mobile_1), ''), nullif(btrim(c.phone), '')) as phone_val,
      c.created_at,
      coalesce(c.updated_at, c.created_at) as updated_at,
      null::uuid as related_profile_id
    from public.customers c
    where c.org_id = v_org_id

    union all

    select
      'supplier'::text,
      s.id,
      '2:' || s.id::text,
      coalesce(nullif(btrim(s.business_name), ''), nullif(btrim(s.full_name), ''), nullif(btrim(s.system_code), ''), 'تامین‌کننده بدون عنوان'),
      nullif(btrim(s.system_code), ''),
      coalesce(nullif(btrim(s.mobile_1), ''), nullif(btrim(s.phone), '')),
      s.created_at,
      coalesce(s.updated_at, s.created_at),
      null::uuid
    from public.suppliers s
    where s.org_id = v_org_id

    union all

    select
      'employee'::text,
      e.id,
      '3:' || e.id::text,
      coalesce(nullif(btrim(e.full_name), ''), nullif(btrim(e.system_code), ''), 'کارمند بدون عنوان'),
      nullif(btrim(e.system_code), ''),
      coalesce(nullif(btrim(e.mobile_1), ''), nullif(btrim(e.phone), '')),
      e.created_at,
      coalesce(e.updated_at, e.created_at),
      e.related_profile_id
    from public.employees e
    where e.org_id = v_org_id
  ),
  link_pairs as (
    select '1:' || c.id::text as src, '2:' || c.linked_supplier_id::text as dst
    from public.customers c where c.org_id = v_org_id and c.linked_supplier_id is not null
    union all
    select '1:' || c.id::text, '3:' || c.linked_employee_id::text
    from public.customers c where c.org_id = v_org_id and c.linked_employee_id is not null
    union all
    select '2:' || s.id::text, '1:' || s.linked_customer_id::text
    from public.suppliers s where s.org_id = v_org_id and s.linked_customer_id is not null
    union all
    select '2:' || s.id::text, '3:' || s.linked_employee_id::text
    from public.suppliers s where s.org_id = v_org_id and s.linked_employee_id is not null
    union all
    select '3:' || e.id::text, '1:' || e.linked_customer_id::text
    from public.employees e where e.org_id = v_org_id and e.linked_customer_id is not null
    union all
    select '3:' || e.id::text, '2:' || e.linked_supplier_id::text
    from public.employees e where e.org_id = v_org_id and e.linked_supplier_id is not null
  ),
  undirected_links as (
    select lp.src, lp.dst from link_pairs lp
    union
    select lp.dst, lp.src from link_pairs lp
  ),
  reach(start_key, cur_key) as (
    select n.node_key, n.node_key from all_nodes n
    union
    select r.start_key, l.dst
    from reach r
    join undirected_links l on l.src = r.cur_key
  ),
  node_components as (
    select
      n.entity_type,
      n.entity_id,
      n.node_key,
      n.display_name,
      n.sys_code,
      n.phone_val,
      n.created_at,
      n.updated_at,
      n.related_profile_id,
      min(r.cur_key) as component_key
    from all_nodes n
    join reach r on r.start_key = n.node_key
    group by
      n.entity_type,
      n.entity_id,
      n.node_key,
      n.display_name,
      n.sys_code,
      n.phone_val,
      n.created_at,
      n.updated_at,
      n.related_profile_id
  ),
  components as (
    select
      nc.component_key,
      (split_part(nc.component_key, ':', 2))::uuid as primary_entity_id,
      case split_part(nc.component_key, ':', 1)
        when '1' then 'customer'
        when '2' then 'supplier'
        else 'employee'
      end as primary_entity_type,
      (array_agg(nc.display_name order by nc.node_key))[1] as display_name,
      (array_agg(nc.sys_code order by nc.node_key) filter (where nc.sys_code is not null))[1] as sys_code,
      (array_agg(nc.phone_val order by nc.node_key) filter (where nc.phone_val is not null))[1] as phone_val,
      (array_agg(nc.entity_id order by nc.entity_id) filter (where nc.entity_type = 'customer'))[1] as customer_id,
      (array_agg(nc.entity_id order by nc.entity_id) filter (where nc.entity_type = 'supplier'))[1] as supplier_id,
      (array_agg(nc.entity_id order by nc.entity_id) filter (where nc.entity_type = 'employee'))[1] as employee_id,
      bool_or(nc.entity_type = 'customer') as has_customer,
      bool_or(nc.entity_type = 'supplier') as has_supplier,
      bool_or(nc.entity_type = 'employee') as has_employee,
      min(nc.created_at) as created_at,
      max(nc.updated_at) as updated_at
    from node_components nc
    group by nc.component_key
  ),
  visible_components as (
    select c.*
    from components c
    where (c.has_customer and v_can_view_customers)
       or (c.has_supplier and v_can_view_suppliers)
       or (c.has_employee and v_can_view_employees)
  ),
  customer_comp as (
    select nc.entity_id, nc.component_key from node_components nc where nc.entity_type = 'customer'
  ),
  supplier_comp as (
    select nc.entity_id, nc.component_key from node_components nc where nc.entity_type = 'supplier'
  ),
  employee_comp as (
    select nc.entity_id as lookup_id, nc.component_key from node_components nc where nc.entity_type = 'employee'
    union
    select nc.related_profile_id as lookup_id, nc.component_key
    from node_components nc
    where nc.entity_type = 'employee' and nc.related_profile_id is not null
  ),
  raw_ledger as (
    select
      cc.component_key,
      'opening_customer_' || c.id::text as row_key,
      true as is_opening,
      case when coalesce(c.previous_system_balance_total, 0) >= 0 then abs(c.previous_system_balance_total) else 0::numeric end as debit,
      case when coalesce(c.previous_system_balance_total, 0) < 0 then abs(c.previous_system_balance_total) else 0::numeric end as credit,
      c.created_at as event_at
    from public.customers c
    join customer_comp cc on cc.entity_id = c.id
    where c.org_id = v_org_id and coalesce(c.previous_system_balance_total, 0) <> 0

    union all

    select
      sc.component_key,
      'opening_supplier_' || s.id::text,
      true,
      case when coalesce(s.previous_system_balance_total, 0) < 0 then abs(s.previous_system_balance_total) else 0::numeric end,
      case when coalesce(s.previous_system_balance_total, 0) >= 0 then abs(s.previous_system_balance_total) else 0::numeric end,
      s.created_at
    from public.suppliers s
    join supplier_comp sc on sc.entity_id = s.id
    where s.org_id = v_org_id and coalesce(s.previous_system_balance_total, 0) <> 0

    union all

    select
      ec.component_key,
      'opening_employee_' || e.id::text,
      true,
      case when coalesce(e.previous_system_balance_total, 0) < 0 then abs(e.previous_system_balance_total) else 0::numeric end,
      case when coalesce(e.previous_system_balance_total, 0) >= 0 then abs(e.previous_system_balance_total) else 0::numeric end,
      e.created_at
    from public.employees e
    join employee_comp ec on ec.lookup_id = e.id
    where e.org_id = v_org_id and coalesce(e.previous_system_balance_total, 0) <> 0

    union all

    select
      cc.component_key,
      'invoice_' || i.id::text,
      false,
      abs(coalesce(i.total_invoice_amount, 0)),
      0::numeric,
      coalesce(i.invoice_date::timestamptz, i.created_at)
    from public.invoices i
    join customer_comp cc on cc.entity_id = i.customer_id
    where i.org_id = v_org_id
      and i.status in ('confirmed', 'final', 'settled', 'completed')
      and coalesce(i.total_invoice_amount, 0) > 0

    union all

    select
      sc.component_key,
      'purchase_invoice_' || i.id::text,
      false,
      0::numeric,
      abs(coalesce(i.total_invoice_amount, 0)),
      coalesce(i.invoice_date::timestamptz, i.created_at)
    from public.purchase_invoices i
    join supplier_comp sc on sc.entity_id = i.supplier_id
    where i.org_id = v_org_id
      and i.status in ('confirmed', 'final', 'settled', 'completed')
      and coalesce(i.total_invoice_amount, 0) > 0

    union all

    select
      ec.component_key,
      'payroll_' || p.id::text,
      false,
      0::numeric,
      abs(coalesce(p.gross_amount, p.earnings_total - p.deduction_total, 0)),
      coalesce(p.period_end::timestamptz, p.created_at)
    from public.payroll_slips p
    join employee_comp ec on ec.lookup_id = p.employee_id
    where p.org_id = v_org_id
      and p.status in ('approved', 'paid', 'posted')
      and coalesce(p.gross_amount, p.earnings_total - p.deduction_total, 0) > 0

    union all

    select
      coalesce(cc.component_key, sc.component_key, ec.component_key),
      'expense_' || e.id::text,
      false,
      0::numeric,
      abs(coalesce(e.total_amount, 0)),
      coalesce(e.expense_date::timestamptz, e.created_at)
    from public.expense_documents e
    left join customer_comp cc on cc.entity_id = e.customer_id
    left join supplier_comp sc on sc.entity_id = e.supplier_id
    left join employee_comp ec on ec.lookup_id = e.employee_id
    where e.org_id = v_org_id
      and e.status in ('approved', 'paid', 'posted', 'settled', 'completed')
      and coalesce(e.total_amount, 0) > 0
      and coalesce(cc.component_key, sc.component_key, ec.component_key) is not null

    union all

    select
      coalesce(cc.component_key, sc.component_key, ec.component_key),
      'barter_' || b.id::text,
      false,
      case when b.barter_type = 'outgoing' then abs(coalesce(b.initial_amount, 0)) else 0::numeric end,
      case when b.barter_type = 'incoming' then abs(coalesce(b.initial_amount, 0)) else 0::numeric end,
      coalesce(b.barter_date::timestamptz, b.created_at)
    from public.barters b
    left join customer_comp cc on cc.entity_id = b.customer_id
    left join supplier_comp sc on sc.entity_id = b.supplier_id
    left join employee_comp ec on ec.lookup_id = b.employee_id
    where b.org_id = v_org_id
      and b.status <> 'canceled'
      and coalesce(b.initial_amount, 0) <> 0
      and coalesce(cc.component_key, sc.component_key, ec.component_key) is not null

    union all

    select
      coalesce(
        cc_direct.component_key,
        sc_direct.component_key,
        ec_direct.component_key,
        cc_inv.component_key,
        sc_pinv.component_key,
        cc_exp.component_key,
        sc_exp.component_key,
        ec_exp.component_key,
        ec_pay.component_key,
        ec_adv.component_key
      ),
      'operation_' || op.id::text,
      false,
      case when op.operation_type = 'payment' then abs(coalesce(op.amount, 0)) else 0::numeric end,
      case when op.operation_type = 'receipt' then abs(coalesce(op.amount, 0)) else 0::numeric end,
      coalesce(op.operation_date::timestamptz, op.created_at)
    from public.cash_bank_operations op
    left join public.cheques ch on ch.id = op.cheque_id and ch.org_id = v_org_id
    left join customer_comp cc_direct on cc_direct.entity_id = op.customer_id
    left join supplier_comp sc_direct on sc_direct.entity_id = op.supplier_id
    left join employee_comp ec_direct on ec_direct.lookup_id = op.employee_id
    left join public.invoices inv on inv.id = op.sales_invoice_id and inv.org_id = v_org_id
    left join customer_comp cc_inv on cc_inv.entity_id = inv.customer_id
    left join public.purchase_invoices pinv on pinv.id = op.purchase_invoice_id and pinv.org_id = v_org_id
    left join supplier_comp sc_pinv on sc_pinv.entity_id = pinv.supplier_id
    left join public.expense_documents exp on exp.id = op.expense_document_id and exp.org_id = v_org_id
    left join customer_comp cc_exp on cc_exp.entity_id = exp.customer_id
    left join supplier_comp sc_exp on sc_exp.entity_id = exp.supplier_id
    left join employee_comp ec_exp on ec_exp.lookup_id = exp.employee_id
    left join public.payroll_slips pay on pay.id = op.payroll_slip_id and pay.org_id = v_org_id
    left join employee_comp ec_pay on ec_pay.lookup_id = pay.employee_id
    left join public.employee_advances adv on adv.id = op.employee_advance_id and adv.org_id = v_org_id
    left join employee_comp ec_adv on ec_adv.lookup_id = adv.employee_id
    where op.org_id = v_org_id
      and op.operation_type <> 'transfer'
      and lower(coalesce(op.payment_type, '')) <> 'opening_credit'
      and lower(coalesce(op.status, '')) in ('received', 'approved', 'paid', 'settled', 'cleared', 'completed')
      and not (lower(coalesce(op.payment_type, '')) = 'cheque' and lower(coalesce(ch.status, '')) in ('bounced', 'returned'))
      and coalesce(
        cc_direct.component_key,
        sc_direct.component_key,
        ec_direct.component_key,
        cc_inv.component_key,
        sc_pinv.component_key,
        cc_exp.component_key,
        sc_exp.component_key,
        ec_exp.component_key,
        ec_pay.component_key,
        ec_adv.component_key
      ) is not null

    union all

    select
      src.component_key,
      'legacy_payment_' || src.module_id || '_' || src.rec_id::text || '_' || payment.ordinality::text,
      false,
      case when src.operation_type = 'payment' then public.financial_history_payment_amount(payment.item) else 0::numeric end,
      case when src.operation_type = 'receipt' then public.financial_history_payment_amount(payment.item) else 0::numeric end,
      coalesce(public.financial_history_payment_event_date(payment.item)::timestamptz, src.created_at)
    from (
      select cc.component_key, 'invoices'::text as module_id, 'receipt'::text as operation_type, i.id as rec_id, i.created_at, i.payments
      from public.invoices i join customer_comp cc on cc.entity_id = i.customer_id
      where i.org_id = v_org_id and i.payments is not null and jsonb_typeof(i.payments) = 'array' and jsonb_array_length(i.payments) > 0
      union all
      select sc.component_key, 'purchase_invoices', 'payment', i.id, i.created_at, i.payments
      from public.purchase_invoices i join supplier_comp sc on sc.entity_id = i.supplier_id
      where i.org_id = v_org_id and i.payments is not null and jsonb_typeof(i.payments) = 'array' and jsonb_array_length(i.payments) > 0
      union all
      select coalesce(cc.component_key, sc.component_key, ec.component_key), 'expense_documents', 'payment', e.id, e.created_at, e.payments
      from public.expense_documents e
      left join customer_comp cc on cc.entity_id = e.customer_id
      left join supplier_comp sc on sc.entity_id = e.supplier_id
      left join employee_comp ec on ec.lookup_id = e.employee_id
      where e.org_id = v_org_id and e.payments is not null and jsonb_typeof(e.payments) = 'array' and jsonb_array_length(e.payments) > 0
        and coalesce(cc.component_key, sc.component_key, ec.component_key) is not null
      union all
      select ec.component_key, 'payroll_slips', 'payment', p.id, p.created_at, p.payments
      from public.payroll_slips p join employee_comp ec on ec.lookup_id = p.employee_id
      where p.org_id = v_org_id and p.payments is not null and jsonb_typeof(p.payments) = 'array' and jsonb_array_length(p.payments) > 0
    ) src
    cross join lateral jsonb_array_elements(src.payments) with ordinality payment(item, ordinality)
    where public.financial_history_payment_is_final(payment.item)
      and public.financial_history_payment_amount(payment.item) > 0
      and lower(coalesce(payment.item ->> 'payment_type', '')) <> 'opening_credit'
      and not (src.module_id = 'payroll_slips' and nullif(trim(coalesce(payment.item ->> 'employee_advance_id', '')), '') is not null)
      and not exists (
        select 1
        from public.cash_bank_operations op
        where op.org_id = v_org_id
          and lower(coalesce(op.status, '')) <> 'canceled'
          and (
            op.id::text = nullif(payment.item ->> '_cash_bank_operation_id', '')
            or (
              op.metadata ->> 'source_table' = src.module_id
              and op.metadata ->> 'source_record_id' = src.rec_id::text
              and op.metadata ->> 'source_row_key' = coalesce(
                nullif(payment.item ->> 'row_key', ''),
                nullif(payment.item ->> '_cash_bank_operation_id', ''),
                'legacy_' || (payment.ordinality - 1)::text
              )
            )
          )
      )

    union all

    select
      ec.component_key,
      'advance_payment_' || adv.id::text || '_' || payment.ordinality::text,
      false,
      public.financial_history_payment_amount(payment.item),
      0::numeric,
      coalesce(public.financial_history_payment_event_date(payment.item)::timestamptz, adv.created_at)
    from public.employee_advances adv
    join employee_comp ec on ec.lookup_id = adv.employee_id
    cross join lateral (
      select item, ordinality
      from jsonb_array_elements(coalesce(adv.payments, '[]'::jsonb)) with ordinality ps(item, ordinality)
      union all
      select jsonb_build_object('amount', adv.paid_amount, 'status', adv.status), 0::bigint
      where jsonb_array_length(coalesce(adv.payments, '[]'::jsonb)) = 0
        and coalesce(adv.paid_amount, 0) > 0
    ) payment(item, ordinality)
    where adv.org_id = v_org_id
      and lower(coalesce(adv.status, '')) in ('paid', 'settled', 'completed', 'posted')
      and public.financial_history_payment_is_final(payment.item)
      and public.financial_history_payment_amount(payment.item) > 0
      and not exists (
        select 1
        from public.cash_bank_operations op
        where op.org_id = v_org_id
          and lower(coalesce(op.status, '')) <> 'canceled'
          and (
            op.id::text = nullif(payment.item ->> '_cash_bank_operation_id', '')
            or op.employee_advance_id = adv.id
            or (
              op.metadata ->> 'source_table' = 'employee_advances'
              and op.metadata ->> 'source_record_id' = adv.id::text
              and op.metadata ->> 'source_row_key' = coalesce(
                nullif(payment.item ->> 'row_key', ''),
                nullif(payment.item ->> '_cash_bank_operation_id', ''),
                'legacy_' || greatest(payment.ordinality - 1, 0)::text
              )
            )
          )
      )
  ),
  dedup_ledger as (
    select distinct on (rl.component_key, rl.row_key)
      rl.component_key,
      rl.row_key,
      rl.is_opening,
      rl.debit,
      rl.credit,
      rl.event_at
    from raw_ledger rl
    order by rl.component_key, rl.row_key, rl.event_at desc nulls last
  ),
  agg as (
    select
      dl.component_key,
      coalesce(sum(case when dl.is_opening then dl.debit else 0 end), 0)::numeric as opening_debit,
      coalesce(sum(case when dl.is_opening then dl.credit else 0 end), 0)::numeric as opening_credit,
      coalesce(sum(case when not dl.is_opening then dl.debit else 0 end), 0)::numeric as turnover_debit,
      coalesce(sum(case when not dl.is_opening then dl.credit else 0 end), 0)::numeric as turnover_credit,
      coalesce(sum(dl.debit), 0)::numeric as total_debit,
      coalesce(sum(dl.credit), 0)::numeric as total_credit,
      count(*)::integer as transaction_count,
      max(dl.event_at) as last_activity_at
    from dedup_ledger dl
    group by dl.component_key
  )
  select
    vc.primary_entity_id as id,
    v_org_id as org_id,
    vc.display_name as name,
    vc.sys_code as system_code,
    vc.phone_val as mobile,
    vc.primary_entity_type,
    vc.primary_entity_id,
    to_jsonb(
      array_remove(array[
        case when vc.has_customer then 'customer' else null end,
        case when vc.has_supplier then 'supplier' else null end,
        case when vc.has_employee then 'employee' else null end
      ], null)
    ) as roles,
    ((case when vc.has_customer then 1 else 0 end)
      + (case when vc.has_supplier then 1 else 0 end)
      + (case when vc.has_employee then 1 else 0 end)) > 1 as is_multi_role,
    vc.customer_id,
    vc.supplier_id,
    vc.employee_id,
    coalesce(a.opening_debit, 0)::numeric as opening_debit,
    coalesce(a.opening_credit, 0)::numeric as opening_credit,
    (coalesce(a.opening_debit, 0) - coalesce(a.opening_credit, 0))::numeric as opening_balance,
    coalesce(a.turnover_debit, 0)::numeric as turnover_debit,
    coalesce(a.turnover_credit, 0)::numeric as turnover_credit,
    coalesce(a.total_debit, 0)::numeric as total_debit,
    coalesce(a.total_credit, 0)::numeric as total_credit,
    (coalesce(a.total_debit, 0) - coalesce(a.total_credit, 0))::numeric as final_balance,
    abs(coalesce(a.total_debit, 0) - coalesce(a.total_credit, 0))::numeric as final_balance_abs,
    case
      when (coalesce(a.total_debit, 0) - coalesce(a.total_credit, 0)) > 0 then 'debtor'
      when (coalesce(a.total_debit, 0) - coalesce(a.total_credit, 0)) < 0 then 'creditor'
      else 'settled'
    end as balance_status,
    coalesce(a.transaction_count, 0)::integer as transaction_count,
    a.last_activity_at,
    vc.created_at,
    greatest(vc.updated_at, coalesce(a.last_activity_at, vc.updated_at)) as updated_at
  from visible_components vc
  left join agg a on a.component_key = vc.component_key;
end;
$$;

revoke all on function public._operational_account_turnovers_rows() from public, anon;
grant execute on function public._operational_account_turnovers_rows() to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. Re-sync cached customer financial stats for customers using opening_credit
-- ----------------------------------------------------------------------------
do $$
declare
  rec record;
begin
  for rec in
    select distinct i.org_id, i.customer_id
    from public.invoices i
    cross join lateral jsonb_array_elements(coalesce(i.payments, '[]'::jsonb)) payment(item)
    where i.org_id is not null
      and i.customer_id is not null
      and jsonb_typeof(i.payments) = 'array'
      and lower(coalesce(payment.item ->> 'payment_type', '')) = 'opening_credit'
  loop
    perform public._sync_customer_financial_stats_for_org(rec.org_id, rec.customer_id);
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Enterprise Messaging Plans (Model 2 — including 1 active Instagram page)
-- ----------------------------------------------------------------------------
do $$
declare
  v_basic_modules jsonb := '{"chat_groups":true,"organization_chart":true,"customers":true,"counterparty_bot_groups":true,"instagram_conversations":true,"instagram_comments":true,"instagram_interaction_events":true,"sms_delivery_reports":true,"email_delivery_reports":true}'::jsonb;
  v_basic_features jsonb := '{"internal_chat":true,"organization_chart":true,"internal_realtime_notifications":true,"mobile_android_app":true,"saas_account_billing":true,"extra_users_purchase":true,"instagram_inbox":true,"whatsapp_inbox":true,"telegram_bot":true,"bale_bot":true,"rubika_bot":true,"organization_email":true,"campaign_sms":true,"sms_credit_topup":true,"support_tickets":true,"site_builder":false,"site_store":false,"site_booking":false}'::jsonb;
  v_basic_quotas jsonb := '{"instagram_accounts":1,"bot_connections":2,"active_workflows":0,"scheduled_runs":0,"webhooks":0}'::jsonb;
  v_basic_display jsonb := jsonb_build_array(
    jsonb_build_object('text', 'چت داخلی، گروه‌های کاری و چارت سازمانی', 'featured', true),
    jsonb_build_object('text', 'صندوق یکپارچه اینستاگرام (شامل ۱ پیج فعال)', 'featured', true),
    jsonb_build_object('text', 'واتساپ، تلگرام، بله، روبیکا و ایمیل سازمانی', 'featured', true),
    jsonb_build_object('text', 'ارسال پیامک و گزارش تحویل پیامک‌ها', 'featured', true),
    jsonb_build_object('text', 'دفترچه مخاطبین مشتریان', 'featured', true),
    jsonb_build_object('text', 'اپلیکیشن موبایل اندروید و اعلان لحظه‌ای', 'featured', true),
    jsonb_build_object('text', 'گروه‌های بات مخاطبان (تا ۲ اتصال بات پیام‌رسان)', 'featured', false),
    jsonb_build_object('text', 'کیف پول مصرف پیامک و هدیه خوش‌آمدگویی پیامک', 'featured', false)
  );

  v_pro_modules jsonb := '{"chat_groups":true,"organization_chart":true,"customers":true,"counterparty_bot_groups":true,"instagram_conversations":true,"instagram_comments":true,"instagram_interaction_events":true,"sms_delivery_reports":true,"email_delivery_reports":true,"marketing_leads":true,"tasks":true,"employees":true,"suppliers":true,"advertising_campaigns":true,"advertising_campaign_tools":true,"advertising_campaign_responses":true,"voip_call_reports":true,"automation_execution_reports":true}'::jsonb;
  v_pro_features jsonb := '{"internal_chat":true,"organization_chart":true,"internal_realtime_notifications":true,"mobile_android_app":true,"saas_account_billing":true,"extra_users_purchase":true,"instagram_inbox":true,"whatsapp_inbox":true,"telegram_bot":true,"bale_bot":true,"rubika_bot":true,"organization_email":true,"campaign_sms":true,"sms_credit_topup":true,"support_tickets":true,"voip_webphone":true,"campaign_email":true,"campaign_bot_group":true,"campaign_bot_private":true,"campaign_instagram_post":true,"campaign_voice_call":true,"webhooks":true,"ai":true,"ai_chat":true,"ai_knowledge":true,"ai_staff_bot":true,"ai_agent:customer_response":true,"ai_agent:instagrammer":true,"ai_credit_topup":true,"site_builder":false,"site_store":false,"site_booking":false}'::jsonb;
  v_pro_quotas jsonb := '{"instagram_accounts":1,"bot_connections":5,"active_workflows":5,"scheduled_runs":3,"webhooks":3}'::jsonb;
  v_pro_display jsonb := jsonb_build_array(
    jsonb_build_object('text', 'همه امکانات پیام‌رسان سازمانی پایه، به‌علاوه:', 'featured', true),
    jsonb_build_object('text', 'تلفن اینترنتی تحت وب (VoIP) و گزارش تماس‌ها', 'featured', true),
    jsonb_build_object('text', 'سرنخ‌های بازاریابی و مدیریت فعالیت‌ها', 'featured', true),
    jsonb_build_object('text', 'اتصال کارکنان و تأمین‌کنندگان به بات‌ها', 'featured', true),
    jsonb_build_object('text', 'کمپین‌های تبلیغاتی چندکاناله و گردش‌کار خودکار', 'featured', true),
    jsonb_build_object('text', 'هوش مصنوعی (ایجنت پاسخگو، محتوا و بات همکار)', 'featured', true),
    jsonb_build_object('text', 'افزایش ظرفیت بات‌های پیام‌رسان به ۵ اتصال', 'featured', false),
    jsonb_build_object('text', '۵ گردش‌کار فعال، ۳ زمان‌بندی خودکار و ۳ وب‌هوک', 'featured', false),
    jsonb_build_object('text', 'دانش سازمانی هوش مصنوعی و کیف پول مصرف AI', 'featured', false)
  );
begin
  -- پیام‌رسان سازمانی پایه
  if exists (select 1 from public.saas_plans where lower(code) = 'cloud_messaging_basic') then
    update public.saas_plans
    set title = 'پیام‌رسان سازمانی پایه',
        short_description = 'پیام‌رسان تیمی و صندوق یکپارچه پاسخگویی به مشتریان در همه کانال‌ها + پیامک و ۱ پیج اینستاگرام',
        description = 'مناسب تیم‌هایی که ارتباط داخلی، چت سازمانی، پاسخگویی یکپارچه به مشتریان در واتساپ، اینستاگرام، تلگرام، بله، روبیکا، ایمیل و ارسال پیامک را در یک بستر امن می‌خواهند.',
        is_active = true,
        is_public = true,
        is_demo_default = false,
        trial_days = 15,
        sort_order = 40,
        price_monthly = 590000,
        price_yearly = 5900000,
        price_per_user_monthly = 590000,
        price_per_user_yearly = 5900000,
        minimum_users = 3,
        included_users = 3,
        extra_user_price = 0,
        storage_gb = 5,
        highlight_tag = null,
        display_features = v_basic_display,
        enabled_modules = v_basic_modules,
        enabled_features = v_basic_features,
        included_quotas = v_basic_quotas,
        updated_at = now()
    where lower(code) = 'cloud_messaging_basic';
  else
    insert into public.saas_plans (
      code, title, short_description, description, is_active, is_public, is_demo_default,
      trial_days, sort_order, price_monthly, price_yearly, price_per_user_monthly, price_per_user_yearly,
      minimum_users, included_users, extra_user_price, max_users, storage_gb, highlight_tag,
      display_features, enabled_modules, enabled_features, included_quotas
    ) values (
      'cloud_messaging_basic',
      'پیام‌رسان سازمانی پایه',
      'پیام‌رسان تیمی و صندوق یکپارچه پاسخگویی به مشتریان در همه کانال‌ها + پیامک و ۱ پیج اینستاگرام',
      'مناسب تیم‌هایی که ارتباط داخلی، چت سازمانی، پاسخگویی یکپارچه به مشتریان در واتساپ، اینستاگرام، تلگرام، بله، روبیکا، ایمیل و ارسال پیامک را در یک بستر امن می‌خواهند.',
      true, true, false,
      15, 40, 590000, 5900000, 590000, 5900000,
      3, 3, 0, null, 5, null,
      v_basic_display, v_basic_modules, v_basic_features, v_basic_quotas
    );
  end if;

  -- پیام‌رسان سازمانی پیشرفته
  if exists (select 1 from public.saas_plans where lower(code) = 'cloud_messaging_pro') then
    update public.saas_plans
    set title = 'پیام‌رسان سازمانی پیشرفته',
        short_description = 'مرکز کامل ارتباطات، تلفن اینترنتی VoIP، سرنخ‌ها، فعالیت‌ها، کمپین، اتوماسیون و هوش مصنوعی + ۱ پیج اینستاگرام',
        description = 'شامل تمام امکانات پیام‌رسان سازمانی پایه به همراه تلفن اینترنتی تحت وب (VoIP)، سرنخ‌های بازاریابی، مدیریت فعالیت‌ها، اتصال کارمندان و تامین‌کنندگان به بات‌ها، کمپین‌های تبلیغاتی، اتوماسیون گردش‌کار و ایجنت‌های هوش مصنوعی.',
        is_active = true,
        is_public = true,
        is_demo_default = false,
        trial_days = 15,
        sort_order = 50,
        price_monthly = 850000,
        price_yearly = 8500000,
        price_per_user_monthly = 850000,
        price_per_user_yearly = 8500000,
        minimum_users = 3,
        included_users = 3,
        extra_user_price = 0,
        storage_gb = 15,
        highlight_tag = null,
        display_features = v_pro_display,
        enabled_modules = v_pro_modules,
        enabled_features = v_pro_features,
        included_quotas = v_pro_quotas,
        updated_at = now()
    where lower(code) = 'cloud_messaging_pro';
  else
    insert into public.saas_plans (
      code, title, short_description, description, is_active, is_public, is_demo_default,
      trial_days, sort_order, price_monthly, price_yearly, price_per_user_monthly, price_per_user_yearly,
      minimum_users, included_users, extra_user_price, max_users, storage_gb, highlight_tag,
      display_features, enabled_modules, enabled_features, included_quotas
    ) values (
      'cloud_messaging_pro',
      'پیام‌رسان سازمانی پیشرفته',
      'مرکز کامل ارتباطات، تلفن اینترنتی VoIP، سرنخ‌ها، فعالیت‌ها، کمپین، اتوماسیون و هوش مصنوعی + ۱ پیج اینستاگرام',
      'شامل تمام امکانات پیام‌رسان سازمانی پایه به همراه تلفن اینترنتی تحت وب (VoIP)، سرنخ‌های بازاریابی، مدیریت فعالیت‌ها، اتصال کارمندان و تامین‌کنندگان به بات‌ها، کمپین‌های تبلیغاتی، اتوماسیون گردش‌کار و ایجنت‌های هوش مصنوعی.',
      true, true, false,
      15, 50, 850000, 8500000, 850000, 8500000,
      3, 3, 0, null, 15, null,
      v_pro_display, v_pro_modules, v_pro_features, v_pro_quotas
    );
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Welcome credits for the new paid messaging plans
-- ----------------------------------------------------------------------------
create or replace function public.grant_saas_consumption_welcome_credit(
  p_org_id uuid,
  p_gift_kind text,
  p_plan_code text default null::text
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_ai numeric:=0; v_sms numeric:=0; previous_ai numeric:=0; previous_sms numeric:=0; sms_balance numeric;
begin
 if p_org_id is null or coalesce(p_gift_kind,'') not in ('demo','first_paid_plan') then return jsonb_build_object('success',false); end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org_id::text,585));
 select ai_amount_irt,sms_amount_irt into previous_ai,previous_sms from public.saas_consumption_credit_gifts where org_id=p_org_id and gift_kind=p_gift_kind;
 previous_ai:=coalesce(previous_ai,0); previous_sms:=coalesce(previous_sms,0);
 if p_gift_kind='demo' then
   v_ai:=greatest(0,100000-previous_ai); v_sms:=greatest(0,100000-previous_sms);
 else
   if found then return jsonb_build_object('success',true,'already_granted',true); end if;
   case lower(coalesce(p_plan_code,''))
     when 'cloud_messaging_basic' then v_ai:=0; v_sms:=100000;
     when 'cloud_messaging_pro' then v_ai:=150000; v_sms:=150000;
     when 'cloud_starter' then v_ai:=120000; v_sms:=120000;
     when 'cloud_growth' then v_ai:=250000; v_sms:=250000;
     when 'cloud_enterprise' then v_ai:=500000; v_sms:=500000;
     else return jsonb_build_object('success',false,'reason','not_paid_plan');
   end case;
   select coalesce(sum(ai_amount_irt),0),coalesce(sum(sms_amount_irt),0) into previous_ai,previous_sms from public.saas_consumption_credit_gifts where org_id=p_org_id;
   v_ai:=greatest(0,v_ai-previous_ai); v_sms:=greatest(0,v_sms-previous_sms);
   previous_ai:=0; previous_sms:=0;
 end if;
 if v_ai=0 and v_sms=0 then return jsonb_build_object('success',true,'already_granted',true); end if;
 insert into public.org_ai_wallets(org_id,status) values(p_org_id,'active') on conflict(org_id) do nothing;
 insert into public.org_sms_wallets(org_id,status) values(p_org_id,'active') on conflict(org_id) do nothing;
 update public.org_ai_wallets set included_quota_irt=included_quota_irt+v_ai,updated_at=now() where org_id=p_org_id;
 update public.org_sms_wallets set included_quota_irt=included_quota_irt+v_sms,updated_at=now() where org_id=p_org_id returning balance_irt into sms_balance;
 insert into public.saas_consumption_credit_gifts(org_id,gift_kind,ai_amount_irt,sms_amount_irt) values(p_org_id,p_gift_kind,previous_ai+v_ai,previous_sms+v_sms)
 on conflict(org_id,gift_kind) do update set ai_amount_irt=excluded.ai_amount_irt,sms_amount_irt=excluded.sms_amount_irt;
 if v_sms>0 then insert into public.org_sms_wallet_transactions(org_id,kind,amount_irt,balance_after_irt,description,metadata) values(p_org_id,'gift',v_sms,sms_balance,'هدیه اعتبار پیامک',jsonb_build_object('gift_kind',p_gift_kind)); end if;
 if v_ai>0 then insert into public.org_ai_credit_grants(org_id,amount_irt,reason,metadata) values(p_org_id,v_ai,'هدیه اعتبار هوش مصنوعی',jsonb_build_object('gift_kind',p_gift_kind)); end if;
 return jsonb_build_object('success',true,'ai_amount_irt',v_ai,'sms_amount_irt',v_sms);
end;
$$;

create or replace function public.trg_grant_saas_consumption_welcome_credit()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.is_demo then perform public.grant_saas_consumption_welcome_credit(new.org_id,'demo',new.plan_code); end if;
  if not new.is_demo and lower(coalesce(new.plan_code,'')) in ('cloud_messaging_basic','cloud_messaging_pro','cloud_starter','cloud_growth','cloud_enterprise') then
    perform public.grant_saas_consumption_welcome_credit(new.org_id,'first_paid_plan',new.plan_code);
  end if;
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. Extend saas_account_overview_payload with live workflow/bot/webhook quotas
-- ----------------------------------------------------------------------------
create or replace function public.saas_account_overview_payload(p_org_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  settings_row public.saas_org_settings%rowtype;
  plan_row public.saas_plans%rowtype;
  enabled_modules jsonb; enabled_features jsonb; quotas jsonb; plan_quotas jsonb := '{}'::jsonb;
  member_count integer; ai_wallet jsonb; billing_wallet jsonb; instagram_count integer;
  active_workflows_count integer := 0; bot_connections_count integer := 0; webhooks_count integer := 0;
  is_saas_admin_org boolean := false; history_rows jsonb; billable_users integer; monthly_total numeric;
begin
  select * into settings_row from public.saas_org_settings where org_id = p_org_id;
  if settings_row.org_id is null then return jsonb_build_object('is_saas_org', false); end if;
  is_saas_admin_org := public.org_is_saas_admin(p_org_id);
  select * into plan_row from public.saas_plans where lower(code) = lower(coalesce(settings_row.plan_code, '')) limit 1;
  plan_quotas := coalesce(plan_row.included_quotas, '{}'::jsonb);
  select coalesce(jsonb_object_agg(code, enabled), '{}'::jsonb) into enabled_modules from (
    select key as code, lower(value #>> '{}') in ('true','1','yes','on') as enabled from jsonb_each(coalesce(plan_row.enabled_modules, '{}'::jsonb))
    union all select entitlement_code, state = 'enabled' from public.saas_org_entitlements where org_id = p_org_id and item_kind = 'module' and state <> 'expired' and (expires_at is null or expires_at > now())
  ) source;
  enabled_modules := enabled_modules || coalesce(settings_row.module_overrides, '{}'::jsonb);
  select coalesce(jsonb_object_agg(code, enabled), '{}'::jsonb) into enabled_features from (
    select key as code, lower(value #>> '{}') in ('true','1','yes','on') as enabled from jsonb_each(coalesce(plan_row.enabled_features, '{}'::jsonb))
    union all select entitlement_code, state = 'enabled' from public.saas_org_entitlements where org_id = p_org_id and item_kind = 'feature' and state <> 'expired' and (expires_at is null or expires_at > now())
  ) source;
  enabled_features := enabled_features || coalesce(settings_row.feature_overrides, '{}'::jsonb);
  select coalesce(jsonb_object_agg(entitlement_code, total), '{}'::jsonb) into quotas from (
    select entitlement_code, sum(case when state = 'enabled' then quantity else 0 end) as total from public.saas_org_entitlements where org_id = p_org_id and item_kind = 'quota' and state <> 'expired' and (expires_at is null or expires_at > now()) group by entitlement_code
  ) source;
  select count(*) into member_count from public.user_organization_memberships where org_id = p_org_id and is_active;
  billable_users := public.saas_billable_user_count(p_org_id);
  monthly_total := public.saas_plan_monthly_total(plan_row.code, p_org_id);
  select to_jsonb(wallet) into ai_wallet from public.org_ai_wallets wallet where wallet.org_id = p_org_id;
  select to_jsonb(wallet) into billing_wallet from public.org_billing_wallets wallet where wallet.org_id = p_org_id;
  select count(*) into instagram_count from public.instagram_accounts where org_id = p_org_id and is_active;
  select count(*) into active_workflows_count from public.workflows where org_id = p_org_id and is_active = true;
  select count(*) into bot_connections_count from public.integration_settings where org_id = p_org_id and is_active = true and connection_type in ('telegram_bot', 'bale_bot', 'rubika_bot');
  select count(*) into webhooks_count from public.org_webhooks where org_id = p_org_id and is_active = true;
  select coalesce(jsonb_agg(row_data order by created_at desc), '[]'::jsonb) into history_rows from (
    select jsonb_build_object('kind','order','title','خرید حساب','status',status,'amount_irt',total_irt,'created_at',created_at) row_data, created_at from public.saas_orders where org_id=p_org_id
    union all select jsonb_build_object('kind','demo','title','دریافت نسخه دمو','status','completed','amount_irt',0,'created_at',issued_at), issued_at from public.saas_demo_issuance where org_id=p_org_id
    union all select jsonb_build_object('kind','admin_adjustment','title',title,'status',status,'amount_irt',amount_irt,'created_at',created_at,'metadata',metadata), created_at from public.saas_account_admin_history where org_id=p_org_id
    union all select jsonb_build_object('kind','wallet','title',coalesce(description,'تغییر کیف پول'),'status','completed','amount_irt',amount_irt,'created_at',created_at), created_at from public.org_billing_wallet_transactions where org_id=p_org_id
  ) history;
  return jsonb_build_object(
    'is_saas_org', true,
    'organization', jsonb_build_object('name',(select name from public.organizations where id=p_org_id),'status',settings_row.status,'is_demo',settings_row.is_demo,'trial_ends_at',settings_row.trial_ends_at,'billing_readonly',settings_row.billing_readonly),
    'plan', jsonb_build_object('code',plan_row.code,'title',plan_row.title,'description',plan_row.description,'short_description',plan_row.short_description,'display_features',plan_row.display_features,'enabled_modules',plan_row.enabled_modules,'enabled_features',plan_row.enabled_features,'price_monthly',coalesce(plan_row.price_per_user_monthly,plan_row.price_monthly),'price_per_user_monthly',coalesce(plan_row.price_per_user_monthly,plan_row.price_monthly),'included_users',coalesce(plan_row.minimum_users,3),'minimum_users',coalesce(plan_row.minimum_users,3),'max_users',plan_row.max_users,'storage_gb',plan_row.storage_gb,'included_quotas',plan_row.included_quotas),
    'access', jsonb_build_object('modules',enabled_modules,'features',enabled_features,'full_access',is_saas_admin_org),
    'management', jsonb_build_object('plan_code',settings_row.plan_code,'module_overrides',settings_row.module_overrides,'feature_overrides',settings_row.feature_overrides,'quota_adjustments',quotas),
    'quotas', jsonb_build_object(
      'users_used',member_count,
      'users_included',greatest(coalesce(plan_row.minimum_users,3),coalesce((select max(quantity)::integer from public.saas_recurring_subscriptions where org_id=p_org_id and item_kind='plan' and status in ('active','grace')),0)),
      'users_extra',coalesce((quotas->>'users')::numeric,0),
      'users_billable',billable_users,
      'monthly_total_irt',monthly_total,
      'storage_gb',case when is_saas_admin_org then null else coalesce(plan_row.storage_gb,0)+coalesce((quotas->>'storage_gb')::numeric,0) end,
      'scheduled_runs',coalesce((plan_quotas->>'scheduled_runs')::numeric,0)+coalesce((quotas->>'scheduled_runs')::numeric,0),
      'active_workflows_used',active_workflows_count,
      'active_workflows',coalesce((plan_quotas->>'active_workflows')::numeric,0)+coalesce((quotas->>'active_workflows')::numeric,0),
      'bot_connections_used',bot_connections_count,
      'bot_connections',coalesce((plan_quotas->>'bot_connections')::numeric,0)+coalesce((quotas->>'bot_connections')::numeric,0),
      'webhooks_used',webhooks_count,
      'webhooks',coalesce((plan_quotas->>'webhooks')::numeric,0)+coalesce((quotas->>'webhooks')::numeric,0),
      'sms_credit',coalesce((quotas->>'sms_credit')::numeric,0),
      'instagram_accounts_used',instagram_count,
      'instagram_accounts',(public.instagram_connection_capacity(p_org_id)->'total')
    ),
    'ai_wallet',coalesce(ai_wallet,'{}'::jsonb),'billing_wallet',coalesce(billing_wallet,'{}'::jsonb),
    'subscription_invoices',case when is_saas_admin_org then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(invoice) order by invoice.due_at asc) from (select id,status,total_irt,due_at,grace_ends_at,paid_at,created_at from public.saas_subscription_invoices where org_id=p_org_id order by created_at desc limit 20) invoice),'[]'::jsonb) end,
    'history',history_rows
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 8. Seed missing SaaS catalog add-ons without overwriting admin-edited prices
-- ----------------------------------------------------------------------------
insert into public.saas_catalog_items
  (code, title, description, item_kind, entitlement_code, quantity, price_irt,
   billing_cycle, is_active, is_public, sort_order, metadata)
values
  ('quota:storage_gb_10', '۱۰ گیگابایت فضای اضافه', 'افزودن ۱۰ گیگابایت فضای ذخیره‌سازی ماهانه به سازمان', 'quota', 'storage_gb', 10, 250000, 'monthly', true, true, 170, '{}'::jsonb),
  ('quota:bot_connections', 'اتصال بات اضافه', 'افزودن یک اتصال بات پیام‌رسان (تلگرام، بله یا روبیکا)', 'quota', 'bot_connections', 1, 190000, 'monthly', true, true, 175, '{}'::jsonb),
  ('quota:active_workflows', 'گردش‌کار فعال اضافه (۵ عدد)', 'افزایش سقف گردش‌کارهای فعال به میزان ۵ عدد', 'quota', 'active_workflows', 5, 290000, 'monthly', true, true, 180, '{}'::jsonb),
  ('quota:scheduled_runs', 'زمان‌بندی خودکار اضافه (۵ عدد)', 'افزایش سقف زمان‌بندی‌های خودکار به میزان ۵ عدد', 'quota', 'scheduled_runs', 5, 190000, 'monthly', true, true, 185, '{}'::jsonb),
  ('bundle:voip_webphone', 'تلفن اینترنتی (VoIP)', 'تماس زنده تحت وب (WebPhone) و گزارش‌های تماس', 'bundle', 'bundle:voip_webphone', 1, 490000, 'monthly', true, true, 190,
    jsonb_build_object('included_items', jsonb_build_array(
      jsonb_build_object('item_kind', 'feature', 'entitlement_code', 'voip_webphone', 'quantity', 1),
      jsonb_build_object('item_kind', 'module', 'entitlement_code', 'voip_call_reports', 'quantity', 1)
    ))),
  ('bundle:site_builder', 'سایت‌ساز و کارت ویزیت دیجیتال', 'وب‌سایت اختصاصی سازمان، فروشگاه و رزرواسیون آنلاین', 'bundle', 'bundle:site_builder', 1, 690000, 'monthly', true, true, 195,
    jsonb_build_object('included_items', jsonb_build_array(
      jsonb_build_object('item_kind', 'feature', 'entitlement_code', 'site_builder', 'quantity', 1),
      jsonb_build_object('item_kind', 'feature', 'entitlement_code', 'site_store', 'quantity', 1),
      jsonb_build_object('item_kind', 'feature', 'entitlement_code', 'site_booking', 'quantity', 1)
    ))),
  ('bundle:customer_club_portal', 'باشگاه و پنل مشتریان', 'باشگاه وفاداری مشتریان و پنل اختصاصی تیکت و سوابق مشتری', 'bundle', 'bundle:customer_club_portal', 1, 750000, 'monthly', true, true, 200,
    jsonb_build_object('included_items', jsonb_build_array(
      jsonb_build_object('item_kind', 'feature', 'entitlement_code', 'customer_club', 'quantity', 1),
      jsonb_build_object('item_kind', 'feature', 'entitlement_code', 'customer_portal', 'quantity', 1)
    ))),
  ('bundle:content_calendar', 'تقویم محتوایی و بانک ایده‌ها', 'برنامه‌ریزی انتشار محتوا به همراه بانک ایده‌ها و اتصال به فعالیت‌ها', 'bundle', 'bundle:content_calendar', 1, 450000, 'monthly', true, true, 205,
    jsonb_build_object('included_items', jsonb_build_array(
      jsonb_build_object('item_kind', 'feature', 'entitlement_code', 'content_calendar', 'quantity', 1),
      jsonb_build_object('item_kind', 'module', 'entitlement_code', 'content_calendars', 'quantity', 1),
      jsonb_build_object('item_kind', 'module', 'entitlement_code', 'content_calendar_ideas', 'quantity', 1)
    ))),
  ('bundle:data_migration_hub', 'هاب مهاجرت از نرم‌افزارهای ایرانی', 'انتقال هدایت‌شده اطلاعات از محک، سپیدار، هلو، باران، حسابفا و فایل‌های دیتابیس', 'bundle', 'bundle:data_migration_hub', 1, 490000, 'one_time', true, true, 210,
    jsonb_build_object('included_items', jsonb_build_array(
      jsonb_build_object('item_kind', 'feature', 'entitlement_code', 'data_migration_hub', 'quantity', 1)
    )))
on conflict (code) do nothing;

-- ----------------------------------------------------------------------------
-- 9. Reassign site_builder (Enterprise + add-on), mobile_android_app (Growth+),
--    and set clean non-repeating display_features on Starter/Growth/Enterprise
-- ----------------------------------------------------------------------------
-- Site Builder belongs to Enterprise (and full demo); also purchasable via bundle:site_builder add-on.
update public.saas_plans
set enabled_features = coalesce(enabled_features, '{}'::jsonb)
      || '{"site_builder":false,"site_store":false,"site_booking":false}'::jsonb,
    updated_at = now()
where lower(coalesce(code, '')) in ('cloud_starter', 'cloud_growth', 'cloud_messaging_basic', 'cloud_messaging_pro');

update public.saas_plans
set enabled_features = coalesce(enabled_features, '{}'::jsonb)
      || '{"site_builder":true,"site_store":true,"site_booking":true}'::jsonb,
    updated_at = now()
where lower(coalesce(code, '')) in ('cloud_enterprise', 'public_demo_full')
   or coalesce(is_demo_default, false) = true;

-- Android App belongs to Growth and above (plus Messaging Basic/Pro and full demo).
update public.saas_plans
set enabled_features = coalesce(enabled_features, '{}'::jsonb)
      || '{"mobile_android_app":false}'::jsonb,
    updated_at = now()
where lower(coalesce(code, '')) = 'cloud_starter';

update public.saas_plans
set enabled_features = coalesce(enabled_features, '{}'::jsonb)
      || '{"mobile_android_app":true}'::jsonb,
    updated_at = now()
where lower(coalesce(code, '')) in ('cloud_growth', 'cloud_enterprise', 'public_demo_full')
   or coalesce(is_demo_default, false) = true;

-- Non-repeating progressive display_features for CRM plan cards (6 featured each).
update public.saas_plans
set display_features = jsonb_build_array(
      jsonb_build_object('text', 'مشتریان، سرنخ‌ها و بازاریابی', 'featured', true),
      jsonb_build_object('text', 'فاکتور فروش، برگشت از فروش، فاکتور خرید و هزینه‌ها', 'featured', true),
      jsonb_build_object('text', 'کالاها و خدمات، انبارها و مدیریت اموال', 'featured', true),
      jsonb_build_object('text', 'پروژه‌ها، فعالیت‌ها و فرآیندهای چندردیفه', 'featured', true),
      jsonb_build_object('text', 'چت داخلی، چارت سازمانی و اعلان لحظه‌ای', 'featured', true),
      jsonb_build_object('text', 'گفتگو با هوش مصنوعی (چت متنی)', 'featured', true),
      jsonb_build_object('text', 'وب‌فرم‌ها و ایمیل سازمانی', 'featured', false),
      jsonb_build_object('text', 'هاب مهاجرت و ورود اطلاعات از نرم‌افزارهای ایرانی', 'featured', false),
      jsonb_build_object('text', 'تا ۵۰ گردش‌کار فعال و ۵ زمان‌بندی خودکار', 'featured', false)
    ),
    updated_at = now()
where lower(coalesce(code, '')) = 'cloud_starter';

update public.saas_plans
set display_features = jsonb_build_array(
      jsonb_build_object('text', 'همه امکانات پلن پایه، به‌علاوه:', 'featured', true),
      jsonb_build_object('text', 'الگوها و اجرای فرآیند، اتوماسیون و اهداف', 'featured', true),
      jsonb_build_object('text', 'منابع انسانی پایه (کارکنان، تردد، مرخصی و ارزیابی شخصیت)', 'featured', true),
      jsonb_build_object('text', 'صندوق اینستاگرام (۱ پیج)، واتساپ، بات‌ها و تلفن VoIP', 'featured', true),
      jsonb_build_object('text', 'اپلیکیشن موبایل اندروید با اعلان آنی', 'featured', true),
      jsonb_build_object('text', 'هوش مصنوعی پیشرفته (دانش سازمانی، اسناد، صدا، تصویر و ویدئو)', 'featured', true),
      jsonb_build_object('text', 'قفسه‌ها، تردد و حواله انبار، پکیج کالا و لیست قیمت‌ها', 'featured', false),
      jsonb_build_object('text', 'عملیات نقد و بانک و گردش حساب عملیاتی', 'featured', false),
      jsonb_build_object('text', 'کمپین‌های تبلیغاتی، نظرسنجی و گزارش پیامک و تماس', 'featured', false),
      jsonb_build_object('text', 'اتصال به وردپرس و ووکامرس', 'featured', false),
      jsonb_build_object('text', 'گزارش‌ساز پیشرفته و نمای نقشه', 'featured', false),
      jsonb_build_object('text', 'محاسبه پورسانت پیشرفته و حقوق مبتنی بر عملکرد (KPI)', 'featured', false),
      jsonb_build_object('text', 'بات هوشمند همکار و ایجنت‌های خودکار پس‌زمینه', 'featured', false),
      jsonb_build_object('text', 'تا ۱۵۰ گردش‌کار فعال و ۱۰ زمان‌بندی خودکار', 'featured', false)
    ),
    updated_at = now()
where lower(coalesce(code, '')) = 'cloud_growth';

update public.saas_plans
set display_features = jsonb_build_array(
      jsonb_build_object('text', 'همه امکانات پلن رشد، به‌علاوه:', 'featured', true),
      jsonb_build_object('text', 'حسابداری کامل دوطرفه، چک، تهاتر و سامانه مودیان', 'featured', true),
      jsonb_build_object('text', 'حقوق و دستمزد، قراردادها، اضافه‌کاری، مأموریت و استخدام', 'featured', true),
      jsonb_build_object('text', 'سایت‌ساز اختصاصی، فروشگاه آنلاین و رزرواسیون وب‌سایت', 'featured', true),
      jsonb_build_object('text', 'اتصال به هوش مصنوعی خارجی (ChatGPT، Gemini و Claude با MCP)', 'featured', true),
      jsonb_build_object('text', 'تقویم محتوایی و بانک ایده‌های محتوایی', 'featured', true),
      jsonb_build_object('text', 'نامه‌ها و مکاتبات (دبیرخانه)، فرم‌های تحویل و فرمول‌های محاسباتی', 'featured', false),
      jsonb_build_object('text', 'صندوق نقدی، حساب‌های بانکی، تنخواه، مراکز هزینه و سال مالی', 'featured', false),
      jsonb_build_object('text', 'قوانین حسابداری خودکار، سود و زیان، ترازنامه و بستن سال مالی', 'featured', false),
      jsonb_build_object('text', 'برنامه کاری، مساعده و درخواست پاداش و جریمه', 'featured', false),
      jsonb_build_object('text', 'دسترسی API و وب‌هوک‌های سازمانی', 'featured', false),
      jsonb_build_object('text', 'تا ۵۰۰ گردش‌کار فعال و ۳۰ زمان‌بندی خودکار', 'featured', false)
    ),
    updated_at = now()
where lower(coalesce(code, '')) = 'cloud_enterprise';

-- ----------------------------------------------------------------------------
-- 10. Expose included_quotas from get_public_plans() for the full matrix
-- ----------------------------------------------------------------------------
create or replace function public.get_public_plans()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id,
    'code', code,
    'title', title,
    'short_description', short_description,
    'price_monthly', coalesce(price_per_user_monthly, price_monthly),
    'price_yearly', coalesce(price_per_user_yearly, price_yearly),
    'included_users', coalesce(minimum_users, 3),
    'minimum_users', coalesce(minimum_users, 3),
    'extra_user_price', 0,
    'max_users', max_users,
    'storage_gb', storage_gb,
    'highlight_tag', highlight_tag,
    'display_features', display_features,
    'enabled_modules', coalesce(enabled_modules, '{}'::jsonb),
    'enabled_features', coalesce(enabled_features, '{}'::jsonb),
    'included_quotas', coalesce(included_quotas, '{}'::jsonb),
    'custom_price_label', custom_price_label,
    'trial_days', trial_days
  ) order by sort_order asc), '[]'::jsonb)
  from public.saas_plans
  where is_active = true and is_public = true;
$$;

grant execute on function public.get_public_plans() to anon, authenticated;

notify pgrst, 'reload schema';
commit;
