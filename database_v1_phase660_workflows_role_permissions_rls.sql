-- =============================================================================
-- Kalamapp / TazeSystem Database Migration - Phase 660
-- Align public.workflows RLS policies with role-based __workflows permissions
-- Safe to run multiple times (idempotent).
-- =============================================================================

ALTER TABLE public.workflows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_workflows_org_all ON public.workflows;
DROP POLICY IF EXISTS p_workflows_select_scoped ON public.workflows;
DROP POLICY IF EXISTS p_workflows_insert_manage ON public.workflows;
DROP POLICY IF EXISTS p_workflows_update_manage ON public.workflows;
DROP POLICY IF EXISTS p_workflows_delete_manage ON public.workflows;

CREATE POLICY p_workflows_select_scoped
ON public.workflows
FOR SELECT
TO authenticated
USING (
  org_id = public.current_org_id()
  AND (
    CASE
      WHEN agent_task_config IS NOT NULL THEN (
        created_by = auth.uid()
        OR public.current_user_has_role_permission_entry('__workflows', 'view', NULL, true)
        OR public.current_user_has_role_permission_entry('__ai_agents', 'edit', NULL, true)
      )
      WHEN COALESCE(scope_type, 'standard') = 'process_activator' THEN (
        public.current_user_has_role_permission_entry('__workflows', 'view', NULL, true)
        OR public.current_user_has_role_permission_entry('process_templates', 'view', NULL, true)
      )
      WHEN module_id = 'instagram_interaction_events' THEN (
        public.current_user_has_role_permission_entry('__workflows', 'view', NULL, true)
        OR public.current_user_has_role_permission_entry('__communications', 'view', NULL, true)
      )
      ELSE (
        public.current_user_has_role_permission_entry('__workflows', 'view', NULL, true)
        OR (
          agent_key IS NOT NULL
          AND public.current_user_has_role_permission_entry('__ai_agents', 'view', NULL, true)
        )
      )
    END
  )
);

CREATE POLICY p_workflows_insert_manage
ON public.workflows
FOR INSERT
TO authenticated
WITH CHECK (
  org_id = public.current_org_id()
  AND (
    CASE
      WHEN agent_task_config IS NOT NULL THEN (
        created_by = auth.uid()
        OR public.current_user_has_role_permission_entry('__workflows', 'edit', NULL, true)
        OR public.current_user_has_role_permission_entry('__ai_agents', 'edit', NULL, true)
      )
      WHEN COALESCE(scope_type, 'standard') = 'process_activator' THEN (
        public.current_user_has_role_permission_entry('__workflows', 'edit', NULL, true)
        OR public.current_user_has_role_permission_entry('process_templates', 'edit', NULL, true)
      )
      WHEN module_id = 'instagram_interaction_events' THEN (
        public.current_user_has_role_permission_entry('__workflows', 'edit', NULL, true)
        OR public.current_user_has_role_permission_entry('__communications', 'edit', NULL, true)
      )
      ELSE public.current_user_has_role_permission_entry('__workflows', 'edit', NULL, true)
    END
  )
);

CREATE POLICY p_workflows_update_manage
ON public.workflows
FOR UPDATE
TO authenticated
USING (
  org_id = public.current_org_id()
  AND (
    CASE
      WHEN agent_task_config IS NOT NULL THEN (
        created_by = auth.uid()
        OR public.current_user_has_role_permission_entry('__workflows', 'edit', NULL, true)
        OR public.current_user_has_role_permission_entry('__ai_agents', 'edit', NULL, true)
      )
      WHEN COALESCE(scope_type, 'standard') = 'process_activator' THEN (
        public.current_user_has_role_permission_entry('__workflows', 'edit', NULL, true)
        OR public.current_user_has_role_permission_entry('process_templates', 'edit', NULL, true)
      )
      WHEN module_id = 'instagram_interaction_events' THEN (
        public.current_user_has_role_permission_entry('__workflows', 'edit', NULL, true)
        OR public.current_user_has_role_permission_entry('__communications', 'edit', NULL, true)
      )
      ELSE public.current_user_has_role_permission_entry('__workflows', 'edit', NULL, true)
    END
  )
)
WITH CHECK (
  org_id = public.current_org_id()
  AND (
    CASE
      WHEN agent_task_config IS NOT NULL THEN (
        created_by = auth.uid()
        OR public.current_user_has_role_permission_entry('__workflows', 'edit', NULL, true)
        OR public.current_user_has_role_permission_entry('__ai_agents', 'edit', NULL, true)
      )
      WHEN COALESCE(scope_type, 'standard') = 'process_activator' THEN (
        public.current_user_has_role_permission_entry('__workflows', 'edit', NULL, true)
        OR public.current_user_has_role_permission_entry('process_templates', 'edit', NULL, true)
      )
      WHEN module_id = 'instagram_interaction_events' THEN (
        public.current_user_has_role_permission_entry('__workflows', 'edit', NULL, true)
        OR public.current_user_has_role_permission_entry('__communications', 'edit', NULL, true)
      )
      ELSE public.current_user_has_role_permission_entry('__workflows', 'edit', NULL, true)
    END
  )
);

CREATE POLICY p_workflows_delete_manage
ON public.workflows
FOR DELETE
TO authenticated
USING (
  org_id = public.current_org_id()
  AND (
    CASE
      WHEN agent_task_config IS NOT NULL THEN (
        created_by = auth.uid()
        OR public.current_user_has_role_permission_entry('__workflows', 'delete', NULL, true)
        OR public.current_user_has_role_permission_entry('__ai_agents', 'edit', NULL, true)
      )
      WHEN COALESCE(scope_type, 'standard') = 'process_activator' THEN (
        public.current_user_has_role_permission_entry('__workflows', 'delete', NULL, true)
        OR public.current_user_has_role_permission_entry('process_templates', 'delete', NULL, true)
      )
      WHEN module_id = 'instagram_interaction_events' THEN (
        public.current_user_has_role_permission_entry('__workflows', 'delete', NULL, true)
        OR public.current_user_has_role_permission_entry('__communications', 'delete', NULL, true)
      )
      ELSE public.current_user_has_role_permission_entry('__workflows', 'delete', NULL, true)
    END
  )
);
