-- Phase 658: AaaS approval privacy scoping, autonomous action approvals, and persistent in-flight AI thread state

BEGIN;

-- 1. Extend ai_action_logs with explicit approval scope, source type, targeted approvers, and expiry
ALTER TABLE public.ai_action_logs
  ADD COLUMN IF NOT EXISTS approval_scope text NOT NULL DEFAULT 'interactive_chat',
  ADD COLUMN IF NOT EXISTS source_type text NOT NULL DEFAULT 'chat',
  ADD COLUMN IF NOT EXISTS approver_user_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  ADD COLUMN IF NOT EXISTS approver_role_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  ADD COLUMN IF NOT EXISTS expires_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ai_action_logs_approval_scope_check'
      AND conrelid = 'public.ai_action_logs'::regclass
  ) THEN
    ALTER TABLE public.ai_action_logs
      ADD CONSTRAINT ai_action_logs_approval_scope_check
      CHECK (approval_scope = ANY (ARRAY['interactive_chat'::text, 'autonomous_action'::text]));
  END IF;
END $$;

-- Backfill existing autonomous/background/workflow action logs
UPDATE public.ai_action_logs
SET
  approval_scope = 'autonomous_action',
  source_type = CASE
    WHEN channel = 'background' THEN 'background_agent'
    WHEN channel = 'workflow' OR action_type = 'workflow_ai_prompt' THEN 'workflow_automation'
    ELSE 'background_agent'
  END
WHERE approval_scope = 'interactive_chat'
  AND (
    channel IN ('background', 'workflow')
    OR action_type = 'workflow_ai_prompt'
    OR (thread_id IS NULL AND created_by IS NULL)
  );

UPDATE public.ai_action_logs
SET source_type = 'staff_bot'
WHERE approval_scope = 'interactive_chat'
  AND source_type = 'chat'
  AND channel = 'staff_bot';

CREATE INDEX IF NOT EXISTS idx_ai_action_logs_org_scope_status_created
  ON public.ai_action_logs (org_id, approval_scope, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_action_logs_approver_users_gin
  ON public.ai_action_logs USING gin (approver_user_ids);

CREATE INDEX IF NOT EXISTS idx_ai_action_logs_approver_roles_gin
  ON public.ai_action_logs USING gin (approver_role_ids);

-- 2. Extend ai_threads with persistent in-flight request tracking (ChatGPT/Gemini-like resilience)
ALTER TABLE public.ai_threads
  ADD COLUMN IF NOT EXISTS active_request_status text NOT NULL DEFAULT 'idle',
  ADD COLUMN IF NOT EXISTS active_request_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS active_request_id text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ai_threads_active_request_status_check'
      AND conrelid = 'public.ai_threads'::regclass
  ) THEN
    ALTER TABLE public.ai_threads
      ADD CONSTRAINT ai_threads_active_request_status_check
      CHECK (active_request_status = ANY (ARRAY['idle'::text, 'running'::text, 'failed'::text]));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_ai_threads_org_user_active_req
  ON public.ai_threads (org_id, user_id, active_request_status, updated_at DESC);

-- 3. Helper function to check whether the current authenticated user is an org AI agent manager
CREATE OR REPLACE FUNCTION public.is_current_org_ai_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.org_roles r
      ON r.id = p.role_id
     AND r.org_id = public.current_org_id()
    WHERE p.id = auth.uid()
      AND p.org_id = public.current_org_id()
      AND (
        COALESCE((r.permissions -> '__ai_agents' ->> 'edit')::boolean, false) = true
        OR (
          COALESCE((r.permissions -> '__settings_tabs' ->> 'edit')::boolean, false) = true
          AND COALESCE((r.permissions -> '__settings_tabs' -> 'fields' ->> 'ai')::boolean, true) = true
          AND COALESCE((r.permissions -> '__settings_tabs' -> 'fields' ->> 'ai_settings')::boolean, true) = true
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_current_org_ai_manager() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_current_org_ai_manager() TO authenticated;

-- 4. Harden RLS on public.ai_action_logs (strict separation between interactive_chat and autonomous_action)
ALTER TABLE public.ai_action_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_ai_action_logs_org_all ON public.ai_action_logs;
DROP POLICY IF EXISTS p_ai_action_logs_scoped_select ON public.ai_action_logs;
DROP POLICY IF EXISTS p_ai_action_logs_scoped_insert ON public.ai_action_logs;
DROP POLICY IF EXISTS p_ai_action_logs_scoped_update ON public.ai_action_logs;
DROP POLICY IF EXISTS p_ai_action_logs_scoped_delete ON public.ai_action_logs;

CREATE POLICY p_ai_action_logs_scoped_select
ON public.ai_action_logs
FOR SELECT
TO authenticated
USING (
  org_id = public.current_org_id()
  AND (
    (
      approval_scope = 'interactive_chat'
      AND (
        created_by = auth.uid()
        OR (
          thread_id IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.ai_threads t
            WHERE t.id = ai_action_logs.thread_id
              AND t.org_id = public.current_org_id()
              AND (
                t.user_id = auth.uid()
                OR auth.uid() = ANY (t.shared_user_ids)
                OR EXISTS (
                  SELECT 1
                  FROM public.profiles p
                  WHERE p.id = auth.uid()
                    AND p.org_id = public.current_org_id()
                    AND p.role_id = ANY (t.shared_role_ids)
                )
              )
          )
        )
      )
    )
    OR (
      approval_scope = 'autonomous_action'
      AND (
        created_by = auth.uid()
        OR auth.uid() = ANY (approver_user_ids)
        OR EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE p.id = auth.uid()
            AND p.org_id = public.current_org_id()
            AND p.role_id = ANY (ai_action_logs.approver_role_ids)
        )
        OR public.is_current_org_ai_manager()
      )
    )
  )
);

CREATE POLICY p_ai_action_logs_scoped_insert
ON public.ai_action_logs
FOR INSERT
TO authenticated
WITH CHECK (
  org_id = public.current_org_id()
  AND created_by = auth.uid()
);

CREATE POLICY p_ai_action_logs_scoped_update
ON public.ai_action_logs
FOR UPDATE
TO authenticated
USING (
  org_id = public.current_org_id()
  AND (
    (approval_scope = 'interactive_chat' AND created_by = auth.uid())
    OR (
      approval_scope = 'autonomous_action'
      AND (
        auth.uid() = ANY (approver_user_ids)
        OR EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE p.id = auth.uid()
            AND p.org_id = public.current_org_id()
            AND p.role_id = ANY (ai_action_logs.approver_role_ids)
        )
        OR public.is_current_org_ai_manager()
      )
    )
  )
)
WITH CHECK (
  org_id = public.current_org_id()
);

CREATE POLICY p_ai_action_logs_scoped_delete
ON public.ai_action_logs
FOR DELETE
TO authenticated
USING (
  org_id = public.current_org_id()
  AND approval_scope = 'interactive_chat'
  AND created_by = auth.uid()
);

-- 5. Harden RLS on public.ai_agent_runs (private interactive chat runs stay private to owner/shared thread)
ALTER TABLE public.ai_agent_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_ai_agent_runs_org_read ON public.ai_agent_runs;
DROP POLICY IF EXISTS p_ai_agent_runs_scoped_select ON public.ai_agent_runs;

CREATE POLICY p_ai_agent_runs_scoped_select
ON public.ai_agent_runs
FOR SELECT
TO authenticated
USING (
  org_id = public.current_org_id()
  AND (
    initiated_by = auth.uid()
    OR (
      execution_policy IN ('interactive_chat', 'staff_bot_chat')
      AND thread_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.ai_threads t
        WHERE t.id = ai_agent_runs.thread_id
          AND t.org_id = public.current_org_id()
          AND (
            t.user_id = auth.uid()
            OR auth.uid() = ANY (t.shared_user_ids)
            OR EXISTS (
              SELECT 1
              FROM public.profiles p
              WHERE p.id = auth.uid()
                AND p.org_id = public.current_org_id()
                AND p.role_id = ANY (t.shared_role_ids)
            )
          )
      )
    )
    OR (
      execution_policy NOT IN ('interactive_chat', 'staff_bot_chat')
      AND public.is_current_org_ai_manager()
    )
  )
);

COMMIT;
