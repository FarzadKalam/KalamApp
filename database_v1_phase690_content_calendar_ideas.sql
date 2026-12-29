-- =====================================================
-- KalamApp - Phase 690: Content Calendar Ideas Bank
-- Submodule of content_calendars with full module lifecycle,
-- strict per-org RLS, workflow/audit triggers & SaaS catalog sync.
-- =====================================================
begin;

create table if not exists public.content_calendar_ideas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade default public.current_org_id(),
  system_code text,
  content_calendar_id uuid not null references public.content_calendars(id) on delete cascade,
  name text not null,
  status text not null default 'raw' check (status in ('raw', 'reviewing', 'approved', 'scheduled', 'published', 'archived')),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  content_type text default 'post',
  platform jsonb not null default '[]'::jsonb,
  category text,
  target_date date,
  hook text,
  description text,
  reference_url text,
  related_task_id uuid references public.tasks(id) on delete set null,
  tags jsonb not null default '[]'::jsonb,
  assignee_id uuid references public.profiles(id) on delete set null,
  assignee_role_id uuid references public.org_roles(id) on delete set null,
  assignee_type text check (assignee_type in ('user', 'role')),
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_content_calendar_ideas_org_calendar
  on public.content_calendar_ideas(org_id, content_calendar_id, updated_at desc, id desc);

create index if not exists idx_content_calendar_ideas_org_status
  on public.content_calendar_ideas(org_id, status, updated_at desc);

create index if not exists idx_content_calendar_ideas_org_task
  on public.content_calendar_ideas(org_id, related_task_id)
  where related_task_id is not null;

create index if not exists idx_content_calendar_ideas_assignee
  on public.content_calendar_ideas(assignee_id, assignee_role_id);

-- Validate parent content_calendar belongs to same org and content_calendar feature is active.
drop trigger if exists trg_content_calendar_ideas_validate_calendar on public.content_calendar_ideas;
create trigger trg_content_calendar_ideas_validate_calendar
before insert or update of content_calendar_id on public.content_calendar_ideas
for each row execute function public.validate_content_calendar_link();

drop trigger if exists trg_content_calendar_ideas_updated_at on public.content_calendar_ideas;
create trigger trg_content_calendar_ideas_updated_at
before update on public.content_calendar_ideas
for each row execute function public.set_updated_at();

drop trigger if exists workflow_event_queue_row on public.content_calendar_ideas;
create trigger workflow_event_queue_row
after insert or update on public.content_calendar_ideas
for each row execute function public.enqueue_workflow_event_from_row();

drop trigger if exists trg_kalam_record_audit_fields_before on public.content_calendar_ideas;
create trigger trg_kalam_record_audit_fields_before
before insert or update on public.content_calendar_ideas
for each row execute function public.kalam_record_audit_fields_before();

drop trigger if exists trg_kalam_record_activity_after on public.content_calendar_ideas;
create trigger trg_kalam_record_activity_after
after insert or update or delete on public.content_calendar_ideas
for each row execute function public.kalam_record_activity_after();

alter table public.content_calendar_ideas enable row level security;

drop policy if exists content_calendar_ideas_org_select on public.content_calendar_ideas;
create policy content_calendar_ideas_org_select on public.content_calendar_ideas
for select to authenticated
using (
  org_id = public.current_org_id()
  and public.current_user_can_access_content_calendar()
  and public.current_user_has_role_permission_entry('content_calendar_ideas', 'view', null, true)
);

drop policy if exists content_calendar_ideas_org_insert on public.content_calendar_ideas;
create policy content_calendar_ideas_org_insert on public.content_calendar_ideas
for insert to authenticated
with check (
  org_id = public.current_org_id()
  and public.current_user_can_access_content_calendar()
  and public.current_user_has_role_permission_entry('content_calendar_ideas', 'create', null, true)
);

drop policy if exists content_calendar_ideas_org_update on public.content_calendar_ideas;
create policy content_calendar_ideas_org_update on public.content_calendar_ideas
for update to authenticated
using (
  org_id = public.current_org_id()
  and public.current_user_can_access_content_calendar()
  and public.current_user_has_role_permission_entry('content_calendar_ideas', 'edit', null, true)
)
with check (
  org_id = public.current_org_id()
  and public.current_user_can_access_content_calendar()
  and public.current_user_has_role_permission_entry('content_calendar_ideas', 'edit', null, true)
);

drop policy if exists content_calendar_ideas_org_delete on public.content_calendar_ideas;
create policy content_calendar_ideas_org_delete on public.content_calendar_ideas
for delete to authenticated
using (
  org_id = public.current_org_id()
  and public.current_user_can_access_content_calendar()
  and public.current_user_has_role_permission_entry('content_calendar_ideas', 'delete', null, true)
);

revoke all on public.content_calendar_ideas from anon;
grant select, insert, update, delete on public.content_calendar_ideas to authenticated, service_role;

-- Sync saas_offering_keys() on a single line: add content_calendar_ideas module + parent inheritance.
create or replace function public.saas_offering_keys() returns jsonb
language sql immutable
set search_path to 'public'
as $$
 select '{"features":["ai_chat","ai_knowledge","ai_knowledge_limited","ai_document_analysis","ai_web_search","ai_voice_input","ai_voice_output","ai_image_generation","ai_video_generation","ai_deep_reasoning","ai_legal_assistant","ai_voip_auto_reply","ai_staff_bot","ai_background_agents","mcp_access","taxpayer_system","internal_realtime_notifications","organization_email","managed_organization_email","webhooks","mbti_ai_analysis","support_tickets","customer_club","customer_portal","api_access","wordpress_connection","advanced_reports","map_view","multi_lane_processes","content_calendar","billboard_status_management","white_label","custom_domain","own_payment_gateway","online_invoice_payment","online_catalog","retail_sales_invoice","reservations","qr_scan","instagram_inbox","campaign_sms","campaign_email","campaign_bot_group","campaign_bot_private","campaign_instagram_post","campaign_voice_call","voip_webphone","mobile_android_app","saas_account_billing","ai_credit_topup","sms_credit_topup","extra_users_purchase","business_model_canvas","telegram_bot","bale_bot","rubika_bot","internal_chat","organization_chart","advanced_commission","performance_payroll_kpi","goals","ai_agent:lead_orchestrator","ai_agent:sales_leads","ai_agent:purchase_supply","ai_agent:customer_response","ai_agent:hr_manager","ai_agent:reservation","ai_agent:project_process","ai_agent:instagrammer","ai_agent:system_guide","whatsapp_inbox","site_builder","site_store","site_booking","data_migration_hub"],"modules":["customers","marketing_leads","invoices","sales_return_invoices","personas","billboard_status_changes","price_lists","billboards","purchase_return_invoices","suppliers","purchase_invoices","expense_documents","assets","products","warehouses","shelves","stock_transfers","product_bundles","production_boms","production_orders","production_group_orders","projects","tasks","content_calendars","content_calendar_ideas","process_templates","process_runs","goals","reservations","reservation_resources","mbti_assessments","employees","job_descriptions","employee_bonus_requests","employee_penalty_requests","attendance_logs","work_schedules","leave_requests","overtime_requests","mission_requests","employee_advances","payroll_slips","employee_contracts","recruitment_applicants","chart_of_accounts","journal_entries","cash_boxes","bank_accounts","petty_funds","cheques","barters","cash_bank_operations","accounting_event_rules","cost_centers","fiscal_years","secretariat_documents","advertising_campaigns","web_forms","surveys","calculation_formulas","delivery_forms","automation_execution_reports","sms_delivery_reports","voip_call_reports","counterparty_bot_groups","instructions","email_delivery_reports","instagram_conversations","instagram_comments","instagram_interaction_events","advertising_campaign_tools","advertising_campaign_responses","chat_groups","organization_chart"],"moduleParents":{"sales_return_invoices":"invoices","purchase_return_invoices":"purchase_invoices","personas":"marketing_leads","billboard_status_changes":"billboards","production_group_orders":"production_orders","advertising_campaign_tools":"advertising_campaigns","advertising_campaign_responses":"advertising_campaigns","mbti_assessments":"employees","content_calendar_ideas":"content_calendars"},"moduleFeatures":{"reservations":"reservations","reservation_resources":"reservations","email_delivery_reports":"organization_email","instagram_conversations":"instagram_inbox","instagram_interaction_events":"instagram_inbox","instagram_comments":"instagram_inbox"}}'::jsonb;
$$;

-- Grant explicit permissions on content_calendar_ideas to SaaS admin roles.
update public.org_roles role_row
set permissions = jsonb_set(
  coalesce(role_row.permissions, '{}'::jsonb),
  '{content_calendar_ideas}',
  coalesce(role_row.permissions -> 'content_calendar_ideas', '{}'::jsonb)
    || '{"view":true,"create":true,"edit":true,"delete":true}'::jsonb,
  true
)
where lower(coalesce(role_row.permissions -> '__saas_admin' ->> 'view', 'false')) = 'true'
   or lower(coalesce(role_row.permissions -> '__saas_admin' ->> 'edit', 'false')) = 'true';

notify pgrst, 'reload schema';
commit;
