-- Phase 672: Kalametaze Classifieds online payment & CRM sync bridge.
-- Adds 'classifieds_ad' purpose to payment_transactions, 'classifieds_bridge'
-- connection type to integration_settings, and a partial unique idempotency
-- index on invoices.legacy_invoice_number for classifieds transactions.

begin;

do $$
begin
  alter table public.payment_transactions
    drop constraint if exists payment_transactions_purpose_check;

  alter table public.payment_transactions
    add constraint payment_transactions_purpose_check
    check (purpose in (
      'online_invoice',
      'online_account_card',
      'saas_renewal',
      'saas_account_order',
      'saas_billing_wallet_topup',
      'saas_subscription_invoice',
      'ai_topup',
      'sms_topup',
      'extra_user',
      'manual',
      'classifieds_ad'
    ));
end;
$$;

do $$
declare
  v_existing_check text;
begin
  select pg_get_expr(c.conbin, c.conrelid)
  into v_existing_check
  from pg_constraint c
  where c.conrelid = 'public.integration_settings'::regclass
    and c.conname = 'integration_settings_connection_type_check'
  limit 1;

  alter table public.integration_settings
    drop constraint if exists integration_settings_connection_type_check;

  if v_existing_check is not null and btrim(v_existing_check) <> '' then
    execute format(
      'alter table public.integration_settings add constraint integration_settings_connection_type_check check ((%s) or connection_type = %L)',
      v_existing_check,
      'classifieds_bridge'
    );
  else
    alter table public.integration_settings
      add constraint integration_settings_connection_type_check
      check (connection_type is null or btrim(connection_type) <> '');
  end if;
end;
$$;

create unique index if not exists idx_invoices_kt_classifieds_tx_uidx
  on public.invoices(org_id, legacy_invoice_number)
  where legacy_invoice_number is not null and legacy_invoice_number like 'KT-AD-TX-%';

commit;
