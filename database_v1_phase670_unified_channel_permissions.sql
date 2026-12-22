-- Phase 670: Unified per-role, per-channel messaging & notification permission evaluators.
-- Stores channel_policies inside existing org_roles.permissions.__communications JSONB so
-- zero extra table/sync overhead is needed and all existing orgs stay 100% backward-compatible.
-- Strict fail-closed: returns false whenever auth.uid() or current_org_id() is null or mismatched.

BEGIN;

CREATE OR REPLACE FUNCTION public.kalam_resolve_channel_policy(
  p_org_id uuid,
  p_role_id uuid,
  p_channel text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  v_perms jsonb;
  v_comm jsonb;
  v_fields jsonb;
  v_explicit jsonb;
  v_voip jsonb;
  v_can_root boolean;
  v_can_edit boolean;
  v_enabled boolean;
  v_send boolean;
  v_manage boolean;
  v_scope text;
  v_conditions jsonb;
  v_channel text := lower(trim(coalesce(p_channel, '')));
BEGIN
  IF p_org_id IS NULL OR p_role_id IS NULL OR v_channel = '' THEN
    RETURN jsonb_build_object(
      'enabled', false,
      'view_inbound', false,
      'view_outbound', false,
      'send', false,
      'manage', false,
      'notify', false,
      'include_unmatched', false,
      'scope', 'own',
      'view_conditions', jsonb_build_object('conditions_all', '[]'::jsonb, 'conditions_any', '[]'::jsonb)
    );
  END IF;

  SELECT r.permissions INTO v_perms
  FROM public.org_roles r
  WHERE r.org_id = p_org_id AND r.id = p_role_id
  LIMIT 1;

  v_perms := coalesce(v_perms, '{}'::jsonb);
  v_comm := coalesce(v_perms -> '__communications', '{}'::jsonb);
  v_fields := coalesce(v_comm -> 'fields', '{}'::jsonb);
  v_can_root := coalesce(v_comm -> 'view', 'true'::jsonb) <> 'false'::jsonb;
  v_can_edit := v_can_root AND coalesce(v_comm -> 'edit', 'true'::jsonb) <> 'false'::jsonb;

  v_explicit := v_comm -> 'channel_policies' -> v_channel;
  IF jsonb_typeof(v_explicit) = 'object' THEN
    v_enabled := v_can_root AND coalesce(v_explicit -> 'enabled', 'true'::jsonb) <> 'false'::jsonb;
    v_scope := coalesce(nullif(trim(v_explicit ->> 'scope'), ''), 'all');
    IF v_scope NOT IN ('all', 'own', 'team', 'subtree') THEN
      v_scope := 'all';
    END IF;
    v_conditions := CASE
      WHEN jsonb_typeof(v_explicit -> 'view_conditions') = 'object' THEN v_explicit -> 'view_conditions'
      ELSE jsonb_build_object('conditions_all', '[]'::jsonb, 'conditions_any', '[]'::jsonb)
    END;
    RETURN jsonb_build_object(
      'enabled', v_enabled,
      'view_inbound', v_enabled AND coalesce(v_explicit -> 'view_inbound', 'true'::jsonb) <> 'false'::jsonb,
      'view_outbound', v_enabled AND coalesce(v_explicit -> 'view_outbound', 'true'::jsonb) <> 'false'::jsonb,
      'send', v_enabled AND v_can_edit AND coalesce(v_explicit -> 'send', 'true'::jsonb) <> 'false'::jsonb,
      'manage', v_enabled AND v_can_edit AND coalesce(v_explicit -> 'manage', 'false'::jsonb) = 'true'::jsonb,
      'notify', v_enabled AND coalesce(v_explicit -> 'notify', 'true'::jsonb) <> 'false'::jsonb,
      'include_unmatched', v_enabled AND coalesce(v_explicit -> 'include_unmatched', 'true'::jsonb) <> 'false'::jsonb,
      'scope', v_scope,
      'view_conditions', v_conditions,
      'rules', CASE WHEN jsonb_typeof(v_explicit -> 'rules') = 'array' THEN v_explicit -> 'rules' ELSE '[]'::jsonb END
    );
  END IF;

  -- Backward-compatible derivation from legacy __communications and voip_call_reports
  IF v_channel = 'sms' THEN
    v_enabled := v_can_root AND coalesce(v_fields -> 'use_sms', 'true'::jsonb) <> 'false'::jsonb;
    v_send := v_enabled AND v_can_edit;
    v_manage := false;
    v_scope := 'all';
    v_conditions := jsonb_build_object('conditions_all', '[]'::jsonb, 'conditions_any', '[]'::jsonb);
  ELSIF v_channel = 'voip' THEN
    v_voip := coalesce(v_perms -> 'voip_call_reports', '{}'::jsonb);
    v_enabled := v_can_root
      AND coalesce(v_fields -> 'use_voip', 'true'::jsonb) <> 'false'::jsonb
      AND coalesce(v_voip -> 'view', 'true'::jsonb) <> 'false'::jsonb;
    v_send := v_enabled AND v_can_edit;
    v_manage := false;
    v_scope := coalesce(nullif(trim(v_voip ->> 'record_scope'), ''), 'all');
    IF v_scope NOT IN ('all', 'own', 'team', 'subtree') THEN v_scope := 'all'; END IF;
    v_conditions := CASE
      WHEN jsonb_typeof(v_voip -> 'view_conditions') = 'object' THEN v_voip -> 'view_conditions'
      ELSE jsonb_build_object('conditions_all', '[]'::jsonb, 'conditions_any', '[]'::jsonb)
    END;
  ELSIF v_channel IN ('whatsapp', 'bot_group', 'bot_direct') THEN
    v_enabled := v_can_root AND coalesce(v_fields -> 'use_bot_channels', 'true'::jsonb) <> 'false'::jsonb;
    v_send := v_enabled AND v_can_edit;
    v_manage := v_enabled AND v_can_edit AND (
      coalesce(v_fields -> 'remove_bot_direct', 'false'::jsonb) = 'true'::jsonb
      OR coalesce(v_fields -> 'block_bot_direct', 'false'::jsonb) = 'true'::jsonb
    );
    v_scope := CASE WHEN v_channel = 'bot_group' AND (v_fields ->> 'bot_group_access') = 'all' THEN 'all' ELSE 'all' END;
    v_conditions := jsonb_build_object('conditions_all', '[]'::jsonb, 'conditions_any', '[]'::jsonb);
  ELSIF v_channel = 'email' THEN
    v_enabled := v_can_root AND coalesce(v_fields -> 'use_email', 'true'::jsonb) <> 'false'::jsonb;
    v_send := v_enabled AND v_can_edit AND coalesce(v_fields -> 'send_email', 'true'::jsonb) <> 'false'::jsonb;
    v_manage := false;
    v_scope := 'all';
    v_conditions := jsonb_build_object('conditions_all', '[]'::jsonb, 'conditions_any', '[]'::jsonb);
  ELSIF v_channel = 'internal_groups' THEN
    v_enabled := v_can_root AND coalesce(v_fields -> 'panel_access', 'true'::jsonb) <> 'false'::jsonb;
    v_send := v_enabled AND v_can_edit AND coalesce(v_fields -> 'send_internal', 'true'::jsonb) <> 'false'::jsonb;
    v_manage := v_enabled AND v_can_edit AND coalesce(v_fields -> 'manage_groups', 'true'::jsonb) <> 'false'::jsonb;
    v_scope := 'all';
    v_conditions := jsonb_build_object('conditions_all', '[]'::jsonb, 'conditions_any', '[]'::jsonb);
  ELSIF v_channel = 'instagram' THEN
    v_enabled := v_can_root;
    v_send := v_enabled AND v_can_edit;
    v_manage := false;
    v_scope := 'all';
    v_conditions := jsonb_build_object('conditions_all', '[]'::jsonb, 'conditions_any', '[]'::jsonb);
  ELSE
    v_enabled := false;
    v_send := false;
    v_manage := false;
    v_scope := 'own';
    v_conditions := jsonb_build_object('conditions_all', '[]'::jsonb, 'conditions_any', '[]'::jsonb);
  END IF;

  RETURN jsonb_build_object(
    'enabled', v_enabled,
    'view_inbound', v_enabled,
    'view_outbound', v_enabled,
    'send', v_send,
    'manage', v_manage,
    'notify', v_enabled,
    'include_unmatched', v_enabled,
    'scope', v_scope,
    'view_conditions', v_conditions,
    'rules', '[]'::jsonb
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.kalam_resolve_channel_policy(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kalam_resolve_channel_policy(uuid, uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.kalam_eval_simple_channel_condition(
  p_condition jsonb,
  p_tags text[],
  p_direction text,
  p_module_id text,
  p_extra jsonb
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = 'public'
AS $function$
DECLARE
  v_field text := lower(trim(coalesce(p_condition ->> 'field', '')));
  v_op text := lower(trim(coalesce(p_condition ->> 'operator', 'eq')));
  v_val jsonb := p_condition -> 'value';
  v_str_val text := '';
  v_actual text := '';
  v_arr text[] := coalesce(p_tags, '{}'::text[]);
  v_match_vals text[] := '{}'::text[];
BEGIN
  IF v_field = '' THEN RETURN true; END IF;

  IF jsonb_typeof(v_val) = 'array' THEN
    SELECT coalesce(array_agg(lower(trim(x))), '{}'::text[])
    INTO v_match_vals
    FROM jsonb_array_elements_text(v_val) AS x
    WHERE trim(x) <> '';
  ELSIF v_val IS NOT NULL AND jsonb_typeof(v_val) <> 'null' THEN
    v_str_val := lower(trim(coalesce(v_val #>> '{}', '')));
    IF v_str_val <> '' THEN
      v_match_vals := ARRAY[v_str_val];
    END IF;
  END IF;

  IF v_field IN ('tags', 'customer_tags', 'conversation_tags', 'page_tags') THEN
    SELECT coalesce(array_agg(lower(trim(t))), '{}'::text[]) INTO v_arr FROM unnest(v_arr) AS t WHERE trim(t) <> '';
    IF v_op IN ('is_null', 'empty') THEN RETURN array_length(v_arr, 1) IS NULL; END IF;
    IF v_op IN ('not_null', 'not_empty') THEN RETURN coalesce(array_length(v_arr, 1), 0) > 0; END IF;
    IF v_op IN ('contains', 'in', 'eq') THEN
      RETURN EXISTS (SELECT 1 FROM unnest(v_match_vals) mv WHERE mv = ANY(v_arr));
    ELSIF v_op IN ('not_contains', 'not_in', 'neq') THEN
      RETURN NOT EXISTS (SELECT 1 FROM unnest(v_match_vals) mv WHERE mv = ANY(v_arr));
    END IF;
    RETURN true;
  END IF;

  v_actual := CASE v_field
    WHEN 'direction' THEN lower(trim(coalesce(p_direction, '')))
    WHEN 'module_id' THEN lower(trim(coalesce(p_module_id, '')))
    ELSE lower(trim(coalesce(p_extra ->> v_field, '')))
  END;

  IF v_op = 'is_null' THEN RETURN v_actual = ''; END IF;
  IF v_op = 'not_null' THEN RETURN v_actual <> ''; END IF;
  IF v_op = 'eq' THEN RETURN v_actual = v_str_val; END IF;
  IF v_op = 'neq' THEN RETURN v_actual <> v_str_val; END IF;
  IF v_op = 'contains' THEN RETURN v_str_val = '' OR position(v_str_val IN v_actual) > 0; END IF;
  IF v_op = 'not_contains' THEN RETURN v_str_val = '' OR position(v_str_val IN v_actual) = 0; END IF;
  IF v_op = 'in' THEN RETURN v_actual = ANY(v_match_vals); END IF;
  IF v_op = 'not_in' THEN RETURN NOT (v_actual = ANY(v_match_vals)); END IF;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.kalam_matches_channel_rule(
  p_rule jsonb,
  p_user_id uuid,
  p_role_id uuid,
  p_dir text,
  p_for_notify boolean,
  p_module_id text,
  p_record_id uuid,
  p_tags text[],
  p_extra jsonb
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  v_rule_dir text := lower(trim(coalesce(p_rule ->> 'direction', 'all')));
  v_scope text := coalesce(nullif(trim(p_rule ->> 'scope'), ''), 'all');
  v_conds jsonb := coalesce(p_rule -> 'view_conditions', '{}'::jsonb);
  v_all jsonb := CASE WHEN jsonb_typeof(v_conds -> 'conditions_all') = 'array' THEN v_conds -> 'conditions_all' ELSE '[]'::jsonb END;
  v_any jsonb := CASE WHEN jsonb_typeof(v_conds -> 'conditions_any') = 'array' THEN v_conds -> 'conditions_any' ELSE '[]'::jsonb END;
  v_cond jsonb;
  v_any_matched boolean := false;
BEGIN
  IF v_rule_dir <> 'all' THEN
    IF v_rule_dir = 'inbound' AND p_dir NOT IN ('inbound', 'incoming') THEN RETURN false; END IF;
    IF v_rule_dir = 'outbound' AND p_dir NOT IN ('outbound', 'outgoing') THEN RETURN false; END IF;
  END IF;

  IF p_for_notify AND coalesce(p_rule -> 'notify', 'true'::jsonb) <> 'true'::jsonb THEN
    RETURN false;
  END IF;

  IF p_record_id IS NULL AND coalesce(p_rule -> 'include_unmatched', 'true'::jsonb) <> 'true'::jsonb THEN
    RETURN false;
  END IF;

  IF v_scope <> 'all' AND p_record_id IS NOT NULL THEN
    IF (p_extra ? 'assignee_id') OR (p_extra ? 'created_by') THEN
      IF v_scope = 'own' THEN
        IF coalesce(p_extra ->> 'assignee_id', '') <> p_user_id::text
           AND coalesce(p_extra ->> 'created_by', '') <> p_user_id::text THEN
          RETURN false;
        END IF;
      ELSIF v_scope = 'team' THEN
        IF coalesce(p_extra ->> 'assignee_id', '') <> p_user_id::text
           AND coalesce(p_extra ->> 'assignee_role_id', '') <> p_role_id::text THEN
          RETURN false;
        END IF;
      END IF;
    END IF;
  END IF;

  FOR v_cond IN SELECT * FROM jsonb_array_elements(v_all) LOOP
    IF NOT public.kalam_eval_simple_channel_condition(v_cond, p_tags, p_dir, p_module_id, coalesce(p_extra, '{}'::jsonb)) THEN
      RETURN false;
    END IF;
  END LOOP;

  IF jsonb_array_length(v_any) > 0 THEN
    v_any_matched := false;
    FOR v_cond IN SELECT * FROM jsonb_array_elements(v_any) LOOP
      IF public.kalam_eval_simple_channel_condition(v_cond, p_tags, p_dir, p_module_id, coalesce(p_extra, '{}'::jsonb)) THEN
        v_any_matched := true;
        EXIT;
      END IF;
    END LOOP;
    IF NOT v_any_matched THEN
      RETURN false;
    END IF;
  END IF;

  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.kalam_can_access_channel_event(
  p_org_id uuid,
  p_channel text,
  p_direction text DEFAULT 'inbound',
  p_for_notify boolean DEFAULT false,
  p_module_id text DEFAULT NULL,
  p_record_id uuid DEFAULT NULL,
  p_tags text[] DEFAULT NULL,
  p_extra jsonb DEFAULT '{}'::jsonb
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_current_org uuid := public.current_org_id();
  v_role_id uuid;
  v_policy jsonb;
  v_dir text := lower(trim(coalesce(p_direction, 'inbound')));
  v_rules jsonb;
  v_rule jsonb;
BEGIN
  -- Fail-closed tenant & authentication guard
  IF v_user_id IS NULL OR v_current_org IS NULL OR p_org_id IS NULL OR p_org_id IS DISTINCT FROM v_current_org THEN
    RETURN false;
  END IF;

  SELECT m.role_id INTO v_role_id
  FROM public.user_organization_memberships m
  WHERE m.user_id = v_user_id AND m.org_id = p_org_id AND m.is_active
  LIMIT 1;

  IF v_role_id IS NULL THEN
    RETURN false;
  END IF;

  v_policy := public.kalam_resolve_channel_policy(p_org_id, v_role_id, p_channel);
  IF coalesce(v_policy -> 'enabled', 'false'::jsonb) <> 'true'::jsonb THEN
    RETURN false;
  END IF;

  IF v_dir IN ('inbound', 'incoming') AND coalesce(v_policy -> 'view_inbound', 'false'::jsonb) <> 'true'::jsonb THEN
    RETURN false;
  END IF;
  IF v_dir IN ('outbound', 'outgoing') AND coalesce(v_policy -> 'view_outbound', 'false'::jsonb) <> 'true'::jsonb THEN
    RETURN false;
  END IF;
  IF p_for_notify AND coalesce(v_policy -> 'notify', 'false'::jsonb) <> 'true'::jsonb THEN
    RETURN false;
  END IF;

  -- Multi-rule OR mode when rules[] is populated
  v_rules := CASE WHEN jsonb_typeof(v_policy -> 'rules') = 'array' THEN v_policy -> 'rules' ELSE '[]'::jsonb END;
  IF jsonb_array_length(v_rules) > 0 THEN
    FOR v_rule IN SELECT * FROM jsonb_array_elements(v_rules) LOOP
      IF public.kalam_matches_channel_rule(v_rule, v_user_id, v_role_id, v_dir, p_for_notify, p_module_id, p_record_id, p_tags, coalesce(p_extra, '{}'::jsonb)) THEN
        RETURN true;
      END IF;
    END LOOP;
    RETURN false;
  END IF;

  RETURN public.kalam_matches_channel_rule(
    jsonb_build_object(
      'direction', 'all',
      'scope', coalesce(nullif(trim(v_policy ->> 'scope'), ''), 'all'),
      'include_unmatched', coalesce(v_policy -> 'include_unmatched', 'true'::jsonb),
      'notify', coalesce(v_policy -> 'notify', 'true'::jsonb),
      'view_conditions', coalesce(v_policy -> 'view_conditions', '{}'::jsonb)
    ),
    v_user_id,
    v_role_id,
    v_dir,
    p_for_notify,
    p_module_id,
    p_record_id,
    p_tags,
    coalesce(p_extra, '{}'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.kalam_can_access_channel_event(uuid, text, text, boolean, text, uuid, text[], jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kalam_can_access_channel_event(uuid, text, text, boolean, text, uuid, text[], jsonb) TO authenticated, service_role;

COMMIT;
