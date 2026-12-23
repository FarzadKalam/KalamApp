-- ============================================================================
-- TazeSystem / KalamApp — Phase 673: Record Approvals System (تأییدیه‌ها)
-- ============================================================================
-- Idempotent, fail-closed multi-tenant approvals table + RPCs + RLS.
-- Reuses public.current_org_id(), public.resolve_record_lock_table_name(),
-- and public.record_lock_target_exists() for strict org scoping.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.record_approvals (
  id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
  org_id uuid DEFAULT public.current_org_id() NOT NULL,
  module_id text NOT NULL,
  record_id uuid NOT NULL,
  round_number integer DEFAULT 1 NOT NULL,
  status text DEFAULT 'pending'::text NOT NULL,
  decision_mode text DEFAULT 'first_response'::text NOT NULL,
  approver_targets jsonb DEFAULT '[]'::jsonb NOT NULL,
  override_manager_targets jsonb DEFAULT '[]'::jsonb NOT NULL,
  resolved_approver_user_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
  resolved_manager_user_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
  decisions jsonb DEFAULT '[]'::jsonb NOT NULL,
  edit_mode text DEFAULT 'disabled'::text NOT NULL,
  editable_fields jsonb DEFAULT '[]'::jsonb NOT NULL,
  request_reason text,
  decision_note text,
  requested_by uuid,
  requested_at timestamp with time zone DEFAULT now() NOT NULL,
  decided_by uuid,
  decided_at timestamp with time zone,
  source_type text DEFAULT 'workflow'::text NOT NULL,
  source_id text,
  source_workflow_id uuid,
  on_approve_actions jsonb DEFAULT '[]'::jsonb NOT NULL,
  on_reject_actions jsonb DEFAULT '[]'::jsonb NOT NULL,
  require_reject_note boolean DEFAULT true NOT NULL,
  metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT record_approvals_module_id_check CHECK (btrim(module_id) <> ''::text),
  CONSTRAINT record_approvals_status_check CHECK (status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'canceled'::text])),
  CONSTRAINT record_approvals_decision_mode_check CHECK (decision_mode = ANY (ARRAY['first_response'::text, 'all_approvers'::text])),
  CONSTRAINT record_approvals_edit_mode_check CHECK (edit_mode = ANY (ARRAY['disabled'::text, 'role_based'::text, 'specific_fields'::text])),
  CONSTRAINT record_approvals_source_type_check CHECK (source_type = ANY (ARRAY['manual'::text, 'workflow'::text, 'process_automation'::text, 'system'::text]))
);

-- Indexes for scalable per-org queries
CREATE INDEX IF NOT EXISTS idx_record_approvals_org_module_record_created
  ON public.record_approvals (org_id, module_id, record_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_record_approvals_org_status_created
  ON public.record_approvals (org_id, status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_record_approvals_one_pending_per_record
  ON public.record_approvals (org_id, module_id, record_id)
  WHERE status = 'pending'::text;

CREATE INDEX IF NOT EXISTS idx_record_approvals_approver_users_gin
  ON public.record_approvals USING gin (resolved_approver_user_ids);

CREATE INDEX IF NOT EXISTS idx_record_approvals_manager_users_gin
  ON public.record_approvals USING gin (resolved_manager_user_ids);

-- Fail-closed RLS: org members may only read rows belonging to their org.
-- All writes go through security definer RPCs below.
ALTER TABLE public.record_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_record_approvals_org_select ON public.record_approvals;
CREATE POLICY p_record_approvals_org_select
  ON public.record_approvals
  FOR SELECT
  TO authenticated
  USING (org_id = public.current_org_id());

REVOKE INSERT, UPDATE, DELETE ON public.record_approvals FROM anon, authenticated;
GRANT SELECT ON public.record_approvals TO authenticated;

-- Realtime support (idempotent)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'record_approvals'
     )
  THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.record_approvals';
  END IF;
EXCEPTION
  WHEN OTHERS THEN NULL;
END $$;

-- ============================================================================
-- Helper functions
-- ============================================================================

CREATE OR REPLACE FUNCTION public.approval_user_is_org_admin(p_org_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.org_id = p_org_id
      AND p.id = p_user_id
      AND lower(coalesce(p.role, '')) IN ('super_admin', 'admin')
  );
$$;

CREATE OR REPLACE FUNCTION public.resolve_approval_target_user_ids(p_org_id uuid, p_targets jsonb)
RETURNS uuid[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_ids uuid[] := '{}'::uuid[];
BEGIN
  IF p_org_id IS NULL OR p_targets IS NULL OR jsonb_typeof(p_targets) <> 'array' THEN
    RETURN '{}'::uuid[];
  END IF;

  SELECT coalesce(array_agg(DISTINCT uid), '{}'::uuid[])
    INTO v_user_ids
  FROM (
    SELECT p.id AS uid
    FROM jsonb_array_elements(p_targets) AS t(item)
    JOIN public.profiles p
      ON p.org_id = p_org_id
     AND (
       (coalesce(t.item->>'type', '') = 'user' AND p.id::text = btrim(coalesce(t.item->>'id', '')))
       OR (coalesce(t.item->>'type', '') = 'role' AND p.role_id::text = btrim(coalesce(t.item->>'id', '')))
     )
    WHERE btrim(coalesce(t.item->>'id', '')) <> ''
  ) sub;

  RETURN coalesce(v_user_ids, '{}'::uuid[]);
END;
$$;

CREATE OR REPLACE FUNCTION public.user_matches_approval_targets(p_org_id uuid, p_user_id uuid, p_targets jsonb)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_org_id IS NULL OR p_user_id IS NULL OR p_targets IS NULL OR jsonb_typeof(p_targets) <> 'array'
      THEN false
    ELSE EXISTS (
      SELECT 1
      FROM jsonb_array_elements(p_targets) AS t(item)
      LEFT JOIN public.profiles p
        ON p.id = p_user_id
       AND p.org_id = p_org_id
      WHERE (
        coalesce(t.item->>'type', '') = 'user'
        AND p_user_id::text = btrim(coalesce(t.item->>'id', ''))
        AND p.id IS NOT NULL
      ) OR (
        coalesce(t.item->>'type', '') = 'role'
        AND p.role_id::text = btrim(coalesce(t.item->>'id', ''))
        AND btrim(coalesce(t.item->>'id', '')) <> ''
      )
    )
  END;
$$;

-- ============================================================================
-- RPC: get_record_approval_map
-- Returns the effective approval state (pending preferred, else latest) per record.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_record_approval_map(
  p_module_id text,
  p_record_ids uuid[]
)
RETURNS SETOF public.record_approvals
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT ON (ra.record_id) ra.*
  FROM public.record_approvals ra
  WHERE ra.org_id = public.current_org_id()
    AND ra.record_id = ANY(coalesce(p_record_ids, '{}'::uuid[]))
    AND (
      ra.module_id = btrim(coalesce(p_module_id, ''))
      OR ra.metadata ->> 'table_name' = public.resolve_record_lock_table_name(p_module_id)
    )
  ORDER BY
    ra.record_id,
    CASE WHEN ra.status = 'pending'::text THEN 0 ELSE 1 END,
    ra.created_at DESC;
$$;

-- ============================================================================
-- RPC: request_record_approval
-- ============================================================================

CREATE OR REPLACE FUNCTION public.request_record_approval(
  p_module_id text,
  p_record_id uuid,
  p_approver_targets jsonb,
  p_override_manager_targets jsonb DEFAULT '[]'::jsonb,
  p_decision_mode text DEFAULT 'first_response'::text,
  p_edit_mode text DEFAULT 'disabled'::text,
  p_editable_fields jsonb DEFAULT '[]'::jsonb,
  p_request_reason text DEFAULT NULL::text,
  p_source_type text DEFAULT 'workflow'::text,
  p_source_id text DEFAULT NULL::text,
  p_source_workflow_id uuid DEFAULT NULL::uuid,
  p_on_approve_actions jsonb DEFAULT '[]'::jsonb,
  p_on_reject_actions jsonb DEFAULT '[]'::jsonb,
  p_require_reject_note boolean DEFAULT true,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS public.record_approvals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id uuid := public.current_org_id();
  v_module_id text := btrim(coalesce(p_module_id, ''));
  v_table_name text := public.resolve_record_lock_table_name(p_module_id);
  v_decision_mode text := CASE WHEN p_decision_mode IN ('first_response', 'all_approvers') THEN p_decision_mode ELSE 'first_response' END;
  v_edit_mode text := CASE WHEN p_edit_mode IN ('disabled', 'role_based', 'specific_fields') THEN p_edit_mode ELSE 'disabled' END;
  v_source_type text := CASE WHEN p_source_type IN ('manual', 'workflow', 'process_automation', 'system') THEN p_source_type ELSE 'workflow' END;
  v_approvers jsonb := CASE WHEN p_approver_targets IS NOT NULL AND jsonb_typeof(p_approver_targets) = 'array' THEN p_approver_targets ELSE '[]'::jsonb END;
  v_managers jsonb := CASE WHEN p_override_manager_targets IS NOT NULL AND jsonb_typeof(p_override_manager_targets) = 'array' THEN p_override_manager_targets ELSE '[]'::jsonb END;
  v_resolved_approvers uuid[];
  v_resolved_managers uuid[];
  v_round integer := 1;
  v_row public.record_approvals;
BEGIN
  IF v_org_id IS NULL OR auth.uid() IS NULL THEN
    RAISE EXCEPTION 'دسترسی سازمانی معتبر برای ثبت درخواست تایید پیدا نشد.';
  END IF;
  IF v_module_id = '' OR p_record_id IS NULL THEN
    RAISE EXCEPTION 'رکورد انتخاب‌شده برای درخواست تایید معتبر نیست.';
  END IF;
  IF NOT public.record_lock_target_exists(v_module_id, p_record_id, v_org_id) THEN
    RAISE EXCEPTION 'رکورد انتخاب‌شده در این سازمان پیدا نشد.';
  END IF;
  IF jsonb_array_length(v_approvers) = 0 THEN
    RAISE EXCEPTION 'حداقل یک تاییدکننده برای درخواست تایید باید مشخص شود.';
  END IF;

  v_resolved_approvers := public.resolve_approval_target_user_ids(v_org_id, v_approvers);
  v_resolved_managers := public.resolve_approval_target_user_ids(v_org_id, v_managers);

  -- Cancel any previously pending round on the same record to preserve history cleanly
  UPDATE public.record_approvals
     SET status = 'canceled'::text,
         decision_note = coalesce(nullif(decision_note, ''), 'جایگزین‌شده با درخواست تایید جدید'),
         decided_by = auth.uid(),
         decided_at = now(),
         updated_at = now()
   WHERE org_id = v_org_id
     AND module_id = v_module_id
     AND record_id = p_record_id
     AND status = 'pending'::text;

  SELECT coalesce(max(round_number), 0) + 1
    INTO v_round
    FROM public.record_approvals
   WHERE org_id = v_org_id
     AND module_id = v_module_id
     AND record_id = p_record_id;

  INSERT INTO public.record_approvals (
    org_id,
    module_id,
    record_id,
    round_number,
    status,
    decision_mode,
    approver_targets,
    override_manager_targets,
    resolved_approver_user_ids,
    resolved_manager_user_ids,
    decisions,
    edit_mode,
    editable_fields,
    request_reason,
    requested_by,
    requested_at,
    source_type,
    source_id,
    source_workflow_id,
    on_approve_actions,
    on_reject_actions,
    require_reject_note,
    metadata
  ) VALUES (
    v_org_id,
    v_module_id,
    p_record_id,
    v_round,
    'pending'::text,
    v_decision_mode,
    v_approvers,
    v_managers,
    v_resolved_approvers,
    v_resolved_managers,
    '[]'::jsonb,
    v_edit_mode,
    CASE WHEN p_editable_fields IS NOT NULL AND jsonb_typeof(p_editable_fields) = 'array' THEN p_editable_fields ELSE '[]'::jsonb END,
    nullif(btrim(coalesce(p_request_reason, '')), ''),
    auth.uid(),
    now(),
    v_source_type,
    nullif(btrim(coalesce(p_source_id, '')), ''),
    p_source_workflow_id,
    CASE WHEN p_on_approve_actions IS NOT NULL AND jsonb_typeof(p_on_approve_actions) = 'array' THEN p_on_approve_actions ELSE '[]'::jsonb END,
    CASE WHEN p_on_reject_actions IS NOT NULL AND jsonb_typeof(p_on_reject_actions) = 'array' THEN p_on_reject_actions ELSE '[]'::jsonb END,
    coalesce(p_require_reject_note, true),
    coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object('table_name', v_table_name)
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- ============================================================================
-- RPC: decide_record_approval
-- Handles approve, reject, cancel, and override decisions with full history.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.decide_record_approval(
  p_approval_id uuid,
  p_decision text,
  p_note text DEFAULT NULL::text,
  p_is_override boolean DEFAULT false
)
RETURNS public.record_approvals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id uuid := public.current_org_id();
  v_user_id uuid := auth.uid();
  v_decision text := btrim(coalesce(p_decision, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_row public.record_approvals;
  v_is_admin boolean := false;
  v_is_approver boolean := false;
  v_is_manager boolean := false;
  v_user_role_id uuid;
  v_decisions jsonb;
  v_new_entry jsonb;
  v_next_status text;
  v_all_satisfied boolean := true;
  v_target jsonb;
  v_target_type text;
  v_target_id text;
  v_target_approved boolean;
BEGIN
  IF v_org_id IS NULL OR v_user_id IS NULL THEN
    RAISE EXCEPTION 'دسترسی سازمانی معتبر برای ثبت تصمیم تاییدیه پیدا نشد.';
  END IF;
  IF v_decision NOT IN ('approved', 'rejected', 'canceled') THEN
    RAISE EXCEPTION 'نوع تصمیم تاییدیه معتبر نیست.';
  END IF;

  SELECT * INTO v_row
    FROM public.record_approvals
   WHERE id = p_approval_id
     AND org_id = v_org_id
   FOR UPDATE;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'درخواست تایید موردنظر در این سازمان پیدا نشد.';
  END IF;
  IF v_row.status <> 'pending'::text THEN
    RAISE EXCEPTION 'این درخواست تایید دیگر در وضعیت انتظار نیست.';
  END IF;

  v_is_admin := public.approval_user_is_org_admin(v_org_id, v_user_id);
  v_is_approver := public.user_matches_approval_targets(v_org_id, v_user_id, v_row.approver_targets);
  v_is_manager := public.user_matches_approval_targets(v_org_id, v_user_id, v_row.override_manager_targets);

  IF v_decision = 'canceled' THEN
    IF NOT (v_is_admin OR v_is_manager) THEN
      RAISE EXCEPTION 'فقط مدیران تاییدیه یا مدیر سازمان اجازه لغو این درخواست را دارند.';
    END IF;
  ELSIF coalesce(p_is_override, false) THEN
    IF NOT (v_is_admin OR v_is_manager) THEN
      RAISE EXCEPTION 'اجازه دور زدن این تاییدیه را ندارید.';
    END IF;
  ELSE
    IF NOT (v_is_approver OR v_is_manager) THEN
      RAISE EXCEPTION 'شما در فهرست تاییدکنندگان این رکورد نیستید.';
    END IF;
  END IF;

  IF v_decision = 'rejected' AND v_row.require_reject_note AND v_note IS NULL THEN
    RAISE EXCEPTION 'ثبت یادداشت برای رد تاییدیه الزامی است.';
  END IF;

  SELECT role_id INTO v_user_role_id
    FROM public.profiles
   WHERE id = v_user_id AND org_id = v_org_id
   LIMIT 1;

  v_new_entry := jsonb_build_object(
    'user_id', v_user_id,
    'role_id', v_user_role_id,
    'decision', v_decision,
    'note', v_note,
    'decided_at', now(),
    'via_override', coalesce(p_is_override, false) OR (v_decision = 'canceled') OR (NOT v_is_approver AND (v_is_manager OR v_is_admin))
  );

  -- Replace any prior vote by the same user within this round
  SELECT coalesce(jsonb_agg(item), '[]'::jsonb)
    INTO v_decisions
    FROM jsonb_array_elements(coalesce(v_row.decisions, '[]'::jsonb)) AS item
   WHERE coalesce(item->>'user_id', '') <> v_user_id::text;

  v_decisions := v_decisions || jsonb_build_array(v_new_entry);

  IF v_decision IN ('rejected', 'canceled') THEN
    v_next_status := v_decision;
  ELSIF coalesce(p_is_override, false) OR v_row.decision_mode = 'first_response'::text THEN
    v_next_status := 'approved'::text;
  ELSE
    -- all_approvers: each direct user target must approve; each role target needs >= 1 member approval
    v_all_satisfied := true;
    FOR v_target IN SELECT * FROM jsonb_array_elements(coalesce(v_row.approver_targets, '[]'::jsonb))
    LOOP
      v_target_type := coalesce(v_target->>'type', '');
      v_target_id := btrim(coalesce(v_target->>'id', ''));
      IF v_target_id = '' THEN
        CONTINUE;
      END IF;

      IF v_target_type = 'user' THEN
        SELECT EXISTS (
          SELECT 1 FROM jsonb_array_elements(v_decisions) AS d
          WHERE d->>'decision' = 'approved'
            AND d->>'user_id' = v_target_id
        ) INTO v_target_approved;
      ELSIF v_target_type = 'role' THEN
        SELECT EXISTS (
          SELECT 1 FROM jsonb_array_elements(v_decisions) AS d
          WHERE d->>'decision' = 'approved'
            AND d->>'role_id' = v_target_id
        ) INTO v_target_approved;
      ELSE
        v_target_approved := true;
      END IF;

      IF NOT coalesce(v_target_approved, false) THEN
        v_all_satisfied := false;
        EXIT;
      END IF;
    END LOOP;

    v_next_status := CASE WHEN v_all_satisfied THEN 'approved'::text ELSE 'pending'::text END;
  END IF;

  UPDATE public.record_approvals
     SET decisions = v_decisions,
         status = v_next_status,
         decision_note = CASE WHEN v_next_status <> 'pending'::text THEN coalesce(v_note, decision_note) ELSE decision_note END,
         decided_by = CASE WHEN v_next_status <> 'pending'::text THEN v_user_id ELSE decided_by END,
         decided_at = CASE WHEN v_next_status <> 'pending'::text THEN now() ELSE decided_at END,
         updated_at = now()
   WHERE id = v_row.id
   RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- ============================================================================
-- RPC: list_my_pending_approvals
-- Returns pending approvals actionable by the current user (or org admin).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.list_my_pending_approvals(p_limit integer DEFAULT 50)
RETURNS SETOF public.record_approvals
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ra.*
  FROM public.record_approvals ra
  WHERE ra.org_id = public.current_org_id()
    AND ra.status = 'pending'::text
    AND (
      auth.uid() = ANY(ra.resolved_approver_user_ids)
      OR auth.uid() = ANY(ra.resolved_manager_user_ids)
      OR public.approval_user_is_org_admin(ra.org_id, auth.uid())
    )
  ORDER BY ra.requested_at DESC
  LIMIT greatest(1, least(coalesce(p_limit, 50), 200));
$$;

GRANT EXECUTE ON FUNCTION public.get_record_approval_map(text, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_record_approval(text, uuid, jsonb, jsonb, text, text, jsonb, text, text, text, uuid, jsonb, jsonb, boolean, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_record_approval(uuid, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_my_pending_approvals(integer) TO authenticated;
