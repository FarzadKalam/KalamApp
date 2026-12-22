-- Phase 669: Fix chat_groups INSERT ... RETURNING 403 RLS failure.
-- p_chat_groups_select_targeted previously called kalam_can_access_chat_group(id, org_id),
-- which re-queried public.chat_groups inside a STABLE function snapshot where the newly
-- inserted row is not yet visible during INSERT ... RETURNING.
-- Evaluating access directly against row columns preserves exact tenant/member isolation
-- (fail-closed on null current_org_id() or auth.uid()) and eliminates the self-lookup.

BEGIN;

DROP POLICY IF EXISTS p_chat_groups_select_targeted ON public.chat_groups;

CREATE POLICY p_chat_groups_select_targeted
  ON public.chat_groups
  FOR SELECT
  TO authenticated
  USING (
    org_id = public.current_org_id()
    AND (
      created_by = auth.uid()
      OR auth.uid() = ANY(coalesce(user_ids, '{}'::uuid[]))
      OR (
        public.kalam_current_profile_role_id(org_id) IS NOT NULL
        AND public.kalam_current_profile_role_id(org_id) = ANY(coalesce(role_ids, '{}'::uuid[]))
      )
    )
  );

COMMIT;
