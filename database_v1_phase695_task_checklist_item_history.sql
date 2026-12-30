begin;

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
  row_index bigint;
  previous_index bigint;
  changes text[];
  history jsonb;
  previous_checked boolean;
  actor_name text;
  event_at text := transaction_timestamp()::text;
begin
  if jsonb_typeof(requested) is distinct from 'array' then
    raise exception 'چک‌لیست باید فهرستی از ردیف‌ها باشد';
  end if;
  if jsonb_array_length(requested) > 100 then
    raise exception 'چک‌لیست حداکثر ۱۰۰ ردیف دارد';
  end if;
  if actor is not null then
    select left(nullif(btrim(p.full_name), ''), 120) into actor_name
    from public.profiles p
    where p.id = actor and exists (
      select 1 from public.user_organization_memberships m
      where m.user_id = p.id and m.org_id = organization_id and m.is_active
    );
  end if;
  for item, row_index in
    select value, ordinality from jsonb_array_elements(requested) with ordinality
  loop
    item_id := item->>'id';
    item_title := btrim(item->>'title');
    assignee := nullif(item->>'assignee_user_id', '');
    if item_id is null or item_id !~ '^[a-zA-Z0-9_-]{1,64}$' or item_title is null
      or char_length(item_title) not between 1 and 300 or normalized @> jsonb_build_array(jsonb_build_object('id', item_id)) then
      raise exception 'ردیف چک‌لیست معتبر نیست';
    end if;
    existing := null;
    previous_index := null;
    if jsonb_typeof(previous) = 'array' then
      select value, ordinality into existing, previous_index
      from jsonb_array_elements(previous) with ordinality where value->>'id' = item_id;
    end if;
    if assignee is distinct from (existing->>'assignee_user_id') and assignee is not null and not exists (
      select 1 from public.user_organization_memberships m
      where m.org_id = organization_id and m.user_id::text = assignee and m.is_active
    ) then
      raise exception 'مسئول ردیف باید عضو فعال همین سازمان باشد';
    end if;
    previous_checked := coalesce(existing->'checked' = 'true'::jsonb, false);
    checked := case when actor is null then previous_checked else coalesce(item->'checked' = 'true'::jsonb, false) end;
    history := case when jsonb_typeof(existing->'history') = 'array' then existing->'history' else '[]'::jsonb end;
    changes := array[]::text[];
    if existing is null then
      changes := array_append(changes, 'created');
    else
      if item_title is distinct from (existing->>'title') then changes := array_append(changes, 'title'); end if;
      if assignee is distinct from (existing->>'assignee_user_id') then changes := array_append(changes, 'assignee'); end if;
      if row_index is distinct from previous_index then changes := array_append(changes, 'position'); end if;
    end if;
    if checked is distinct from previous_checked then
      changes := array_append(changes, case when checked then 'completed' else 'reopened' end);
    end if;
    if cardinality(changes) > 0 then
      history := jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'at', event_at, 'by', actor::text, 'name', actor_name, 'changes', to_jsonb(changes),
        'old_title', case when 'title' = any(changes) then left(existing->>'title', 120) end,
        'new_title', case when 'title' = any(changes) then left(item_title, 120) end,
        'old_assignee', case when 'assignee' = any(changes) then existing->>'assignee_user_id' end,
        'new_assignee', case when 'assignee' = any(changes) then assignee end
      ))) || history;
      select coalesce(jsonb_agg(value order by ordinality), '[]'::jsonb) into history
      from (
        select value, ordinality, sum(octet_length(value::text) + 2) over (order by ordinality) as history_bytes
        from jsonb_array_elements(history) with ordinality where ordinality <= 12
      ) bounded_events where history_bytes <= 4096;
    end if;
    normalized := normalized || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id', item_id, 'title', item_title, 'assignee_user_id', assignee,
      'checked', checked,
      'history', case when history <> '[]'::jsonb then history end,
      'completed_by', case when checked then case when previous_checked then existing->>'completed_by' else actor::text end end,
      'completed_by_name', case when checked then case when previous_checked then existing->>'completed_by_name' else actor_name end end,
      'completed_at', case when checked then case when previous_checked then existing->>'completed_at' else event_at end end
    )));
  end loop;
  return normalized;
end;
$$;

revoke all on function public.normalize_task_checklist_rows(jsonb, jsonb, uuid, uuid) from public, anon;
grant execute on function public.normalize_task_checklist_rows(jsonb, jsonb, uuid, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
