-- Phase 674: Fix report_definitions RLS so creating/managing own reports does not require all_reports
-- Also respects separate __reports.create permission (falling back to __reports.edit when create is absent).
-- Strictly fail-closed on org_id = public.current_org_id().

begin;

drop policy if exists p_report_definitions_select_scoped on public.report_definitions;
create policy p_report_definitions_select_scoped
  on public.report_definitions
  for select
  using (
    org_id = public.current_org_id()
    and (
      public.current_user_has_role_permission_entry('__reports'::text, 'view'::text, 'all_reports'::text, true)
      or created_by = auth.uid()
      or (
        lower(coalesce(config #>> '{schedule,enabled}'::text[], 'false'::text)) = 'true'::text
        and coalesce(config #> '{schedule,recipient_user_ids}'::text[], '[]'::jsonb) @> jsonb_build_array((auth.uid())::text)
      )
      or coalesce(config -> 'viewer_user_ids'::text, '[]'::jsonb) @> jsonb_build_array((auth.uid())::text)
      or exists (
        select 1
        from public.profiles p
        where p.id = auth.uid()
          and p.org_id = public.current_org_id()
          and p.role_id is not null
          and coalesce(report_definitions.config -> 'viewer_role_ids'::text, '[]'::jsonb) @> jsonb_build_array((p.role_id)::text)
      )
    )
  );

drop policy if exists p_report_definitions_insert_manage on public.report_definitions;
create policy p_report_definitions_insert_manage
  on public.report_definitions
  for insert
  with check (
    org_id = public.current_org_id()
    and public.current_user_has_role_permission_entry('__reports'::text, 'view'::text, 'builder_page'::text, true)
    and (
      public.current_user_has_role_permission_entry('__reports'::text, 'create'::text, 'builder_page'::text, true)
      or public.current_user_has_role_permission_entry('__reports'::text, 'edit'::text, 'builder_page'::text, true)
    )
  );

drop policy if exists p_report_definitions_update_manage on public.report_definitions;
create policy p_report_definitions_update_manage
  on public.report_definitions
  for update
  using (
    org_id = public.current_org_id()
    and public.current_user_has_role_permission_entry('__reports'::text, 'edit'::text, 'builder_page'::text, true)
    and (
      public.current_user_has_role_permission_entry('__reports'::text, 'view'::text, 'all_reports'::text, true)
      or created_by = auth.uid()
    )
  )
  with check (
    org_id = public.current_org_id()
    and public.current_user_has_role_permission_entry('__reports'::text, 'edit'::text, 'builder_page'::text, true)
    and (
      public.current_user_has_role_permission_entry('__reports'::text, 'view'::text, 'all_reports'::text, true)
      or created_by = auth.uid()
    )
  );

drop policy if exists p_report_definitions_delete_manage on public.report_definitions;
create policy p_report_definitions_delete_manage
  on public.report_definitions
  for delete
  using (
    org_id = public.current_org_id()
    and public.current_user_has_role_permission_entry('__reports'::text, 'delete'::text, null::text, true)
    and (
      public.current_user_has_role_permission_entry('__reports'::text, 'view'::text, 'all_reports'::text, true)
      or created_by = auth.uid()
    )
  );

commit;
