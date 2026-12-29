-- =====================================================
-- KalamApp - Phase 689: Accounting Closing/Opening Accounts,
-- Data Migration Hub Feature & Job History Table
-- =====================================================
begin;

-- 1) Register data_migration_hub in saas_offering_keys() while preserving every existing key.
create or replace function public.saas_offering_keys() returns jsonb
language sql immutable
set search_path to 'public'
as $$
 select '{"features":["ai_chat","ai_knowledge","ai_knowledge_limited","ai_document_analysis","ai_web_search","ai_voice_input","ai_voice_output","ai_image_generation","ai_video_generation","ai_deep_reasoning","ai_legal_assistant","ai_voip_auto_reply","ai_staff_bot","ai_background_agents","mcp_access","taxpayer_system","internal_realtime_notifications","organization_email","managed_organization_email","webhooks","mbti_ai_analysis","support_tickets","customer_club","customer_portal","api_access","wordpress_connection","advanced_reports","map_view","multi_lane_processes","content_calendar","billboard_status_management","white_label","custom_domain","own_payment_gateway","online_invoice_payment","online_catalog","retail_sales_invoice","reservations","qr_scan","instagram_inbox","campaign_sms","campaign_email","campaign_bot_group","campaign_bot_private","campaign_instagram_post","campaign_voice_call","voip_webphone","mobile_android_app","saas_account_billing","ai_credit_topup","sms_credit_topup","extra_users_purchase","business_model_canvas","telegram_bot","bale_bot","rubika_bot","internal_chat","organization_chart","advanced_commission","performance_payroll_kpi","goals","ai_agent:lead_orchestrator","ai_agent:sales_leads","ai_agent:purchase_supply","ai_agent:customer_response","ai_agent:hr_manager","ai_agent:reservation","ai_agent:project_process","ai_agent:instagrammer","ai_agent:system_guide","whatsapp_inbox","site_builder","site_store","site_booking","data_migration_hub"],"modules":["customers","marketing_leads","invoices","sales_return_invoices","personas","billboard_status_changes","price_lists","billboards","purchase_return_invoices","suppliers","purchase_invoices","expense_documents","assets","products","warehouses","shelves","stock_transfers","product_bundles","production_boms","production_orders","production_group_orders","projects","tasks","content_calendars","process_templates","process_runs","goals","reservations","reservation_resources","mbti_assessments","employees","job_descriptions","employee_bonus_requests","employee_penalty_requests","attendance_logs","work_schedules","leave_requests","overtime_requests","mission_requests","employee_advances","payroll_slips","employee_contracts","recruitment_applicants","chart_of_accounts","journal_entries","cash_boxes","bank_accounts","petty_funds","cheques","barters","cash_bank_operations","accounting_event_rules","cost_centers","fiscal_years","secretariat_documents","advertising_campaigns","web_forms","surveys","calculation_formulas","delivery_forms","automation_execution_reports","sms_delivery_reports","voip_call_reports","counterparty_bot_groups","instructions","email_delivery_reports","instagram_conversations","instagram_comments","instagram_interaction_events","advertising_campaign_tools","advertising_campaign_responses","chat_groups","organization_chart"],"moduleParents":{"sales_return_invoices":"invoices","purchase_return_invoices":"purchase_invoices","personas":"marketing_leads","billboard_status_changes":"billboards","production_group_orders":"production_orders","advertising_campaign_tools":"advertising_campaigns","advertising_campaign_responses":"advertising_campaigns","mbti_assessments":"employees"},"moduleFeatures":{"reservations":"reservations","reservation_resources":"reservations","email_delivery_reports":"organization_email","instagram_conversations":"instagram_inbox","instagram_interaction_events":"instagram_inbox","instagram_comments":"instagram_inbox"}}'::jsonb;
$$;

-- Enable data_migration_hub on Starter, Growth, Enterprise, and Full Demo (only when key is absent).
update public.saas_plans
set enabled_features = coalesce(enabled_features, '{}'::jsonb) || jsonb_build_object('data_migration_hub', true),
    updated_at = now()
where (lower(coalesce(code, '')) in ('cloud_starter', 'cloud_growth', 'cloud_enterprise', 'public_demo_full') or coalesce(is_demo_default, false) = true)
  and not (coalesce(enabled_features, '{}'::jsonb) ? 'data_migration_hub');

-- Idempotently append Persian display_features bullet for pricing cards.
update public.saas_plans p
set display_features = coalesce(
      case when jsonb_typeof(p.display_features) = 'array' then p.display_features else '[]'::jsonb end,
      '[]'::jsonb
    ) || jsonb_build_array(jsonb_build_object('text', 'هاب مهاجرت و ورود اطلاعات از نرم‌افزارهای ایرانی', 'featured', false)),
    updated_at = now()
where (lower(coalesce(p.code, '')) in ('cloud_starter', 'cloud_growth', 'cloud_enterprise', 'public_demo_full') or coalesce(p.is_demo_default, false) = true)
  and not exists (
    select 1
    from jsonb_array_elements(case when jsonb_typeof(p.display_features) = 'array' then p.display_features else '[]'::jsonb end) elem
    where coalesce(case when jsonb_typeof(elem) = 'string' then elem #>> '{}' else elem ->> 'text' end, '') = 'هاب مهاجرت و ورود اطلاعات از نرم‌افزارهای ایرانی'
  );

-- 2) Seed closing/opening chart of accounts per organization (idempotent, never overwrites existing).
do $$
declare
  v_org_id uuid;
  v_parent_id uuid;
  r record;
begin
  for v_org_id in select id from public.organizations loop
    for r in
      select * from (values
        ('3202'::text, 'خلاصه سود و زیان'::text, 'equity'::text, 'detail'::text, 'credit'::text, '320'::text, true),
        ('9'::text, 'حساب‌های بستن و تراز دوره'::text, 'equity'::text, 'group'::text, 'none'::text, null::text, false),
        ('99'::text, 'بستن و افتتاح سال مالی'::text, 'equity'::text, 'general'::text, 'none'::text, '9'::text, false),
        ('990'::text, 'حساب‌های تراز اختتامیه و افتتاحیه'::text, 'equity'::text, 'subsidiary'::text, 'none'::text, '99'::text, false),
        ('9901'::text, 'تراز اختتامیه'::text, 'equity'::text, 'detail'::text, 'none'::text, '990'::text, true),
        ('9902'::text, 'تراز افتتاحیه'::text, 'equity'::text, 'detail'::text, 'none'::text, '990'::text, true)
      ) as seed(code, name, account_type, account_level, nature, parent_code, is_leaf)
    loop
      v_parent_id := null;
      if r.parent_code is not null then
        select id into v_parent_id
        from public.chart_of_accounts
        where org_id = v_org_id and code = r.parent_code
        limit 1;
      end if;

      insert into public.chart_of_accounts (
        org_id, code, name, account_type, account_level, nature,
        parent_id, is_leaf, is_system, is_active
      )
      values (
        v_org_id, r.code, r.name, r.account_type, r.account_level, r.nature,
        v_parent_id, r.is_leaf, true, true
      )
      on conflict (org_id, code) do nothing;
    end loop;

    -- Backfill parent_id links for newly seeded closing hierarchy if needed.
    update public.chart_of_accounts c
    set parent_id = p.id,
        updated_at = now()
    from (values
      ('3202'::text, '320'::text),
      ('99'::text, '9'::text),
      ('990'::text, '99'::text),
      ('9901'::text, '990'::text),
      ('9902'::text, '990'::text)
    ) as links(code, parent_code)
    join public.chart_of_accounts p
      on p.org_id = v_org_id and p.code = links.parent_code
    where c.org_id = v_org_id
      and c.code = links.code
      and c.parent_id is null;
  end loop;
end $$;

-- Fill ONLY missing default accounting mappings for employer insurance payable, P&L summary, retained earnings, closing/opening.
do $$
declare
  v_org_id uuid;
  v_settings_id uuid;
  v_settings jsonb;
  v_existing jsonb;
  v_seed jsonb;
begin
  for v_org_id in select id from public.organizations loop
    select id, coalesce(settings, '{}'::jsonb)
    into v_settings_id, v_settings
    from public.integration_settings
    where org_id = v_org_id and connection_type = 'module_settings'
    limit 1;
    v_settings := coalesce(v_settings, '{}'::jsonb);

    select coalesce(jsonb_object_agg(seed.setting_key, coa.id::text), '{}'::jsonb)
    into v_seed
    from (values
      ('default_employer_insurance_payable_id'::text, '2123'::text),
      ('default_retained_earnings_id'::text, '3201'::text),
      ('default_profit_loss_summary_id'::text, '3202'::text),
      ('default_closing_balance_id'::text, '9901'::text),
      ('default_opening_balance_id'::text, '9902'::text)
    ) as seed(setting_key, code)
    join public.chart_of_accounts coa
      on coa.org_id = v_org_id and coa.code = seed.code;

    if v_seed <> '{}'::jsonb then
      v_existing := coalesce(v_settings #> '{modules,accounting,defaults}', '{}'::jsonb);
      v_settings := jsonb_set(v_settings, '{modules}', coalesce(v_settings->'modules', '{}'::jsonb), true);
      v_settings := jsonb_set(v_settings, '{modules,accounting}', coalesce(v_settings #> '{modules,accounting}', '{}'::jsonb), true);
      v_settings := jsonb_set(v_settings, '{modules,accounting,defaults}', v_seed || v_existing, true);

      insert into public.integration_settings (id, org_id, connection_type, provider, is_active, settings)
      values (coalesce(v_settings_id, gen_random_uuid()), v_org_id, 'module_settings', 'core', true, v_settings)
      on conflict (org_id, connection_type) do update
        set settings = excluded.settings, provider = excluded.provider, is_active = true;
    end if;
  end loop;
end $$;

-- 3) Create data_migration_jobs table with payload size bounds, strict RLS, and retention cleanup.
create table if not exists public.data_migration_jobs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade default public.current_org_id(),
  source_software text not null,
  source_format text not null,
  target_module text not null,
  file_name text,
  file_size_bytes bigint not null default 0 check (file_size_bytes >= 0),
  total_rows integer not null default 0 check (total_rows >= 0),
  processed_rows integer not null default 0 check (processed_rows >= 0),
  inserted_rows integer not null default 0 check (inserted_rows >= 0),
  updated_rows integer not null default 0 check (updated_rows >= 0),
  skipped_rows integer not null default 0 check (skipped_rows >= 0),
  failed_rows integer not null default 0 check (failed_rows >= 0),
  status text not null default 'running' check (status in ('pending','running','completed','partial','failed','canceled')),
  duplicate_strategy text not null default 'skip' check (duplicate_strategy in ('skip','overwrite','merge')),
  currency_conversion text not null default 'none' check (currency_conversion in ('none','irr_to_irt','irt_to_irr')),
  error_samples jsonb not null default '[]'::jsonb check (octet_length(error_samples::text) <= 65536),
  summary jsonb not null default '{}'::jsonb check (octet_length(summary::text) <= 32768),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_data_migration_jobs_org_created
  on public.data_migration_jobs(org_id, created_at desc);

create index if not exists idx_data_migration_jobs_org_source_module
  on public.data_migration_jobs(org_id, source_software, target_module, created_at desc);

alter table public.data_migration_jobs enable row level security;
revoke all on public.data_migration_jobs from anon, authenticated;
grant select, insert, update, delete on public.data_migration_jobs to authenticated, service_role;

drop policy if exists p_data_migration_jobs_org_all on public.data_migration_jobs;
create policy p_data_migration_jobs_org_all
on public.data_migration_jobs
for all to authenticated
using (org_id = public.current_org_id())
with check (org_id = public.current_org_id());

drop trigger if exists trg_data_migration_jobs_updated_at on public.data_migration_jobs;
create trigger trg_data_migration_jobs_updated_at
before update on public.data_migration_jobs
for each row execute function public.set_updated_at();

-- Batched retention cleanup for migration job history (fail-safe and scalable for SaaS).
create or replace function public.cleanup_old_data_migration_jobs(
  p_retention_days integer default 180,
  p_batch_limit integer default 500
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer := 0;
  v_cutoff timestamptz := now() - make_interval(days => greatest(30, coalesce(p_retention_days, 180)));
  v_limit integer := greatest(1, least(5000, coalesce(p_batch_limit, 500)));
begin
  with to_delete as (
    select id
    from public.data_migration_jobs
    where created_at < v_cutoff
      and status in ('completed', 'partial', 'failed', 'canceled')
    order by created_at asc
    limit v_limit
  )
  delete from public.data_migration_jobs j
  using to_delete d
  where j.id = d.id;

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.cleanup_old_data_migration_jobs(integer, integer) from public, anon, authenticated;
grant execute on function public.cleanup_old_data_migration_jobs(integer, integer) to service_role;

do $$
begin
  if exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'cron' and c.relname = 'job'
  ) then
    perform cron.unschedule(jobid)
    from cron.job
    where jobname = 'cleanup_old_data_migration_jobs_daily';

    perform cron.schedule(
      'cleanup_old_data_migration_jobs_daily',
      '30 3 * * *',
      $cron$select public.cleanup_old_data_migration_jobs(180, 500);$cron$
    );
  end if;
exception
  when others then
    -- Ignore if pg_cron permissions are unavailable in local/test databases.
    null;
end $$;

commit;
