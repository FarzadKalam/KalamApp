begin;

-- ============================================================================
-- Phase 691: Operational Account Turnover (گردش حساب عملیاتی مخاطبین)
-- Unified multi-role contact ledger view powered by the exact same linked-entity
-- graph and financial history rules as _get_operational_financial_history.
-- ============================================================================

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
    -- 1. Opening balances: customers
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

    -- 2. Opening balances: suppliers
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

    -- 3. Opening balances: employees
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

    -- 4. Sales invoices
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

    -- 5. Purchase invoices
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

    -- 6. Payroll slips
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

    -- 7. Expense documents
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

    -- 8. Barters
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

    -- 9. Cash / Bank operations (including linked to invoices/expenses/payroll/advances)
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

    -- 10. Legacy JSONB payments not yet mirrored into cash_bank_operations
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

    -- 11. Legacy employee advance payments not mirrored in cash_bank_operations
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

create or replace view public.operational_account_turnovers as
select * from public._operational_account_turnovers_rows();

revoke all on public.operational_account_turnovers from public, anon;
grant select on public.operational_account_turnovers to authenticated, service_role;

-- Sync saas_offering_keys() on a single line: add operational_account_turnovers module + parent inheritance.
create or replace function public.saas_offering_keys() returns jsonb
language sql immutable
set search_path to 'public'
as $$
 select '{"features":["ai_chat","ai_knowledge","ai_knowledge_limited","ai_document_analysis","ai_web_search","ai_voice_input","ai_voice_output","ai_image_generation","ai_video_generation","ai_deep_reasoning","ai_legal_assistant","ai_voip_auto_reply","ai_staff_bot","ai_background_agents","mcp_access","taxpayer_system","internal_realtime_notifications","organization_email","managed_organization_email","webhooks","mbti_ai_analysis","support_tickets","customer_club","customer_portal","api_access","wordpress_connection","advanced_reports","map_view","multi_lane_processes","content_calendar","billboard_status_management","white_label","custom_domain","own_payment_gateway","online_invoice_payment","online_catalog","retail_sales_invoice","reservations","qr_scan","instagram_inbox","campaign_sms","campaign_email","campaign_bot_group","campaign_bot_private","campaign_instagram_post","campaign_voice_call","voip_webphone","mobile_android_app","saas_account_billing","ai_credit_topup","sms_credit_topup","extra_users_purchase","business_model_canvas","telegram_bot","bale_bot","rubika_bot","internal_chat","organization_chart","advanced_commission","performance_payroll_kpi","goals","ai_agent:lead_orchestrator","ai_agent:sales_leads","ai_agent:purchase_supply","ai_agent:customer_response","ai_agent:hr_manager","ai_agent:reservation","ai_agent:project_process","ai_agent:instagrammer","ai_agent:system_guide","whatsapp_inbox","site_builder","site_store","site_booking","data_migration_hub"],"modules":["customers","marketing_leads","invoices","sales_return_invoices","personas","billboard_status_changes","price_lists","billboards","purchase_return_invoices","suppliers","purchase_invoices","expense_documents","assets","products","warehouses","shelves","stock_transfers","product_bundles","production_boms","production_orders","production_group_orders","projects","tasks","content_calendars","content_calendar_ideas","process_templates","process_runs","goals","reservations","reservation_resources","mbti_assessments","employees","job_descriptions","employee_bonus_requests","employee_penalty_requests","attendance_logs","work_schedules","leave_requests","overtime_requests","mission_requests","employee_advances","payroll_slips","employee_contracts","recruitment_applicants","chart_of_accounts","journal_entries","cash_boxes","bank_accounts","petty_funds","cheques","barters","cash_bank_operations","operational_account_turnovers","accounting_event_rules","cost_centers","fiscal_years","secretariat_documents","advertising_campaigns","web_forms","surveys","calculation_formulas","delivery_forms","automation_execution_reports","sms_delivery_reports","voip_call_reports","counterparty_bot_groups","instructions","email_delivery_reports","instagram_conversations","instagram_comments","instagram_interaction_events","advertising_campaign_tools","advertising_campaign_responses","chat_groups","organization_chart"],"moduleParents":{"sales_return_invoices":"invoices","purchase_return_invoices":"purchase_invoices","personas":"marketing_leads","billboard_status_changes":"billboards","production_group_orders":"production_orders","advertising_campaign_tools":"advertising_campaigns","advertising_campaign_responses":"advertising_campaigns","mbti_assessments":"employees","content_calendar_ideas":"content_calendars","operational_account_turnovers":"cash_bank_operations"},"moduleFeatures":{"reservations":"reservations","reservation_resources":"reservations","email_delivery_reports":"organization_email","instagram_conversations":"instagram_inbox","instagram_interaction_events":"instagram_inbox","instagram_comments":"instagram_inbox"}}'::jsonb;
$$;

-- Grant explicit view permission on operational_account_turnovers to SaaS admin roles.
update public.org_roles role_row
set permissions = jsonb_set(
  coalesce(role_row.permissions, '{}'::jsonb),
  '{operational_account_turnovers}',
  coalesce(role_row.permissions -> 'operational_account_turnovers', '{}'::jsonb)
    || '{"view":true,"create":false,"edit":false,"delete":false}'::jsonb,
  true
)
where lower(coalesce(role_row.permissions -> '__saas_admin' ->> 'view', 'false')) = 'true'
   or lower(coalesce(role_row.permissions -> '__saas_admin' ->> 'edit', 'false')) = 'true';

notify pgrst, 'reload schema';
commit;
