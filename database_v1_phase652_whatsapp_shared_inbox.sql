begin;
set local lock_timeout = '3s';

create table if not exists public.whatsapp_inbox_connections (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  session_name text not null unique check (session_name ~ '^[a-zA-Z0-9_-]{1,80}$'),
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.whatsapp_inbox_connections enable row level security;
revoke all on public.whatsapp_inbox_connections from anon, authenticated;
grant select, insert, update on public.whatsapp_inbox_connections to service_role;

alter table public.counterparty_bot_direct_threads drop constraint if exists chk_counterparty_bot_direct_threads_channel_type,
  add constraint chk_counterparty_bot_direct_threads_channel_type check (channel_type in ('telegram','bale','rubika','whatsapp')) not valid;
alter table public.counterparty_bot_direct_messages drop constraint if exists chk_counterparty_bot_direct_messages_channel_type,
  add constraint chk_counterparty_bot_direct_messages_channel_type check (channel_type in ('telegram','bale','rubika','whatsapp')) not valid;
alter table public.bot_chat_identity_bindings drop constraint if exists chk_bot_chat_identity_bindings_channel_type,
  add constraint chk_bot_chat_identity_bindings_channel_type check (channel_type in ('telegram','bale','rubika','whatsapp')) not valid;

create unique index if not exists uq_whatsapp_direct_provider_message
  on public.counterparty_bot_direct_messages (org_id, direct_thread_id, provider_message_id)
  where channel_type = 'whatsapp' and provider_message_id is not null;

create or replace function public.kalam_bot_direct_inbox_acl(
  p_thread public.counterparty_bot_direct_threads, p_permissions jsonb
) returns boolean language plpgsql stable security definer set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_role uuid;
  v_users uuid[];
  v_roles uuid[];
begin
  if p_thread.id is null or v_user is null or p_thread.org_id is distinct from public.current_org_id()
    or coalesce(jsonb_typeof(p_permissions), '') <> 'object' then return false; end if;
  if p_thread.channel_type = 'whatsapp' and (
    not public.org_has_plan_feature(p_thread.org_id, 'whatsapp_inbox', false)
    or p_permissions #> '{fields,use_whatsapp}' = 'false'::jsonb
  ) then return false; end if;
  select m.role_id into v_role from public.user_organization_memberships m
    where m.org_id = p_thread.org_id and m.user_id = v_user and m.is_active limit 1;
  if not found then return false; end if;
  v_users := public.kalam_jsonb_uuid_array(p_thread.metadata -> 'allowed_user_ids')
    || public.kalam_jsonb_uuid_array(p_thread.metadata -> 'allowed_profile_ids')
    || public.kalam_jsonb_uuid_array(p_thread.metadata -> 'user_ids');
  v_roles := public.kalam_jsonb_uuid_array(p_thread.metadata -> 'allowed_role_ids')
    || public.kalam_jsonb_uuid_array(p_thread.metadata -> 'role_ids');
  return coalesce(p_thread.created_by = v_user or p_thread.profile_id = v_user, false)
    or coalesce(v_user = any(v_users), false)
    or coalesce(v_role = any(v_roles), false)
    or (p_thread.created_by is null and p_thread.profile_id is null
      and cardinality(v_users) = 0 and cardinality(v_roles) = 0);
end;
$$;


create or replace function public.kalam_can_manage_whatsapp_connection()
returns boolean language sql stable security definer set search_path = public
as $$
  select coalesce((
    select (m.is_owner or m.software_role in ('super_admin','admin') or (
      r.id is not null and r.permissions #> '{__settings_tabs,edit}' is distinct from 'false'::jsonb
      and (
        (r.permissions #> '{__settings_tabs,view}' = 'true'::jsonb
          and r.permissions #> '{__settings_tabs,edit}' = 'true'::jsonb
          and r.permissions #> '{__settings_tabs,fields,connections}' is distinct from 'false'::jsonb)
        or r.permissions #> '{__saas_admin,edit}' = 'true'::jsonb
      )
    ))
    from public.user_organization_memberships m
    left join public.org_roles r on r.id = m.role_id and r.org_id = m.org_id
    where m.user_id = auth.uid() and m.org_id = public.current_org_id() and m.is_active
    limit 1
  ), false) and public.current_org_has_plan_feature('whatsapp_inbox', false);
$$;
revoke all on function public.kalam_can_manage_whatsapp_connection() from public, anon;
grant execute on function public.kalam_can_manage_whatsapp_connection() to authenticated;

create or replace function public.kalam_ingest_whatsapp_message(
  p_session text, p_chat text, p_provider_id text, p_direction text, p_name text,
  p_content text, p_kind text, p_at timestamptz, p_payload jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_org uuid;
  v_thread public.counterparty_bot_direct_threads;
  v_message public.counterparty_bot_direct_messages;
begin
  select org_id into v_org from public.whatsapp_inbox_connections where session_name = p_session and enabled;
  if v_org is null or not public.org_has_plan_feature(v_org, 'whatsapp_inbox', false) then return null; end if;
  if p_chat !~ '^[0-9]{5,30}@(c[.]us|s[.]whatsapp[.]net|lid)$' or nullif(p_provider_id, '') is null then return null; end if;
  insert into public.counterparty_bot_direct_threads (org_id, channel_type, chat_id, display_name, phone_number, metadata)
  values (
    v_org, 'whatsapp', p_chat, nullif(p_name, ''),
    case when p_chat !~ '@lid$' then '+' || split_part(p_chat, '@', 1) end, '{"direct_chat_verified":true}'::jsonb
  ) on conflict (org_id, channel_type, chat_id) do nothing;
  select * into v_thread from public.counterparty_bot_direct_threads
    where org_id = v_org and channel_type = 'whatsapp' and chat_id = p_chat;
  if v_thread.inbox_blocked_at is not null then return null; end if;
  insert into public.counterparty_bot_direct_messages (
    org_id, direct_thread_id, channel_type, chat_id, binding_id, target_module_id, target_record_id,
    customer_id, supplier_id, employee_id, profile_id, direction, message_type, provider_message_id,
    content_text, payload, created_at, created_by
  ) values (
    v_org, v_thread.id, 'whatsapp', p_chat, v_thread.binding_id, v_thread.target_module_id, v_thread.target_record_id,
    v_thread.customer_id, v_thread.supplier_id, v_thread.employee_id, v_thread.profile_id, p_direction, p_kind, p_provider_id,
    nullif(p_content, ''), coalesce(p_payload, '{}'::jsonb) - 'created_by_user', p_at,
    case when p_direction = 'outbound' then public.kalam_try_uuid(p_payload ->> 'created_by_user') end
  )
  on conflict (org_id, direct_thread_id, provider_message_id)
    where channel_type = 'whatsapp' and provider_message_id is not null do nothing
  returning * into v_message;
  if v_message.id is null then
    select * into v_message from public.counterparty_bot_direct_messages
      where org_id = v_org and direct_thread_id = v_thread.id and provider_message_id = p_provider_id;
    if p_direction = 'outbound' and p_payload ? 'created_by_user' then
      update public.counterparty_bot_direct_messages
      set payload = payload || (p_payload - 'created_by_user'),
          created_by = coalesce(created_by, public.kalam_try_uuid(p_payload ->> 'created_by_user'))
      where id = v_message.id and org_id = v_org
      returning * into v_message;
    end if;
  end if;
  return to_jsonb(v_message);
end;
$$;
revoke all on function public.kalam_ingest_whatsapp_message(text,text,text,text,text,text,text,timestamptz,jsonb) from public, anon, authenticated;
grant execute on function public.kalam_ingest_whatsapp_message(text,text,text,text,text,text,text,timestamptz,jsonb) to service_role;

create or replace function public.kalam_bind_whatsapp_contact(p_chat text, p_module text, p_record uuid, p_access jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_org uuid := public.current_org_id();
  v_thread public.counterparty_bot_direct_threads;
  v_binding uuid;
  v_name text;
  v_role_permissions jsonb;
begin
  select * into v_thread from public.counterparty_bot_direct_threads
    where org_id = v_org and channel_type = 'whatsapp' and chat_id = p_chat for update;
  if not found or not public.kalam_can_access_bot_direct_thread(v_thread.id, v_org) then
    raise exception 'گفتگو در دسترس نیست.' using errcode = '42501';
  end if;
  select r.permissions into v_role_permissions from public.user_organization_memberships m
    left join public.org_roles r on r.id = m.role_id and r.org_id = m.org_id
    where m.user_id = auth.uid() and m.org_id = v_org and m.is_active limit 1;
  if v_role_permissions #> '{__communications,edit}' = 'false'::jsonb
    or v_role_permissions #> '{__communications,fields,manage_whatsapp_contacts}' = 'false'::jsonb then
    raise exception 'مجوز اتصال مخاطب واتساپ ندارید.' using errcode = '42501';
  end if;
  if p_module not in ('customers', 'suppliers', 'employees')
    or not public.kalam_can_view_related_communication_target(p_module, p_record, v_org) then
    raise exception 'مخاطب در دسترس نیست.' using errcode = '42501';
  end if;
  if p_module = 'customers' then
    select coalesce(nullif(full_name,''), nullif(business_name,''), system_code) into v_name from public.customers where id = p_record and org_id = v_org;
  elsif p_module = 'suppliers' then
    select coalesce(nullif(business_name,''), nullif(concat_ws(' ', first_name,last_name),''), system_code) into v_name from public.suppliers where id = p_record and org_id = v_org;
  else
    select coalesce(nullif(full_name,''), nullif(concat_ws(' ', first_name,last_name),''), system_code) into v_name from public.employees where id = p_record and org_id = v_org;
  end if;
  if not found then raise exception 'مخاطب پیدا نشد.' using errcode = 'P0002'; end if;
  insert into public.bot_chat_identity_bindings (org_id,channel_type,chat_id,target_module_id,target_record_id,display_name,phone_number)
  values (v_org,'whatsapp',p_chat,p_module,p_record,v_name,v_thread.phone_number)
  on conflict (org_id,channel_type,chat_id) do update
    set target_module_id = excluded.target_module_id, target_record_id = excluded.target_record_id, display_name = excluded.display_name
  returning id into v_binding;
  update public.counterparty_bot_direct_threads
    set binding_id = v_binding, target_module_id = p_module, target_record_id = p_record,
        customer_id = case when p_module = 'customers' then p_record end,
        supplier_id = case when p_module = 'suppliers' then p_record end,
        employee_id = case when p_module = 'employees' then p_record end,
        metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
          'allowed_user_ids', to_jsonb(public.kalam_jsonb_uuid_array(p_access -> 'allowed_user_ids')),
          'allowed_role_ids', to_jsonb(public.kalam_jsonb_uuid_array(p_access -> 'allowed_role_ids'))
        )
    where id = v_thread.id and org_id = v_org;
  return jsonb_build_object('display_name', v_name);
end;
$$;
revoke all on function public.kalam_bind_whatsapp_contact(text,text,uuid,jsonb) from public, anon;
grant execute on function public.kalam_bind_whatsapp_contact(text,text,uuid,jsonb) to authenticated;

drop policy if exists whatsapp_threads_no_direct_insert on public.counterparty_bot_direct_threads;
create policy whatsapp_threads_no_direct_insert on public.counterparty_bot_direct_threads as restrictive
for insert to authenticated with check (org_id = public.current_org_id() and channel_type <> 'whatsapp');
drop policy if exists whatsapp_threads_no_direct_update on public.counterparty_bot_direct_threads;
create policy whatsapp_threads_no_direct_update on public.counterparty_bot_direct_threads as restrictive
for update to authenticated using (org_id = public.current_org_id() and channel_type <> 'whatsapp')
with check (org_id = public.current_org_id() and channel_type <> 'whatsapp');
drop policy if exists whatsapp_messages_no_direct_insert on public.counterparty_bot_direct_messages;
create policy whatsapp_messages_no_direct_insert on public.counterparty_bot_direct_messages as restrictive
for insert to authenticated with check (org_id = public.current_org_id() and channel_type <> 'whatsapp');
drop policy if exists whatsapp_messages_no_direct_update on public.counterparty_bot_direct_messages;
create policy whatsapp_messages_no_direct_update on public.counterparty_bot_direct_messages as restrictive
for update to authenticated using (org_id = public.current_org_id() and channel_type <> 'whatsapp')
with check (org_id = public.current_org_id() and channel_type <> 'whatsapp');
drop policy if exists whatsapp_messages_no_direct_delete on public.counterparty_bot_direct_messages;
create policy whatsapp_messages_no_direct_delete on public.counterparty_bot_direct_messages as restrictive
for delete to authenticated using (org_id = public.current_org_id() and channel_type <> 'whatsapp');
drop policy if exists whatsapp_bindings_no_direct_insert on public.bot_chat_identity_bindings;
create policy whatsapp_bindings_no_direct_insert on public.bot_chat_identity_bindings as restrictive
for insert to authenticated with check (org_id = public.current_org_id() and channel_type <> 'whatsapp');
drop policy if exists whatsapp_bindings_no_direct_update on public.bot_chat_identity_bindings;
create policy whatsapp_bindings_no_direct_update on public.bot_chat_identity_bindings as restrictive
for update to authenticated using (org_id = public.current_org_id() and channel_type <> 'whatsapp')
with check (org_id = public.current_org_id() and channel_type <> 'whatsapp');
drop policy if exists whatsapp_bindings_no_direct_delete on public.bot_chat_identity_bindings;
create policy whatsapp_bindings_no_direct_delete on public.bot_chat_identity_bindings as restrictive
for delete to authenticated using (org_id = public.current_org_id() and channel_type <> 'whatsapp');
drop policy if exists whatsapp_bindings_respect_thread_access on public.bot_chat_identity_bindings;
create policy whatsapp_bindings_respect_thread_access on public.bot_chat_identity_bindings as restrictive
for select to authenticated using (org_id = public.current_org_id() and (
  channel_type <> 'whatsapp' or exists (
    select 1 from public.counterparty_bot_direct_threads t
    where t.org_id = bot_chat_identity_bindings.org_id and t.channel_type = 'whatsapp'
      and t.chat_id = bot_chat_identity_bindings.chat_id
    )
));

create or replace function public.saas_offering_keys()
returns jsonb language sql immutable set search_path = public
as $$
 select '{"features":["ai_chat","ai_knowledge","ai_knowledge_limited","ai_document_analysis","ai_web_search","ai_voice_input","ai_voice_output","ai_image_generation","ai_video_generation","ai_deep_reasoning","ai_legal_assistant","ai_voip_auto_reply","ai_staff_bot","ai_background_agents","mcp_access","taxpayer_system","internal_realtime_notifications","organization_email","managed_organization_email","webhooks","mbti_ai_analysis","support_tickets","customer_club","customer_portal","api_access","wordpress_connection","advanced_reports","map_view","multi_lane_processes","content_calendar","billboard_status_management","white_label","custom_domain","own_payment_gateway","online_invoice_payment","online_catalog","retail_sales_invoice","reservations","qr_scan","instagram_inbox","campaign_sms","campaign_email","campaign_bot_group","campaign_bot_private","campaign_instagram_post","campaign_voice_call","voip_webphone","saas_account_billing","ai_credit_topup","sms_credit_topup","extra_users_purchase","business_model_canvas","telegram_bot","bale_bot","rubika_bot","internal_chat","organization_chart","advanced_commission","performance_payroll_kpi","goals","ai_agent:lead_orchestrator","ai_agent:sales_leads","ai_agent:purchase_supply","ai_agent:customer_response","ai_agent:hr_manager","ai_agent:reservation","ai_agent:project_process","ai_agent:instagrammer","ai_agent:system_guide","whatsapp_inbox"],"modules":["customers","marketing_leads","invoices","sales_return_invoices","personas","billboard_status_changes","price_lists","billboards","purchase_return_invoices","suppliers","purchase_invoices","expense_documents","assets","products","warehouses","shelves","stock_transfers","product_bundles","production_boms","production_orders","production_group_orders","projects","tasks","content_calendars","process_templates","process_runs","goals","reservations","reservation_resources","mbti_assessments","employees","job_descriptions","employee_bonus_requests","employee_penalty_requests","attendance_logs","work_schedules","leave_requests","overtime_requests","mission_requests","employee_advances","payroll_slips","employee_contracts","recruitment_applicants","chart_of_accounts","journal_entries","cash_boxes","bank_accounts","petty_funds","cheques","barters","cash_bank_operations","accounting_event_rules","cost_centers","fiscal_years","secretariat_documents","advertising_campaigns","web_forms","surveys","calculation_formulas","delivery_forms","automation_execution_reports","sms_delivery_reports","voip_call_reports","counterparty_bot_groups","instructions","email_delivery_reports","instagram_conversations","instagram_comments","instagram_interaction_events","advertising_campaign_tools","advertising_campaign_responses","chat_groups","organization_chart"],"moduleParents":{"sales_return_invoices":"invoices","purchase_return_invoices":"purchase_invoices","personas":"marketing_leads","billboard_status_changes":"billboards","production_group_orders":"production_orders","advertising_campaign_tools":"advertising_campaigns","advertising_campaign_responses":"advertising_campaigns","mbti_assessments":"employees"},"moduleFeatures":{"reservations":"reservations","reservation_resources":"reservations","email_delivery_reports":"organization_email","instagram_conversations":"instagram_inbox","instagram_interaction_events":"instagram_inbox","instagram_comments":"instagram_inbox"}}'::jsonb;
$$;

update public.saas_plans
 set enabled_features = jsonb_set(coalesce(enabled_features, '{}'::jsonb), '{whatsapp_inbox}', 'true'::jsonb)
 where lower(code) in ('cloud_growth','cloud_enterprise') and not coalesce(enabled_features, '{}'::jsonb) ? 'whatsapp_inbox';

insert into public.saas_catalog_items (code,title,description,item_kind,entitlement_code,price_irt,is_active,is_public,billing_cycle)
values ('whatsapp-inbox-monthly','صندوق واتساپ','اتصال یک شمارهٔ واتساپ به صندوق سازمان برای یک ماه','feature','whatsapp_inbox',390000,true,true,'monthly')
on conflict (code) do nothing;
commit;
