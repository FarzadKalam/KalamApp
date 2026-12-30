alter table public.tasks
  add column if not exists task_checklist jsonb not null default '[]'::jsonb,
  add column if not exists reviewer_employee_ids uuid[];

create index if not exists idx_tasks_reviewer_employee_ids
  on public.tasks using gin (reviewer_employee_ids) where reviewer_employee_ids is not null;

create table if not exists public.task_checklist_presets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org_id(),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  items jsonb not null check (
    jsonb_typeof(items) = 'array' and octet_length(items::text) <= 48000
  )
);
create index if not exists task_checklist_presets_org_title_idx on public.task_checklist_presets (org_id, title);
alter table public.task_checklist_presets enable row level security;
revoke all on public.task_checklist_presets from public, anon;
revoke delete on public.task_checklist_presets from authenticated;
grant select, insert, update on public.task_checklist_presets to authenticated;
drop policy if exists task_checklist_presets_for_org on public.task_checklist_presets;
create policy task_checklist_presets_for_org on public.task_checklist_presets
  for all to authenticated
  using (org_id = public.current_org_id())
  with check (org_id = public.current_org_id());

create or replace function public.normalize_task_checklist_rows(
  requested jsonb, previous jsonb, organization_id uuid, actor uuid
)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  item jsonb;
  existing jsonb;
  normalized jsonb := '[]'::jsonb;
  checked boolean;
  assignee text;
  item_id text;
  item_title text;
begin
  if jsonb_typeof(requested) is distinct from 'array' then
    raise exception 'چک‌لیست باید فهرستی از ردیف‌ها باشد';
  end if;
  if jsonb_array_length(requested) > 100 then
    raise exception 'چک‌لیست حداکثر ۱۰۰ ردیف دارد';
  end if;
  for item in select value from jsonb_array_elements(requested) loop
    item_id := item->>'id';
    item_title := btrim(item->>'title');
    assignee := nullif(item->>'assignee_user_id', '');
    if item_id is null or item_id !~ '^[a-zA-Z0-9_-]{1,64}$' or item_title is null
      or char_length(item_title) not between 1 and 300 or normalized @> jsonb_build_array(jsonb_build_object('id', item_id)) then
      raise exception 'ردیف چک‌لیست معتبر نیست';
    end if;
    existing := null;
    if jsonb_typeof(previous) = 'array' then
      select value into existing from jsonb_array_elements(previous) where value->>'id' = item_id;
    end if;
    if assignee is distinct from (existing->>'assignee_user_id') and assignee is not null and not exists (
      select 1 from public.user_organization_memberships m
      where m.org_id = organization_id and m.user_id::text = assignee and m.is_active
    ) then
      raise exception 'مسئول ردیف باید عضو فعال همین سازمان باشد';
    end if;
    checked := coalesce(item->'checked' = 'true'::jsonb, false);
    normalized := normalized || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id', item_id, 'title', item_title, 'assignee_user_id', assignee,
      'checked', case when actor is null then coalesce(existing->'checked' = 'true'::jsonb, false) else checked end,
      'completed_by', case
        when existing->'checked' = 'true'::jsonb and (checked or actor is null) then existing->>'completed_by'
        when checked then actor::text end,
      'completed_at', case
        when existing->'checked' = 'true'::jsonb and (checked or actor is null) then existing->>'completed_at'
        when checked and actor is not null then transaction_timestamp()::text end
    )));
  end loop;
  return normalized;
end;
$$;

revoke all on function public.normalize_task_checklist_rows(jsonb, jsonb, uuid, uuid) from public, anon;
grant execute on function public.normalize_task_checklist_rows(jsonb, jsonb, uuid, uuid) to authenticated, service_role;

create or replace function public.normalize_task_checklist_write()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  field_key text;
  fields jsonb := new.recurrence_info->'process_task_custom_fields';
  field_values jsonb := new.recurrence_info->'process_task_custom_field_values';
  previous_recurrence jsonb;
  previous_fields jsonb;
  previous_value jsonb;
  next_value jsonb;
  previous_reviewers uuid[];
begin
  if tg_op = 'UPDATE' then
    previous_recurrence := old.recurrence_info;
    previous_reviewers := old.reviewer_employee_ids;
  end if;
  if tg_op = 'INSERT' then
    new.task_checklist := public.normalize_task_checklist_rows(new.task_checklist, null, new.org_id, actor);
  elsif new.task_checklist is distinct from old.task_checklist then
    new.task_checklist := public.normalize_task_checklist_rows(new.task_checklist, old.task_checklist, new.org_id, actor);
  end if;


  if new.reviewer_employee_ids is distinct from previous_reviewers and exists (
    select 1 from unnest(new.reviewer_employee_ids) as reviewer(employee_id)
    where (reviewer.employee_id is null or not reviewer.employee_id = any(coalesce(previous_reviewers, array[]::uuid[])))
      and not exists (
        select 1 from public.employees e
        where e.id = reviewer.employee_id and e.org_id = new.org_id and e.employment_status = 'active'
      )
  ) then
    raise exception 'مسئول بازبینی باید از کارکنان فعال همین سازمان باشد';
  end if;

  if jsonb_typeof(fields) = 'array' and jsonb_typeof(field_values) = 'object' then
    previous_fields := previous_recurrence->'process_task_custom_fields';
    for field_key in
      select distinct definition->>'key' from jsonb_array_elements(fields) definition
      where definition->>'type' = 'task_checklist' and field_values ? (definition->>'key')
    loop
      next_value := field_values->field_key;
      previous_value := null;
      if previous_fields @> jsonb_build_array(jsonb_build_object('type', 'task_checklist', 'key', field_key)) then
        previous_value := previous_recurrence->'process_task_custom_field_values'->field_key;
      end if;
      if next_value is distinct from previous_value and next_value <> 'null'::jsonb then
        field_values := jsonb_set(field_values, array[field_key],
          public.normalize_task_checklist_rows(next_value, previous_value, new.org_id, actor), false);
      end if;
    end loop;
    new.recurrence_info := jsonb_set(new.recurrence_info, '{process_task_custom_field_values}', field_values);
  end if;
  return new;
end;
$$;

drop trigger if exists normalize_task_checklist_write on public.tasks;
create trigger normalize_task_checklist_write before insert or update of task_checklist, recurrence_info, reviewer_employee_ids on public.tasks
for each row execute function public.normalize_task_checklist_write();
