-- Phase 680: Enable AccountStatusTab for KalamApp, add mobile_android_app plan feature & release registry,
-- and fix internal chat_groups permissions + leave_internal_chat_group RPC.
-- Fully idempotent.

-- 1) Ensure KalamApp (internal SaaS admin org) has a saas_org_settings row so AccountStatusTab renders with full_access.
INSERT INTO public.saas_org_settings (org_id, slug, status, is_demo, is_readonly)
SELECT o.id, 'kalamapp', 'active', false, false
FROM public.organizations o
WHERE o.id = '62f02c27-ff88-46b1-9fe2-e2d7cbc29a6a'
ON CONFLICT (org_id) DO UPDATE
SET status = 'active',
    is_readonly = false;

-- 2) Register mobile_android_app in saas_offering_keys() while preserving every existing key.
CREATE OR REPLACE FUNCTION public.saas_offering_keys() RETURNS jsonb
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$
 select '{"features":["ai_chat","ai_knowledge","ai_knowledge_limited","ai_document_analysis","ai_web_search","ai_voice_input","ai_voice_output","ai_image_generation","ai_video_generation","ai_deep_reasoning","ai_legal_assistant","ai_voip_auto_reply","ai_staff_bot","ai_background_agents","mcp_access","taxpayer_system","internal_realtime_notifications","organization_email","managed_organization_email","webhooks","mbti_ai_analysis","support_tickets","customer_club","customer_portal","api_access","wordpress_connection","advanced_reports","map_view","multi_lane_processes","content_calendar","billboard_status_management","white_label","custom_domain","own_payment_gateway","online_invoice_payment","online_catalog","retail_sales_invoice","reservations","qr_scan","instagram_inbox","campaign_sms","campaign_email","campaign_bot_group","campaign_bot_private","campaign_instagram_post","campaign_voice_call","voip_webphone","mobile_android_app","saas_account_billing","ai_credit_topup","sms_credit_topup","extra_users_purchase","business_model_canvas","telegram_bot","bale_bot","rubika_bot","internal_chat","organization_chart","advanced_commission","performance_payroll_kpi","goals","ai_agent:lead_orchestrator","ai_agent:sales_leads","ai_agent:purchase_supply","ai_agent:customer_response","ai_agent:hr_manager","ai_agent:reservation","ai_agent:project_process","ai_agent:instagrammer","ai_agent:system_guide","whatsapp_inbox"],"modules":["customers","marketing_leads","invoices","sales_return_invoices","personas","billboard_status_changes","price_lists","billboards","purchase_return_invoices","suppliers","purchase_invoices","expense_documents","assets","products","warehouses","shelves","stock_transfers","product_bundles","production_boms","production_orders","production_group_orders","projects","tasks","content_calendars","process_templates","process_runs","goals","reservations","reservation_resources","mbti_assessments","employees","job_descriptions","employee_bonus_requests","employee_penalty_requests","attendance_logs","work_schedules","leave_requests","overtime_requests","mission_requests","employee_advances","payroll_slips","employee_contracts","recruitment_applicants","chart_of_accounts","journal_entries","cash_boxes","bank_accounts","petty_funds","cheques","barters","cash_bank_operations","accounting_event_rules","cost_centers","fiscal_years","secretariat_documents","advertising_campaigns","web_forms","surveys","calculation_formulas","delivery_forms","automation_execution_reports","sms_delivery_reports","voip_call_reports","counterparty_bot_groups","instructions","email_delivery_reports","instagram_conversations","instagram_comments","instagram_interaction_events","advertising_campaign_tools","advertising_campaign_responses","chat_groups","organization_chart"],"moduleParents":{"sales_return_invoices":"invoices","purchase_return_invoices":"purchase_invoices","personas":"marketing_leads","billboard_status_changes":"billboards","production_group_orders":"production_orders","advertising_campaign_tools":"advertising_campaigns","advertising_campaign_responses":"advertising_campaigns","mbti_assessments":"employees"},"moduleFeatures":{"reservations":"reservations","reservation_resources":"reservations","email_delivery_reports":"organization_email","instagram_conversations":"instagram_inbox","instagram_interaction_events":"instagram_inbox","instagram_comments":"instagram_inbox"}}'::jsonb;
$$;

-- Enable mobile_android_app by default on full demo & enterprise plans only when key is absent.
UPDATE public.saas_plans
SET enabled_features = coalesce(enabled_features, '{}'::jsonb) || jsonb_build_object('mobile_android_app', true)
WHERE code IN ('public_demo_full', 'cloud_enterprise')
  AND NOT (coalesce(enabled_features, '{}'::jsonb) ? 'mobile_android_app');

-- 3) Platform-wide mobile app release catalog (tiny config table, one active row per platform).
CREATE TABLE IF NOT EXISTS public.saas_mobile_app_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform text NOT NULL DEFAULT 'android' CHECK (platform IN ('android', 'ios')),
  version text NOT NULL,
  min_required_version text,
  download_url text NOT NULL,
  release_notes text,
  is_active boolean NOT NULL DEFAULT true,
  published_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_saas_mobile_app_releases_active_platform
  ON public.saas_mobile_app_releases (platform)
  WHERE is_active = true;

ALTER TABLE public.saas_mobile_app_releases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_saas_mobile_app_releases_select_active ON public.saas_mobile_app_releases;
CREATE POLICY p_saas_mobile_app_releases_select_active
  ON public.saas_mobile_app_releases
  FOR SELECT
  TO authenticated
  USING (is_active = true OR public.current_user_is_saas_admin_org());

DROP POLICY IF EXISTS p_saas_mobile_app_releases_admin_all ON public.saas_mobile_app_releases;
CREATE POLICY p_saas_mobile_app_releases_admin_all
  ON public.saas_mobile_app_releases
  FOR ALL
  TO authenticated
  USING (public.current_user_is_saas_admin_org())
  WITH CHECK (public.current_user_is_saas_admin_org());

CREATE OR REPLACE FUNCTION public.get_current_mobile_app_release(p_platform text DEFAULT 'android')
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_org_id uuid := public.current_org_id();
  v_platform text := lower(coalesce(nullif(trim(p_platform), ''), 'android'));
  v_allowed boolean := false;
  v_release public.saas_mobile_app_releases%rowtype;
BEGIN
  IF auth.uid() IS NULL OR v_org_id IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'platform', v_platform, 'release', NULL);
  END IF;

  IF v_platform NOT IN ('android', 'ios') THEN
    v_platform := 'android';
  END IF;

  v_allowed := public.org_has_plan_feature(v_org_id, 'mobile_android_app', false);

  SELECT *
    INTO v_release
  FROM public.saas_mobile_app_releases r
  WHERE r.platform = v_platform
    AND r.is_active = true
  ORDER BY r.published_at DESC
  LIMIT 1;

  RETURN jsonb_build_object(
    'allowed', v_allowed,
    'platform', v_platform,
    'release', CASE
      WHEN v_release.id IS NOT NULL THEN jsonb_build_object(
        'id', v_release.id,
        'version', v_release.version,
        'min_required_version', v_release.min_required_version,
        'download_url', v_release.download_url,
        'release_notes', v_release.release_notes,
        'published_at', v_release.published_at
      )
      ELSE NULL
    END
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_current_mobile_app_release(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_save_mobile_app_release(
  p_platform text,
  p_version text,
  p_download_url text,
  p_min_required_version text DEFAULT NULL,
  p_release_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_platform text := lower(coalesce(nullif(trim(p_platform), ''), 'android'));
  v_version text := trim(coalesce(p_version, ''));
  v_download_url text := trim(coalesce(p_download_url, ''));
  v_min_version text := nullif(trim(coalesce(p_min_required_version, '')), '');
  v_notes text := nullif(trim(coalesce(p_release_notes, '')), '');
  v_row public.saas_mobile_app_releases%rowtype;
BEGIN
  IF auth.uid() IS NULL OR NOT public.current_user_is_saas_admin_org() THEN
    RAISE EXCEPTION 'دسترسی انتشار نسخهٔ اپلیکیشن را ندارید.' USING errcode = '42501';
  END IF;

  IF v_platform NOT IN ('android', 'ios') THEN
    RAISE EXCEPTION 'پلتفرم نامعتبر است.';
  END IF;

  IF v_version = '' THEN
    RAISE EXCEPTION 'شماره نسخه الزامی است.';
  END IF;

  IF v_download_url = '' OR v_download_url !~* '^https?://' THEN
    RAISE EXCEPTION 'نشانی دانلود باید با http:// یا https:// شروع شود.';
  END IF;

  UPDATE public.saas_mobile_app_releases
  SET is_active = false,
      updated_at = now(),
      updated_by = auth.uid()
  WHERE platform = v_platform
    AND is_active = true;

  INSERT INTO public.saas_mobile_app_releases (
    platform, version, min_required_version, download_url, release_notes, is_active, published_at, updated_by
  ) VALUES (
    v_platform, v_version, v_min_version, v_download_url, v_notes, true, now(), auth.uid()
  )
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_save_mobile_app_release(text, text, text, text, text) TO authenticated;

-- 4) Fix chat_groups legacy permission trigger (use __communications.manage_groups instead of missing chat_groups module key).
DROP TRIGGER IF EXISTS z_guard_module_field_actions ON public.chat_groups;

CREATE OR REPLACE FUNCTION public.guard_chat_groups_permissions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_org_id uuid := public.current_org_id();
  v_comm jsonb;
  v_allowed boolean := false;
BEGIN
  IF auth.uid() IS NULL OR pg_trigger_depth() > 1 THEN
    IF tg_op = 'DELETE' THEN RETURN old; ELSE RETURN new; END IF;
  END IF;

  IF tg_op = 'INSERT' THEN
    IF new.org_id IS NULL THEN
      new.org_id := v_org_id;
    END IF;
    IF new.created_by IS NULL THEN
      new.created_by := auth.uid();
    END IF;
  END IF;

  IF v_org_id IS NULL
     OR (tg_op <> 'DELETE' AND new.org_id IS DISTINCT FROM v_org_id)
     OR (tg_op <> 'INSERT' AND old.org_id IS DISTINCT FROM v_org_id) THEN
    RAISE EXCEPTION 'سازمان رکورد با سازمان جاری همخوانی ندارد.' USING errcode = '42501';
  END IF;

  IF public.org_is_saas_admin(v_org_id) THEN
    v_allowed := true;
  ELSE
    SELECT r.permissions -> '__communications'
      INTO v_comm
    FROM public.org_roles r
    WHERE r.org_id = v_org_id
      AND r.id = COALESCE(
        (SELECT m.role_id FROM public.user_organization_memberships m
          WHERE m.user_id = auth.uid() AND m.org_id = v_org_id AND m.is_active
          LIMIT 1),
        (SELECT p.role_id FROM public.profiles p
          WHERE p.id = auth.uid() AND p.org_id = v_org_id
          LIMIT 1)
      )
    LIMIT 1;

    IF v_comm IS NULL THEN
      v_allowed := true;
    ELSE
      v_allowed := coalesce(v_comm -> 'view', 'true'::jsonb) <> 'false'::jsonb
        AND coalesce(v_comm -> 'edit', 'true'::jsonb) <> 'false'::jsonb
        AND coalesce(v_comm -> 'fields' -> 'manage_groups', 'true'::jsonb) <> 'false'::jsonb;
    END IF;
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'دسترسی مدیریت گروه‌های داخلی را ندارید.' USING errcode = '42501';
  END IF;

  IF tg_op = 'DELETE' THEN RETURN old; ELSE RETURN new; END IF;
END;
$$;

DROP TRIGGER IF EXISTS z_guard_chat_groups_permissions ON public.chat_groups;
CREATE TRIGGER z_guard_chat_groups_permissions
  BEFORE INSERT OR UPDATE OR DELETE ON public.chat_groups
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_chat_groups_permissions();

-- Helper: check if current user can manage internal chat groups in active org.
CREATE OR REPLACE FUNCTION public.current_user_can_manage_chat_groups(p_org_id uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_org_id uuid := coalesce(p_org_id, public.current_org_id());
  v_comm jsonb;
BEGIN
  IF auth.uid() IS NULL OR v_org_id IS NULL THEN
    RETURN false;
  END IF;
  IF public.org_is_saas_admin(v_org_id) THEN
    RETURN true;
  END IF;
  SELECT r.permissions -> '__communications'
    INTO v_comm
  FROM public.org_roles r
  WHERE r.org_id = v_org_id
    AND r.id = COALESCE(
      (SELECT m.role_id FROM public.user_organization_memberships m
        WHERE m.user_id = auth.uid() AND m.org_id = v_org_id AND m.is_active
        LIMIT 1),
      (SELECT p.role_id FROM public.profiles p
        WHERE p.id = auth.uid() AND p.org_id = v_org_id
        LIMIT 1)
    )
  LIMIT 1;
  IF v_comm IS NULL THEN
    RETURN true;
  END IF;
  RETURN coalesce(v_comm -> 'view', 'true'::jsonb) <> 'false'::jsonb
    AND coalesce(v_comm -> 'edit', 'true'::jsonb) <> 'false'::jsonb
    AND coalesce(v_comm -> 'fields' -> 'manage_groups', 'true'::jsonb) <> 'false'::jsonb;
END;
$$;

GRANT EXECUTE ON FUNCTION public.current_user_can_manage_chat_groups(uuid) TO authenticated;

DROP POLICY IF EXISTS p_chat_groups_insert_owner ON public.chat_groups;
CREATE POLICY p_chat_groups_insert_owner
  ON public.chat_groups
  FOR INSERT
  TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND (created_by = auth.uid() OR created_by IS NULL)
    AND public.current_user_can_manage_chat_groups(org_id)
  );

DROP POLICY IF EXISTS p_chat_groups_update_owner ON public.chat_groups;
CREATE POLICY p_chat_groups_update_owner
  ON public.chat_groups
  FOR UPDATE
  TO authenticated
  USING (
    org_id = public.current_org_id()
    AND (created_by = auth.uid() OR (public.current_user_can_manage_chat_groups(org_id) AND public.kalam_can_access_chat_group(id, org_id)))
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND (created_by = auth.uid() OR public.current_user_can_manage_chat_groups(org_id))
  );

DROP POLICY IF EXISTS p_chat_groups_delete_owner ON public.chat_groups;
CREATE POLICY p_chat_groups_delete_owner
  ON public.chat_groups
  FOR DELETE
  TO authenticated
  USING (
    org_id = public.current_org_id()
    AND (created_by = auth.uid() OR (public.current_user_can_manage_chat_groups(org_id) AND public.kalam_can_access_chat_group(id, org_id)))
  );

-- 5) Atomic RPC to leave an internal chat group and emit a system event note + inbox notification.
CREATE OR REPLACE FUNCTION public.leave_internal_chat_group(p_group_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_org_id uuid := public.current_org_id();
  v_group public.chat_groups%rowtype;
  v_next_user_ids uuid[];
  v_next_owner uuid;
  v_actor_name text;
  v_content text;
  v_conversation_key text;
  v_event jsonb;
  v_note public.notes%rowtype;
  v_target_users uuid[];
  v_target_roles uuid[];
BEGIN
  IF v_user_id IS NULL OR v_org_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED' USING errcode = '42501';
  END IF;

  SELECT *
    INTO v_group
  FROM public.chat_groups
  WHERE id = p_group_id
    AND org_id = v_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'گروه داخلی پیدا نشد.';
  END IF;

  v_next_user_ids := array_remove(coalesce(v_group.user_ids, '{}'::uuid[]), v_user_id);
  v_next_owner := CASE
    WHEN v_group.created_by = v_user_id AND cardinality(v_next_user_ids) > 0 THEN v_next_user_ids[1]
    ELSE v_group.created_by
  END;

  SELECT coalesce(nullif(trim(full_name), ''), nullif(trim(mobile_1), ''), 'همکار')
    INTO v_actor_name
  FROM public.profiles
  WHERE id = v_user_id
  LIMIT 1;
  v_actor_name := coalesce(v_actor_name, 'همکار');

  UPDATE public.chat_groups
  SET user_ids = v_next_user_ids,
      created_by = v_next_owner,
      updated_at = now()
  WHERE id = p_group_id
    AND org_id = v_org_id;

  v_conversation_key := 'group:' || p_group_id::text;
  v_content := v_actor_name || ' گروه را ترک کرد.';
  v_event := jsonb_build_object(
    'type', 'member_left',
    'actor_id', v_user_id,
    'actor_name', v_actor_name,
    'group_name', coalesce(v_group.name, 'گروه داخلی')
  );

  v_target_users := coalesce(v_next_user_ids, '{}'::uuid[]);
  v_target_roles := coalesce(v_group.role_ids, '{}'::uuid[]);

  INSERT INTO public.notes (
    org_id, module_id, record_id, content, source_type,
    mention_user_ids, mention_role_ids, author_id, author_name, metadata
  ) VALUES (
    v_org_id,
    'chat_groups',
    p_group_id::text,
    v_content,
    'system',
    v_target_users,
    v_target_roles,
    v_user_id,
    v_actor_name,
    jsonb_build_object(
      'source_type', 'internal_message',
      'chat_group_id', p_group_id,
      'conversation_key', v_conversation_key,
      'chat_group_event', v_event
    )
  )
  RETURNING * INTO v_note;

  IF to_regprocedure('public.kalam_upsert_notification_item(uuid,text,text,text,text,text,text,text,text,text,uuid[],uuid[],boolean,jsonb,uuid,text,timestamp with time zone)') IS NOT NULL THEN
    PERFORM public.kalam_upsert_notification_item(
      v_org_id,
      'note',
      v_note.id::text,
      'notes',
      'group',
      'insert',
      coalesce(v_group.name, 'گروه داخلی'),
      left(v_content, 240),
      'chat_groups',
      p_group_id::text,
      v_target_users,
      v_target_roles,
      false,
      jsonb_build_object(
        'note_source', 'internal_message',
        'chat_group_id', p_group_id,
        'conversation_key', v_conversation_key,
        'chat_group_event', v_event
      ),
      v_user_id,
      v_actor_name,
      v_note.created_at
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'group_id', p_group_id,
    'remaining_user_ids', to_jsonb(v_next_user_ids)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.leave_internal_chat_group(uuid) TO authenticated;
