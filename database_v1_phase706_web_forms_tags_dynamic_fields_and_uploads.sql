-- =====================================================
-- KalamApp - Phase 706
-- Web forms:
--   1. Allow 'tags' field type in public.web_form_fields
--   2. Add survey_template_id, template_field_values, template_schema_snapshot
--      columns to all operational web-form target BASE TABLEs
--   3. Enrich get_public_web_form(text, text) with live_dynamic_options
--      and (only when visible) org-scoped live_tag_options
--   4. Update submit_public_web_form(text, jsonb, jsonb, text) for accurate
--      image/video/file classification and org-scoped tags + record_tags sync
--   5. Update submit_public_web_form(text, jsonb, jsonb, text, text) to save
--      dynamic/template fields for all target tables that have those columns
-- =====================================================

begin;

-- 1. Allow 'tags' in public.web_form_fields.field_type CHECK constraint
do $$
begin
  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public'
      and table_name = 'web_form_fields'
  ) then
    alter table public.web_form_fields
      drop constraint if exists chk_web_form_fields_type;

    alter table public.web_form_fields
      add constraint chk_web_form_fields_type
      check (
        field_type = any (
          array[
            'text'::text,
            'long_text'::text,
            'number'::text,
            'percentage'::text,
            'phone'::text,
            'date'::text,
            'time'::text,
            'datetime'::text,
            'image'::text,
            'file'::text,
            'multi_select'::text,
            'location'::text,
            'checkbox'::text,
            'select'::text,
            'relation'::text,
            'tags'::text
          ]
        )
      );
  end if;
end;
$$;

-- 2. Add dynamic web-form template columns to all operational target BASE TABLEs
do $$
declare
  v_table text;
  v_tables text[] := array[
    'products',
    'billboards',
    'billboard_status_changes',
    'product_bundles',
    'warehouses',
    'shelves',
    'stock_transfers',
    'secretariat_documents',
    'delivery_forms',
    'advertising_campaigns',
    'advertising_campaign_tools',
    'advertising_campaign_responses',
    'content_calendars',
    'content_calendar_ideas',
    'reservation_resources',
    'reservations',
    'production_boms',
    'production_orders',
    'production_group_orders',
    'customers',
    'suppliers',
    'invoices',
    'purchase_invoices',
    'sales_return_invoices',
    'purchase_return_invoices',
    'projects',
    'marketing_leads',
    'personas',
    'instructions',
    'process_templates',
    'process_runs',
    'tasks',
    'calculation_formulas',
    'profiles',
    'employees',
    'job_descriptions',
    'mbti_assessments',
    'attendance_logs',
    'work_schedules',
    'leave_requests',
    'overtime_requests',
    'mission_requests',
    'price_lists',
    'expense_documents',
    'assets',
    'employee_advances',
    'employee_bonus_requests',
    'employee_penalty_requests',
    'payroll_slips',
    'employee_contracts',
    'recruitment_applicants',
    'surveys',
    'counterparty_bot_groups',
    'instagram_conversations',
    'instagram_comments',
    'instagram_interaction_events',
    'voip_call_reports',
    'site_pages',
    'blog_posts',
    'catalog_products',
    'cms_pages',
    'cms_posts',
    'cms_categories',
    'cms_blog_posts',
    'cms_tutorial_posts',
    'cms_tutorial_series',
    'cms_tags',
    'cms_landing_pages'
  ];
  v_fk_name text;
  v_idx_name text;
begin
  foreach v_table in array v_tables loop
    if not exists (
      select 1
      from information_schema.tables t
      where t.table_schema = 'public'
        and t.table_type = 'BASE TABLE'
        and t.table_name = v_table
    ) then
      continue;
    end if;

    execute format(
      'alter table public.%I
         add column if not exists survey_template_id uuid,
         add column if not exists template_field_values jsonb not null default ''{}''::jsonb,
         add column if not exists template_schema_snapshot jsonb not null default ''{}''::jsonb',
      v_table
    );

    v_fk_name := left(v_table || '_survey_template_id_fkey', 63);
    if not exists (
      select 1
      from pg_constraint
      where conname = v_fk_name
        and conrelid = format('public.%I', v_table)::regclass
    ) then
      execute format(
        'alter table public.%I
           add constraint %I
           foreign key (survey_template_id)
           references public.web_forms(id)
           on delete set null',
        v_table,
        v_fk_name
      );
    end if;

    if exists (
      select 1
      from information_schema.columns c
      where c.table_schema = 'public'
        and c.table_name = v_table
        and c.column_name = 'org_id'
    ) then
      v_idx_name := left('idx_' || v_table || '_org_template', 63);
      execute format(
        'create index if not exists %I
           on public.%I (org_id, survey_template_id)
           where survey_template_id is not null',
        v_idx_name,
        v_table
      );
    end if;
  end loop;
end;
$$;

-- 3. Update get_public_web_form(text, text) — preserve Phase 612 membership guard
create or replace function public.get_public_web_form(
  p_slug text default 'inquiry'::text,
  p_hostname text default null::text
)
returns table(
  org_id uuid,
  form_id uuid,
  web_form jsonb,
  fields jsonb,
  company_settings jsonb,
  branding_settings jsonb,
  conditional_display jsonb
)
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_slug text := lower(trim(coalesce(p_slug, 'inquiry')));
  v_org_id uuid;
  v_company_settings jsonb := '{}'::jsonb;
  v_branding_settings jsonb := '{}'::jsonb;
begin
  select
    b.org_id,
    coalesce(b.company_settings, '{}'::jsonb),
    coalesce(b.branding_settings, '{}'::jsonb)
  into
    v_org_id,
    v_company_settings,
    v_branding_settings
  from public.get_public_branding(p_hostname) b
  limit 1;

  -- Anonymous visitors receive only what the sign-in screen needs.
  if (select wf.access_scope from public.web_forms wf
      where wf.org_id = v_org_id and wf.is_active and lower(wf.route_slug) = v_slug
      order by wf.updated_at desc nulls last, wf.created_at desc nulls last limit 1) = 'internal'
    and not exists (
      select 1 from public.user_organization_memberships m
      join public.organizations o on o.id = m.org_id and o.is_active
      where m.org_id = v_org_id and m.user_id = auth.uid() and m.is_active
    ) then
    if auth.uid() is not null then
      raise exception 'WEB_FORM_ORG_ACCESS_DENIED' using errcode = '42501';
    end if;
    return query
      select v_org_id, wf.id, jsonb_build_object('access_scope', 'internal'),
        '[]'::jsonb, '{}'::jsonb, '{}'::jsonb, '{"rules":[]}'::jsonb
      from public.web_forms wf
      where wf.org_id = v_org_id and wf.is_active and lower(wf.route_slug) = v_slug
      order by wf.updated_at desc nulls last, wf.created_at desc nulls last limit 1;
    return;
  end if;

  return query
  select
    v_org_id,
    wf.id,
    to_jsonb(wf.*),
    coalesce(
      (
        select jsonb_agg(
          jsonb_set(
            to_jsonb(wff.*),
            '{config}',
            coalesce(wff.config, '{}'::jsonb)
            || case
                 when nullif(trim(coalesce(wff.config->>'dynamic_options_category', '')), '') is not null
                   or (
                     wf.target_module_id = 'tasks'
                     and coalesce(nullif(trim(coalesce(wff.target_field_key, '')), ''), wff.field_key) = 'task_type'
                   )
                 then jsonb_build_object(
                   'live_dynamic_options',
                   coalesce(
                     (
                       select jsonb_agg(
                         jsonb_build_object('label', dopt.label, 'value', dopt.value)
                         order by dopt.display_order asc nulls last, dopt.label asc
                       )
                       from public.dynamic_options dopt
                       where dopt.org_id = v_org_id
                         and dopt.is_active = true
                         and dopt.category = coalesce(
                           nullif(trim(coalesce(wff.config->>'dynamic_options_category', '')), ''),
                           'task_type'
                         )
                     ),
                     '[]'::jsonb
                   )
                 )
                 else '{}'::jsonb
               end
            || case
                 when wff.field_type = 'tags' and coalesce(wff.is_hidden, false) = false
                 then jsonb_build_object(
                   'live_tag_options',
                   coalesce(
                     (
                       select jsonb_agg(
                         jsonb_build_object('id', t.id, 'title', t.title, 'color', t.color)
                         order by t.title asc
                       )
                       from public.tags t
                       where t.org_id = v_org_id
                     ),
                     '[]'::jsonb
                   )
                 )
                 else '{}'::jsonb
               end,
            true
          )
          order by wff.sort_order asc, wff.created_at asc
        )
        from public.web_form_fields wff
        where wff.web_form_id = wf.id
          and wff.is_active = true
      ),
      '[]'::jsonb
    ),
    v_company_settings,
    v_branding_settings,
    coalesce(
      (
        select i.settings #> array['modules', coalesce(wf.target_module_id, ''), 'conditionalDisplay']
        from public.integration_settings i
        where i.org_id = v_org_id
          and i.connection_type = 'module_settings'
          and i.is_active = true
        order by i.updated_at desc nulls last, i.created_at desc nulls last
        limit 1
      ),
      '{"rules":[]}'::jsonb
    )
  from public.web_forms wf
  where wf.org_id = v_org_id
    and wf.is_active = true
    and lower(wf.route_slug) = v_slug
  order by wf.updated_at desc nulls last, wf.created_at desc nulls last
  limit 1;
end;
$$;

revoke all on function public.get_public_web_form(text, text) from public;
grant execute on function public.get_public_web_form(text, text) to anon, authenticated, service_role;

-- 4. Update submit_public_web_form(text, jsonb, jsonb, text) — accurate media types + org-scoped tags
create or replace function public.submit_public_web_form(
  p_slug text,
  p_submission jsonb default '{}'::jsonb,
  p_meta jsonb default '{}'::jsonb,
  p_hostname text default null::text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $_$
declare
  v_slug text := lower(trim(coalesce(p_slug, '')));
  v_org_id uuid;
  v_form public.web_forms%rowtype;
  v_field record;
  v_submission jsonb := coalesce(p_submission, '{}'::jsonb);
  v_meta jsonb := coalesce(p_meta, '{}'::jsonb);
  v_defaults jsonb := '{}'::jsonb;
  v_record_payload jsonb := '{}'::jsonb;
  v_insert_payload jsonb := '{}'::jsonb;
  v_submission_record_payload jsonb := '{}'::jsonb;
  v_record_files jsonb := '[]'::jsonb;
  v_tag_ids uuid[] := '{}'::uuid[];
  v_validated_tags jsonb := '[]'::jsonb;
  v_field_value jsonb;
  v_target_record jsonb := '{}'::jsonb;
  v_existing_record jsonb := '{}'::jsonb;
  v_target_record_id uuid;
  v_existing_record_id uuid;
  v_submission_id uuid;
  v_generated_title text;
  v_duplicate_match_field text := '';
  v_duplicate_strategy text := 'allow';
  v_target_has_org_id boolean := false;
  v_target_has_tags_jsonb boolean := false;
  v_duplicate_column_exists boolean := false;
  v_record_action text := 'created';
  v_update_assignments text := '';
  v_insert_columns text := '';
  v_insert_select_columns text := '';
  v_match_value_text text := '';
  v_first_upload_url text := '';
  v_target_record_id_text text := '';
  v_tag_item jsonb;
  v_tag_id_text text := '';
  v_tag_uuid uuid;
begin
  if v_slug = '' then
    raise exception 'WEB_FORM_SLUG_REQUIRED';
  end if;

  select b.org_id
    into v_org_id
  from public.get_public_branding(p_hostname) b
  limit 1;

  select *
    into v_form
  from public.web_forms wf
  where wf.org_id = v_org_id
    and wf.is_active = true
    and lower(wf.route_slug) = v_slug
  order by wf.updated_at desc nulls last, wf.created_at desc nulls last
  limit 1;

  if v_form.id is null then
    raise exception 'WEB_FORM_NOT_FOUND';
  end if;

  if v_form.access_scope = 'internal' then
    if auth.uid() is null then
      raise exception 'WEB_FORM_AUTH_REQUIRED';
    end if;
    if not exists (
      select 1 from public.user_organization_memberships m
      join public.organizations o on o.id = m.org_id and o.is_active
      where m.org_id = v_form.org_id and m.user_id = auth.uid() and m.is_active
    ) then
      raise exception 'WEB_FORM_ORG_ACCESS_DENIED' using errcode = '42501';
    end if;
  end if;

  if trim(coalesce(v_form.target_module_id, '')) = '' then
    raise exception 'WEB_FORM_TARGET_REQUIRED';
  end if;

  if v_form.target_module_id = any(array[
    'organizations','org_roles','profiles','company_settings','integration_settings','dynamic_options',
    'saved_views','tags','record_tags','changelogs','user_login_events','notes','sidebar_unread',
    'workflows','workflow_logs','report_definitions','report_widgets','report_data_sources',
    'web_forms','web_form_fields','web_form_submissions','fiscal_years','chart_of_accounts',
    'accounting_event_rules','cost_centers','cash_boxes','bank_accounts','cheques',
    'cash_bank_operations','barters','journal_entries'
  ]) then
    raise exception 'WEB_FORM_TARGET_NOT_ALLOWED';
  end if;

  if not exists (
    select 1
    from information_schema.tables t
    where t.table_schema = 'public'
      and t.table_name = v_form.target_module_id
  ) then
    raise exception 'WEB_FORM_TARGET_INVALID';
  end if;

  v_defaults := coalesce(v_form.config->'default_record_values', '{}'::jsonb);
  if jsonb_typeof(v_defaults) is distinct from 'object' then
    v_defaults := '{}'::jsonb;
  end if;

  v_record_payload := v_defaults || jsonb_build_object('org_id', v_org_id);

  select exists (
    select 1
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = v_form.target_module_id
      and c.column_name = 'org_id'
  )
  into v_target_has_org_id;

  select exists (
    select 1
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = v_form.target_module_id
      and c.column_name = 'tags'
      and c.data_type = 'jsonb'
  )
  into v_target_has_tags_jsonb;

  if exists (
    select 1
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = v_form.target_module_id
      and c.column_name = 'lead_source'
  ) and not (v_record_payload ? 'lead_source') then
    v_record_payload := v_record_payload || jsonb_build_object('lead_source', 'web_form');
  end if;

  for v_field in
    select *
    from public.web_form_fields
    where web_form_id = v_form.id
      and is_active = true
    order by sort_order asc, created_at asc
  loop
    v_field_value := v_submission -> v_field.field_key;
    if v_field_value is null and v_field.default_value is not null then
      v_field_value := v_field.default_value;
    end if;
    if v_field_value is null then
      continue;
    end if;

    if coalesce(v_field.field_type, '') in ('image', 'file') then
      select coalesce(item->>'url', '')
        into v_first_upload_url
      from jsonb_array_elements(
        case when jsonb_typeof(v_field_value) = 'array' then v_field_value else '[]'::jsonb end
      ) item
      where trim(coalesce(item->>'url', '')) <> ''
      limit 1;

      v_record_files := v_record_files || (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'url', trim(coalesce(item->>'url', '')),
              'name', nullif(trim(coalesce(item->>'name', '')), ''),
              'mime_type', nullif(trim(coalesce(item->>'mimeType', item->>'mime_type', '')), ''),
              'file_type', case
                when coalesce(item->>'fileType', item->>'file_type', '') in ('image', 'video', 'file')
                  then coalesce(item->>'fileType', item->>'file_type')
                when coalesce(item->>'mimeType', item->>'mime_type', '') ilike 'image/%'
                  then 'image'
                when coalesce(item->>'mimeType', item->>'mime_type', '') ilike 'video/%'
                  then 'video'
                when v_field.field_type = 'image'
                  then 'image'
                else 'file'
              end,
              'field_key', v_field.field_key,
              'target_field_key', nullif(trim(coalesce(v_field.target_field_key, '')), '')
            )
          ),
          '[]'::jsonb
        )
        from jsonb_array_elements(
          case when jsonb_typeof(v_field_value) = 'array' then v_field_value else '[]'::jsonb end
        ) item
        where trim(coalesce(item->>'url', '')) <> ''
      );

      if (v_field.field_type = 'image' or v_field.target_field_key = 'image_url')
         and trim(coalesce(v_field.target_field_key, '')) <> ''
         and v_field.target_field_key <> '__record_image__'
         and v_field.target_field_key <> '__record_files__'
         and trim(coalesce(v_first_upload_url, '')) <> '' then
        v_record_payload := v_record_payload || jsonb_build_object(v_field.target_field_key, v_first_upload_url);
      end if;
      continue;
    end if;

    if coalesce(v_field.field_type, '') = 'tags' or coalesce(v_field.target_field_key, '') = 'tags' then
      if jsonb_typeof(v_field_value) = 'array' then
        for v_tag_item in select * from jsonb_array_elements(v_field_value)
        loop
          if jsonb_typeof(v_tag_item) = 'object' then
            v_tag_id_text := trim(coalesce(v_tag_item->>'id', ''));
          elsif jsonb_typeof(v_tag_item) = 'string' then
            v_tag_id_text := trim(coalesce(v_tag_item #>> '{}', ''));
          else
            v_tag_id_text := '';
          end if;

          if v_tag_id_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
            v_tag_uuid := v_tag_id_text::uuid;
            if not (v_tag_uuid = any(v_tag_ids)) then
              v_tag_ids := array_append(v_tag_ids, v_tag_uuid);
            end if;
          end if;
        end loop;
      end if;
      continue;
    end if;

    if trim(coalesce(v_field.target_field_key, '')) = '' then
      continue;
    end if;

    v_record_payload := v_record_payload || jsonb_build_object(v_field.target_field_key, v_field_value);
  end loop;

  if coalesce(array_length(v_tag_ids, 1), 0) > 0 then
    select coalesce(
             jsonb_agg(
               jsonb_build_object('id', t.id, 'title', t.title, 'color', t.color)
               order by t.title asc
             ),
             '[]'::jsonb
           ),
           coalesce(array_agg(t.id order by t.title asc), '{}'::uuid[])
      into v_validated_tags, v_tag_ids
    from public.tags t
    where t.org_id = v_org_id
      and t.id = any(v_tag_ids);

    if v_target_has_tags_jsonb and jsonb_array_length(v_validated_tags) > 0 then
      v_record_payload := v_record_payload || jsonb_build_object('tags', v_validated_tags);
    end if;
  end if;

  if v_form.target_module_id = 'attendance_logs' then
    if nullif(coalesce(v_record_payload->>'log_type', ''), '') is null then
      v_record_payload := v_record_payload || jsonb_build_object('log_type', 'check_in');
    end if;

    if nullif(coalesce(v_record_payload->>'source_type', ''), '') is null then
      v_record_payload := v_record_payload || jsonb_build_object('source_type', 'web_form');
    end if;

    if nullif(coalesce(v_record_payload->>'occurred_at', ''), '') is null then
      if nullif(coalesce(v_record_payload->>'manual_check_in_time', ''), '') is not null then
        v_record_payload := v_record_payload || jsonb_build_object('occurred_at', v_record_payload->>'manual_check_in_time');
      elsif nullif(coalesce(v_record_payload->>'manual_check_out_time', ''), '') is not null then
        v_record_payload := v_record_payload || jsonb_build_object('occurred_at', v_record_payload->>'manual_check_out_time');
      else
        v_record_payload := v_record_payload || jsonb_build_object('occurred_at', now());
      end if;
    end if;

    if nullif(coalesce(v_record_payload->>'assignee_type', ''), '') is null then
      v_record_payload := v_record_payload || jsonb_build_object('assignee_type', 'user');
    end if;
  end if;

  v_duplicate_match_field := trim(coalesce(v_form.config->>'duplicate_match_field', ''));
  v_duplicate_strategy := case
    when coalesce(v_form.config->>'duplicate_strategy', '') in ('allow', 'update', 'skip') then (v_form.config->>'duplicate_strategy')
    else 'allow'
  end;

  if v_duplicate_match_field <> '' then
    select exists (
      select 1
      from information_schema.columns c
      where c.table_schema = 'public'
        and c.table_name = v_form.target_module_id
        and c.column_name = v_duplicate_match_field
    )
    into v_duplicate_column_exists;

    v_match_value_text := trim(coalesce(v_record_payload->>v_duplicate_match_field, ''));
  end if;

  if v_duplicate_column_exists and v_match_value_text <> '' then
    if v_target_has_org_id then
      execute format(
        'select to_jsonb(t)
         from public.%1$I t
         cross join lateral jsonb_populate_record(null::public.%1$I, $2) as src
         where t.org_id = $1
           and t.%2$I is not distinct from src.%2$I
         limit 1',
        v_form.target_module_id,
        v_duplicate_match_field
      )
      into v_existing_record
      using v_org_id, v_record_payload;
    else
      execute format(
        'select to_jsonb(t)
         from public.%1$I t
         cross join lateral jsonb_populate_record(null::public.%1$I, $1) as src
         where t.%2$I is not distinct from src.%2$I
         limit 1',
        v_form.target_module_id,
        v_duplicate_match_field
      )
      into v_existing_record
      using v_record_payload;
    end if;

    if nullif(coalesce(v_existing_record->>'id', ''), '') is not null then
      v_existing_record_id := (v_existing_record->>'id')::uuid;
    end if;
  end if;

  if v_existing_record_id is not null and v_duplicate_strategy = 'skip' then
    v_target_record := v_existing_record;
    v_target_record_id := v_existing_record_id;
    v_record_action := 'skipped';
    v_submission_record_payload := v_record_payload;
  elsif v_existing_record_id is not null and v_duplicate_strategy = 'update' then
    select string_agg(format('%1$I = src.%1$I', c.column_name), ', ')
      into v_update_assignments
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = v_form.target_module_id
      and c.column_name not in ('id', 'org_id', 'created_at', 'created_by', 'updated_at', 'updated_by')
      and exists (
        select 1
        from jsonb_object_keys(v_record_payload) as payload_key(key)
        where payload_key.key = c.column_name
      );

    if coalesce(v_update_assignments, '') <> '' then
      execute format(
        'update public.%1$I as t
         set %2$s
         from (select * from jsonb_populate_record(null::public.%1$I, $2)) as src
         where t.id = $1
         returning to_jsonb(t)',
        v_form.target_module_id,
        v_update_assignments
      )
      into v_target_record
      using v_existing_record_id, v_record_payload;
    else
      v_target_record := v_existing_record;
    end if;

    v_target_record_id := v_existing_record_id;
    v_record_action := 'updated';
    v_submission_record_payload := v_record_payload;
  else
    v_insert_payload := v_record_payload;

    v_generated_title := coalesce(
      nullif(trim(coalesce(v_insert_payload->>'title', '')), ''),
      nullif(trim(coalesce(v_insert_payload->>'name', '')), ''),
      nullif(trim(coalesce(v_insert_payload->>'full_name', '')), ''),
      nullif(trim(coalesce(v_insert_payload->>'subject', '')), ''),
      nullif(trim(coalesce(v_insert_payload->>'business_name', '')), ''),
      nullif(trim(concat_ws(' ', v_insert_payload->>'first_name', v_insert_payload->>'last_name')), ''),
      nullif(trim(coalesce(v_form.name, '')), ''),
      'Web form ' || to_char(now(), 'YYYY-MM-DD HH24:MI')
    );

    if exists (
      select 1
      from information_schema.columns c
      where c.table_schema = 'public'
        and c.table_name = v_form.target_module_id
        and c.column_name = 'title'
        and c.is_nullable = 'NO'
    ) and nullif(coalesce(v_insert_payload->>'title', ''), '') is null then
      v_insert_payload := jsonb_build_object('title', v_generated_title) || v_insert_payload;
    end if;

    if exists (
      select 1
      from information_schema.columns c
      where c.table_schema = 'public'
        and c.table_name = v_form.target_module_id
        and c.column_name = 'name'
        and c.is_nullable = 'NO'
    ) and nullif(coalesce(v_insert_payload->>'name', ''), '') is null then
      v_insert_payload := jsonb_build_object('name', v_generated_title) || v_insert_payload;
    end if;

    if exists (
      select 1
      from information_schema.columns c
      where c.table_schema = 'public'
        and c.table_name = v_form.target_module_id
        and c.column_name = 'full_name'
        and c.is_nullable = 'NO'
    ) and nullif(coalesce(v_insert_payload->>'full_name', ''), '') is null then
      v_insert_payload := jsonb_build_object('full_name', v_generated_title) || v_insert_payload;
    end if;

    if exists (
      select 1
      from information_schema.columns c
      where c.table_schema = 'public'
        and c.table_name = v_form.target_module_id
        and c.column_name = 'subject'
        and c.is_nullable = 'NO'
    ) and nullif(coalesce(v_insert_payload->>'subject', ''), '') is null then
      v_insert_payload := jsonb_build_object('subject', v_generated_title) || v_insert_payload;
    end if;

    if exists (
      select 1
      from information_schema.columns c
      where c.table_schema = 'public'
        and c.table_name = v_form.target_module_id
        and c.column_name = 'id'
        and c.data_type = 'uuid'
        and c.is_nullable = 'NO'
    ) and nullif(coalesce(v_insert_payload->>'id', ''), '') is null then
      v_insert_payload := jsonb_build_object('id', gen_random_uuid()) || v_insert_payload;
    end if;

    select string_agg(format('%I', c.column_name), ', ' order by c.ordinal_position),
           string_agg(format('src.%I', c.column_name), ', ' order by c.ordinal_position)
      into v_insert_columns, v_insert_select_columns
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = v_form.target_module_id
      and exists (
        select 1
        from jsonb_each(v_insert_payload) payload
        where payload.key = c.column_name
      );

    if coalesce(v_insert_columns, '') = '' then
      raise exception 'WEB_FORM_EMPTY_INSERT_PAYLOAD';
    end if;

    execute format(
      'insert into public.%1$I as t (%2$s)
       select %3$s
       from jsonb_populate_record(null::public.%1$I, $1) as src
       returning to_jsonb(t)',
      v_form.target_module_id,
      v_insert_columns,
      v_insert_select_columns
    )
    into v_target_record
    using v_insert_payload;

    if nullif(v_target_record->>'id', '') is not null then
      v_target_record_id := (v_target_record->>'id')::uuid;
    end if;

    v_record_action := 'created';
    v_submission_record_payload := v_insert_payload;
  end if;

  v_target_record_id_text := trim(coalesce(v_target_record->>'id', ''));
  if v_target_record_id_text = '' and v_target_record_id is not null then
    v_target_record_id_text := v_target_record_id::text;
  end if;

  if v_record_action in ('created', 'updated')
     and v_target_record_id_text <> ''
     and coalesce(array_length(v_tag_ids, 1), 0) > 0
     and exists (
       select 1
       from information_schema.tables t
       where t.table_schema = 'public'
         and t.table_name = 'record_tags'
     ) then
    insert into public.record_tags (org_id, module_id, record_id, tag_id)
    select v_org_id, v_form.target_module_id, v_target_record_id_text, tid
    from unnest(v_tag_ids) as tid
    where not exists (
      select 1
      from public.record_tags rt
      where rt.org_id = v_org_id
        and rt.module_id = v_form.target_module_id
        and rt.record_id = v_target_record_id_text
        and rt.tag_id = tid
    );
  end if;

  if jsonb_typeof(v_record_files) = 'array' and jsonb_array_length(v_record_files) > 0 then
    if not exists (
      select 1
      from information_schema.tables t
      where t.table_schema = 'public'
        and t.table_name = 'record_files'
    ) then
      raise exception 'WEB_FORM_RECORD_FILES_TABLE_REQUIRED';
    end if;

    if v_target_record_id_text = '' then
      raise exception 'WEB_FORM_FILE_TARGET_ID_REQUIRED';
    end if;

    insert into public.record_files (
      org_id,
      module_id,
      record_id,
      file_url,
      file_type,
      file_name,
      mime_type,
      sort_order,
      source_module_id,
      source_record_id,
      source_record_title
    )
    select
      v_org_id,
      v_form.target_module_id,
      v_target_record_id_text,
      item.value->>'url',
      coalesce(nullif(item.value->>'file_type', ''), 'file'),
      nullif(item.value->>'name', ''),
      nullif(item.value->>'mime_type', ''),
      greatest(item.ordinality - 1, 0),
      'web_forms',
      v_form.id::text,
      nullif(trim(coalesce(v_form.name, '')), '')
    from jsonb_array_elements(v_record_files) with ordinality as item(value, ordinality)
    where trim(coalesce(item.value->>'url', '')) <> '';
  end if;

  insert into public.web_form_submissions (
    org_id, web_form_id, target_module_id, target_record_id, status,
    submission_data, record_payload, source_context
  )
  values (
    v_org_id,
    v_form.id,
    v_form.target_module_id,
    v_target_record_id,
    'submitted',
    v_submission,
    coalesce(v_submission_record_payload, v_record_payload, '{}'::jsonb),
    coalesce(v_meta, '{}'::jsonb) || jsonb_build_object(
      'record_action', v_record_action,
      'duplicate_strategy', v_duplicate_strategy,
      'duplicate_match_field', nullif(v_duplicate_match_field, ''),
      'uploaded_files_count', case when jsonb_typeof(v_record_files) = 'array' then jsonb_array_length(v_record_files) else 0 end
    )
  )
  returning id into v_submission_id;

  return jsonb_build_object(
    'submission_id', v_submission_id,
    'web_form_id', v_form.id,
    'target_module_id', v_form.target_module_id,
    'target_record_id', v_target_record_id,
    'target_record', coalesce(v_target_record, '{}'::jsonb),
    'record_action', v_record_action,
    'duplicate_strategy', v_duplicate_strategy,
    'duplicate_match_field', nullif(v_duplicate_match_field, ''),
    'uploaded_files_count', case when jsonb_typeof(v_record_files) = 'array' then jsonb_array_length(v_record_files) else 0 end,
    'success_message', coalesce(v_form.config->>'success_message', '')
  );
exception
  when others then
    if v_form.id is not null then
      insert into public.web_form_submissions (
        org_id, web_form_id, target_module_id, status,
        submission_data, record_payload, source_context, error_message
      )
      values (
        v_org_id,
        v_form.id,
        v_form.target_module_id,
        'failed',
        coalesce(v_submission, '{}'::jsonb),
        coalesce(v_submission_record_payload, v_record_payload, '{}'::jsonb),
        coalesce(v_meta, '{}'::jsonb) || jsonb_build_object(
          'record_action', v_record_action,
          'duplicate_strategy', v_duplicate_strategy,
          'duplicate_match_field', nullif(v_duplicate_match_field, ''),
          'uploaded_files_count', case when jsonb_typeof(v_record_files) = 'array' then jsonb_array_length(v_record_files) else 0 end
        ),
        sqlerrm
      );
    end if;
    raise;
end;
$_$;

revoke all on function public.submit_public_web_form(text, jsonb, jsonb, text) from public;
grant execute on function public.submit_public_web_form(text, jsonb, jsonb, text) to anon, authenticated, service_role;

-- 5. Update submit_public_web_form(text, jsonb, jsonb, text, text) — universal dynamic template fields
create or replace function public.submit_public_web_form(
  p_slug text,
  p_submission jsonb,
  p_meta jsonb,
  p_hostname text,
  p_access_token text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $_$
declare
  v_slug text := lower(trim(coalesce(p_slug, '')));
  v_submission jsonb := coalesce(p_submission, '{}'::jsonb);
  v_meta jsonb := coalesce(p_meta, '{}'::jsonb);
  v_org_id uuid;
  v_form public.web_forms%rowtype;
  v_result jsonb := '{}'::jsonb;
  v_token_context jsonb := '{}'::jsonb;
  v_field record;
  v_binding_type text;
  v_template_values jsonb := '{}'::jsonb;
  v_snapshot_fields jsonb := '[]'::jsonb;
  v_snapshot jsonb := '{}'::jsonb;
  v_target_record_id uuid;
  v_target_record jsonb := '{}'::jsonb;
  v_submission_id uuid;
  v_source_context jsonb := '{}'::jsonb;
  v_target_has_template_columns boolean := false;
  v_target_has_org_id boolean := false;
  v_target_has_updated_at boolean := false;
  v_has_template_fields boolean := false;
begin
  if v_slug = '' then
    raise exception 'WEB_FORM_SLUG_REQUIRED';
  end if;

  select b.org_id
    into v_org_id
  from public.get_public_branding(p_hostname) b
  limit 1;

  select *
    into v_form
  from public.web_forms wf
  where wf.org_id = v_org_id
    and wf.is_active = true
    and lower(wf.route_slug) = v_slug
  order by wf.updated_at desc nulls last, wf.created_at desc nulls last
  limit 1;

  if v_form.id is null then
    raise exception 'WEB_FORM_NOT_FOUND';
  end if;

  if nullif(trim(coalesce(p_access_token, '')), '') is not null then
    v_token_context := public._resolve_web_form_link_context(p_access_token, v_form.id, v_org_id);
  end if;

  v_source_context := coalesce(v_meta, '{}'::jsonb);
  if v_token_context <> '{}'::jsonb then
    v_source_context := v_source_context
      || jsonb_build_object(
        'access_token', lower(trim(coalesce(p_access_token, ''))),
        'link_context', v_token_context
      );
  end if;

  if v_form.target_module_id = 'attendance_logs' then
    if nullif(coalesce(v_submission->>'assignee_type', ''), '') is null then
      v_submission := v_submission || jsonb_build_object('assignee_type', 'user');
    end if;

    if nullif(coalesce(v_submission->>'log_type', ''), '') is null then
      v_submission := v_submission || jsonb_build_object('log_type', 'check_in');
    end if;

    if nullif(coalesce(v_submission->>'source_type', ''), '') is null then
      v_submission := v_submission || jsonb_build_object('source_type', 'web_form');
    end if;
  end if;

  v_result := public.submit_public_web_form(p_slug, v_submission, v_meta, p_hostname);
  v_target_record_id := nullif(coalesce(v_result->>'target_record_id', ''), '')::uuid;
  v_submission_id := nullif(coalesce(v_result->>'submission_id', ''), '')::uuid;
  v_target_record := coalesce(v_result->'target_record', '{}'::jsonb);

  if v_target_record_id is null then
    if v_submission_id is not null and v_source_context <> coalesce(v_meta, '{}'::jsonb) then
      update public.web_form_submissions
      set source_context = coalesce(source_context, '{}'::jsonb) || v_source_context,
          updated_at = now()
      where id = v_submission_id
        and org_id = v_org_id;
    end if;

    return v_result;
  end if;

  select count(*) = 3
    into v_target_has_template_columns
  from information_schema.columns c
  where c.table_schema = 'public'
    and c.table_name = v_form.target_module_id
    and c.column_name in ('survey_template_id', 'template_field_values', 'template_schema_snapshot');

  select exists (
    select 1
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = v_form.target_module_id
      and c.column_name = 'org_id'
  )
  into v_target_has_org_id;

  select exists (
    select 1
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = v_form.target_module_id
      and c.column_name = 'updated_at'
  )
  into v_target_has_updated_at;

  for v_field in
    select *
    from public.web_form_fields
    where web_form_id = v_form.id
      and is_active = true
    order by sort_order asc, created_at asc
  loop
    v_binding_type := case
      when coalesce(v_field.config->>'binding_type', '') = 'template_field' then 'template_field'
      when nullif(trim(coalesce(v_field.target_field_key, '')), '') is null then 'template_field'
      else 'record_field'
    end;

    if v_binding_type = 'template_field' then
      v_has_template_fields := true;

      if v_submission ? v_field.field_key then
        v_template_values := v_template_values || jsonb_build_object(v_field.field_key, v_submission -> v_field.field_key);
      elsif v_field.default_value is not null then
        v_template_values := v_template_values || jsonb_build_object(v_field.field_key, v_field.default_value);
      end if;
    end if;

    v_snapshot_fields := v_snapshot_fields || jsonb_build_array(
      jsonb_build_object(
        'field_key', v_field.field_key,
        'label', v_field.label,
        'target_field_key', nullif(trim(coalesce(v_field.target_field_key, '')), ''),
        'field_type', v_field.field_type,
        'placeholder', v_field.placeholder,
        'help_text', v_field.help_text,
        'default_value', v_field.default_value,
        'is_required', coalesce(v_field.is_required, false),
        'is_hidden', coalesce(v_field.is_hidden, false),
        'sort_order', coalesce(v_field.sort_order, 10),
        'binding_type', v_binding_type,
        'config', coalesce(v_field.config, '{}'::jsonb)
      )
    );
  end loop;

  if v_form.target_module_id <> 'surveys' and not v_has_template_fields then
    if v_submission_id is not null and v_source_context <> coalesce(v_meta, '{}'::jsonb) then
      update public.web_form_submissions
      set source_context = coalesce(source_context, '{}'::jsonb) || v_source_context,
          updated_at = now()
      where id = v_submission_id
        and org_id = v_org_id;
    end if;

    return v_result;
  end if;

  v_snapshot := jsonb_build_object(
    'template_id', v_form.id,
    'template_name', coalesce(nullif(trim(coalesce(v_form.name, '')), ''), nullif(trim(coalesce(v_form.route_slug, '')), '')),
    'fields', v_snapshot_fields
  );

  if v_target_has_template_columns then
    if v_form.target_module_id = 'surveys' then
      update public.surveys s
      set survey_template_id = v_form.id,
          related_module_id = nullif(trim(coalesce(v_token_context->>'related_module_id', '')), ''),
          related_record_id = nullif(coalesce(v_token_context->>'related_record_id', ''), '')::uuid,
          template_field_values = coalesce(v_template_values, '{}'::jsonb),
          template_schema_snapshot = v_snapshot,
          updated_at = now()
      where s.id = v_target_record_id
        and s.org_id = v_org_id
      returning to_jsonb(s) into v_target_record;
    elsif v_target_has_org_id then
      execute format(
        'with updated as (
           update public.%1$I
              set survey_template_id = $1,
                  template_field_values = $2,
                  template_schema_snapshot = $3%2$s
            where id = $4
              and org_id = $5
            returning *
         )
         select to_jsonb(updated) from updated',
        v_form.target_module_id,
        case when v_target_has_updated_at then ', updated_at = now()' else '' end
      )
      using
        v_form.id,
        coalesce(v_template_values, '{}'::jsonb),
        v_snapshot,
        v_target_record_id,
        v_org_id
      into v_target_record;
    else
      execute format(
        'with updated as (
           update public.%1$I
              set survey_template_id = $1,
                  template_field_values = $2,
                  template_schema_snapshot = $3%2$s
            where id = $4
            returning *
         )
         select to_jsonb(updated) from updated',
        v_form.target_module_id,
        case when v_target_has_updated_at then ', updated_at = now()' else '' end
      )
      using
        v_form.id,
        coalesce(v_template_values, '{}'::jsonb),
        v_snapshot,
        v_target_record_id
      into v_target_record;
    end if;
  end if;

  if v_submission_id is not null then
    update public.web_form_submissions
    set source_context = coalesce(source_context, '{}'::jsonb) || v_source_context,
        record_payload = coalesce(record_payload, '{}'::jsonb)
          || jsonb_build_object(
            'survey_template_id', v_form.id,
            'template_field_values', coalesce(v_template_values, '{}'::jsonb),
            'template_schema_snapshot', v_snapshot,
            'related_module_id', nullif(trim(coalesce(v_token_context->>'related_module_id', '')), ''),
            'related_record_id', nullif(coalesce(v_token_context->>'related_record_id', ''), '')::uuid
          ),
        updated_at = now()
    where id = v_submission_id
      and org_id = v_org_id;
  end if;

  return v_result || jsonb_build_object(
    'target_record', coalesce(v_target_record, '{}'::jsonb)
  );
end;
$_$;

revoke all on function public.submit_public_web_form(text, jsonb, jsonb, text, text) from public;
grant execute on function public.submit_public_web_form(text, jsonb, jsonb, text, text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';

commit;
