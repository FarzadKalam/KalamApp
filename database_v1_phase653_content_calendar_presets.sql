begin;

create table if not exists public.content_calendar_presets (
  org_id uuid not null default public.current_org_id() references public.organizations(id) on delete cascade,
  preset_key text not null check (preset_key ~ '^[a-z0-9_]{1,64}$'),
  customization jsonb not null check (jsonb_typeof(customization) = 'object'),
  primary key (org_id, preset_key)
);

alter table public.content_calendar_presets enable row level security;
revoke all on public.content_calendar_presets from public, anon, authenticated;
grant select, insert, update, delete on public.content_calendar_presets to authenticated;

drop policy if exists content_calendar_presets_select on public.content_calendar_presets;
create policy content_calendar_presets_select on public.content_calendar_presets
  for select to authenticated using (
    org_id = public.current_org_id()
    and public.current_user_can_access_content_calendar()
    and public.current_user_has_role_permission_entry('content_calendars', 'view', null, true)
  );

drop policy if exists content_calendar_presets_insert on public.content_calendar_presets;
create policy content_calendar_presets_insert on public.content_calendar_presets
  for insert to authenticated with check (
    org_id = public.current_org_id()
    and public.current_user_can_access_content_calendar()
    and public.current_user_has_role_permission_entry('content_calendars', 'edit', null, true)
  );

drop policy if exists content_calendar_presets_update on public.content_calendar_presets;
create policy content_calendar_presets_update on public.content_calendar_presets
  for update to authenticated using (
    org_id = public.current_org_id()
    and public.current_user_can_access_content_calendar()
    and public.current_user_has_role_permission_entry('content_calendars', 'edit', null, true)
  ) with check (
    org_id = public.current_org_id()
    and public.current_user_can_access_content_calendar()
    and public.current_user_has_role_permission_entry('content_calendars', 'edit', null, true)
  );

drop policy if exists content_calendar_presets_delete on public.content_calendar_presets;
create policy content_calendar_presets_delete on public.content_calendar_presets
  for delete to authenticated using (
    org_id = public.current_org_id()
    and public.current_user_can_access_content_calendar()
    and public.current_user_has_role_permission_entry('content_calendars', 'edit', null, true)
  );

drop trigger if exists enforce_saas_org_readonly on public.content_calendar_presets;
create trigger enforce_saas_org_readonly after insert or update or delete on public.content_calendar_presets
  for each row execute function public.enforce_saas_org_readonly();
drop trigger if exists local_installation_write_fence on public.content_calendar_presets;
create trigger local_installation_write_fence before insert or update or delete on public.content_calendar_presets
  for each row execute function public.local_installation_write_fence();

create or replace function public.apply_ai_content_calendar_draft_change(
  p_calendar_id uuid, p_existing jsonb, p_next jsonb
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_org uuid := public.current_org_id();
  v_drafts jsonb;
  v_draft_id text := p_existing ->> 'id';
  v_stage_id uuid;
  v_stage record;
  v_replacement jsonb;
begin
  if v_org is null or auth.uid() is null or not public.current_user_can_access_content_calendar()
    or not public.current_user_has_role_permission_entry('content_calendars', 'edit', 'execution_process_draft', true)
    or coalesce(jsonb_typeof(p_next), '') <> 'array' or jsonb_array_length(p_next) > 8 then
    raise exception 'مجوز یا اطلاعات اقدام تقویم معتبر نیست.' using errcode = '42501';
  end if;

  select execution_process_draft into v_drafts
  from public.content_calendars where id = p_calendar_id and org_id = v_org for update;
  if not found then raise exception 'تقویم در دسترس نیست.'; end if;

  if p_existing is null then
    if jsonb_array_length(p_next) = 0 or exists (
      select 1 from jsonb_array_elements(p_next) draft
      where coalesce(draft ->> 'id', '') = '' or draft ->> 'status' is distinct from 'draft'
        or draft ->> 'content_calendar_id' is distinct from p_calendar_id::text
        or nullif(draft ->> 'process_run_stage_id', '') is not null
    ) then raise exception 'اطلاعات پیش‌نویس تازه معتبر نیست.'; end if;
    select v_drafts || coalesce(jsonb_agg(incoming.draft), '[]'::jsonb)
      into v_drafts
    from jsonb_array_elements(p_next) incoming(draft)
    where not exists (
      select 1 from jsonb_array_elements(v_drafts) previous(draft)
      where previous.draft ->> 'id' = incoming.draft ->> 'id'
    );
  else
    if v_draft_id is null or jsonb_array_length(p_next) > 1 or not exists (
      select 1 from jsonb_array_elements(v_drafts) draft where draft = p_existing
    ) then raise exception 'پیش‌نویس تغییر کرده است. اقدام‌ها را دوباره بررسی کنید.'; end if;
    v_replacement := p_next -> 0;
    if v_replacement is not null and (
      v_replacement ->> 'id' is distinct from v_draft_id
      or v_replacement ->> 'process_run_stage_id' is distinct from p_existing ->> 'process_run_stage_id'
      or v_replacement ->> 'process_group_id' is distinct from p_existing ->> 'process_group_id'
      or v_replacement ->> 'status' is distinct from p_existing ->> 'status'
    ) then raise exception 'هویت پیش‌نویس قابل تغییر نیست.'; end if;

    v_stage_id := nullif(p_existing ->> 'process_run_stage_id', '')::uuid;
    if v_stage_id is not null then
      select s.id, s.task_id into v_stage
      from public.process_run_stages s join public.process_runs r on r.id = s.process_run_id
      where s.id = v_stage_id and r.org_id = v_org and r.module_id = 'content_calendars'
        and r.record_id = p_calendar_id for update of s;
      if not found or v_stage.task_id is not null then
        raise exception 'مرحله دیگر به‌عنوان پیش‌نویس قابل تغییر نیست.';
      end if;
      if v_replacement is null then
        if not public.current_user_has_role_permission_entry('process_runs', 'edit', null, true)
          or public.delete_process_run_stages_v2_safe(array[v_stage_id], auth.uid(), null, v_org) <> 1 then
          raise exception 'حذف مرحلهٔ پیش‌نویس تأیید نشد.';
        end if;
      else
        update public.process_run_stages
        set stage_name = v_replacement ->> 'stage_name',
          planned_start_at = nullif(v_replacement ->> 'start_date', '')::timestamptz,
          planned_due_at = nullif(v_replacement ->> 'due_date', '')::timestamptz,
          metadata = metadata || jsonb_build_object(
            'start_date', v_replacement -> 'start_date',
            'due_date', v_replacement -> 'due_date',
            'content_type', v_replacement -> 'content_type',
            'process_task_custom_field_values', coalesce(v_replacement #> '{metadata,process_task_custom_field_values}', '{}'::jsonb)
          )
        where id = v_stage_id and task_id is null;
        if not found then raise exception 'ویرایش مرحلهٔ پیش‌نویس تأیید نشد.'; end if;
      end if;
    end if;
    select coalesce(jsonb_agg(case when draft ->> 'id' = v_draft_id then v_replacement else draft end order by idx), '[]'::jsonb)
      into v_drafts
    from jsonb_array_elements(v_drafts) with ordinality existing(draft, idx)
    where draft ->> 'id' is distinct from v_draft_id or v_replacement is not null;
  end if;

  update public.content_calendars set execution_process_draft = v_drafts
  where id = p_calendar_id and org_id = v_org;
  if not found then raise exception 'ذخیرهٔ تغییر تقویم تأیید نشد.'; end if;
  return p_calendar_id;
end;
$$;

revoke all on function public.apply_ai_content_calendar_draft_change(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.apply_ai_content_calendar_draft_change(uuid, jsonb, jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
