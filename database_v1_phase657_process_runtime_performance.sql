-- Phase 657: بهینه‌سازی بنیادی کارایی و مقیاس‌پذیری Runtime فرآیندها.
-- 1. همگام‌سازی خودکار process_run_links با تریگر و backfill تا جست‌وجوی فرآیندهای مرتبط
--    به‌جای اسکن‌های JSONB GIN روی tasks و process_run_stages از ایندکس‌های B-tree استفاده کند.
-- 2. بازنویسی RPCهای Runtime به PL/pgSQL SECURITY INVOKER با رزولوشن یک‌بارهٔ current_org_id()،
--    حذف LATERAL با OR و حذف تبدیل کامل ردیف به jsonb و subqueryهای همبسته.
-- 3. بهینه‌سازی پالیسی RLS جدول process_run_stages با InitPlan یک‌باره، حذف ایندکس‌های تکراری
--    و افزودن ایندکس‌های org-scoped موردنیاز جدول tasks.

begin;

create or replace function public.kalam_record_activity_after()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) else '{}'::jsonb end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) else '{}'::jsonb end;
  v_row jsonb := case when tg_op = 'DELETE' then v_old else v_new end;
  v_org_id uuid := public.kalam_safe_uuid(v_row ->> 'org_id');
  v_record_id text := nullif(v_row ->> 'id', '');
  v_actor uuid := coalesce(public.kalam_safe_uuid(v_new ->> 'updated_by'), public.kalam_safe_uuid(v_new ->> 'created_by'), public.kalam_safe_uuid(v_old ->> 'updated_by'), public.kalam_safe_uuid(v_old ->> 'created_by'), auth.uid());
  v_title text := public.kalam_record_audit_title(v_row);
  v_key text;
  v_old_value jsonb;
  v_new_value jsonb;
  v_field_label text;
  v_is_table boolean;
  v_has_custom_task_changes boolean := false;
  v_parent_org_id uuid;
  v_parent_module_id text;
  v_parent_record_id text;
  v_stage_name text;
  v_stage_kind text;
  v_assignee_label text;
  v_deleted_by uuid;
  v_deleted_title text;
  v_excluded_fields text[] := array['id','org_id','created_at','updated_at','created_by','updated_by','created_by_name','updated_by_name','created_by_label','updated_by_label'];
begin
  if tg_table_name = any(array['changelogs','notes','record_files','record_tags','sidebar_unread','workflow_logs','user_login_events','notification_inbox_items','notification_read_states','outbound_messages','ai_action_logs','ai_messages','ai_threads','org_ai_usage_ledger','recycle_bin_records','process_run_links']) then
    return null;
  end if;
  if tg_table_name = 'process_run_stages' and v_org_id is null then
    select r.org_id into v_org_id
    from public.process_runs r
    where r.id = public.kalam_safe_uuid(v_row ->> 'process_run_id');
  end if;
  if tg_table_name = 'process_template_stages' and v_org_id is null then
    select t.org_id into v_org_id
    from public.process_templates t
    where t.id = public.kalam_safe_uuid(v_row ->> 'template_id');
  end if;
  if v_org_id is null or v_record_id is null then return null; end if;

  -- A restore inserts the original row while the recycle-bin entry is still present.
  if tg_op = 'INSERT' and exists (
    select 1 from public.recycle_bin_records rb
    where rb.org_id = v_org_id and rb.source_table = tg_table_name and rb.source_record_id::text = v_record_id
  ) then
    perform public.kalam_record_activity_emit(v_org_id, tg_table_name, v_record_id, 'restore', auth.uid(), v_title, null, null, null, null,
      jsonb_build_object('source', 'db_trigger', 'summary', 'رکورد از سطل بازیافت بازگردانی شد', 'table_name', tg_table_name));
  elsif tg_op = 'INSERT' then
    perform public.kalam_record_activity_emit(v_org_id, tg_table_name, v_record_id, 'create', v_actor, v_title, null, null, null, null,
      jsonb_build_object('source', 'db_trigger', 'summary', 'رکورد ایجاد شد', 'table_name', tg_table_name));
  elsif tg_op = 'DELETE' then
    select rb.deleted_by, rb.record_title into v_deleted_by, v_deleted_title
    from public.recycle_bin_records rb
    where rb.org_id = v_org_id and rb.source_table = tg_table_name and rb.source_record_id::text = v_record_id
    order by rb.deleted_at desc limit 1;
    perform public.kalam_record_activity_emit(v_org_id, tg_table_name, v_record_id, 'delete', coalesce(v_deleted_by, v_actor), coalesce(v_deleted_title, v_title), null, null, null, null,
      jsonb_build_object('source', 'db_trigger', 'summary', 'رکورد حذف شد', 'table_name', tg_table_name));
  end if;

  -- Process operations are logged against the business record, not only against internal tables.
  if tg_table_name = 'process_runs' then
    if tg_op = 'INSERT' then
      perform public.kalam_record_activity_emit(v_org_id, coalesce(v_new ->> 'module_id', 'process_runs'), coalesce(v_new ->> 'record_id', v_record_id),
        case when nullif(v_new ->> 'template_id', '') is null then 'process_run_created' else 'process_template_applied' end,
        v_actor, v_title, null, null, null, null,
        jsonb_build_object('source','db_trigger','summary', case when nullif(v_new ->> 'template_id','') is null then 'یک ردیف جدید فرآیند اضافه شد' else 'یک فرآیند از الگو اضافه شد' end, 'processName', v_new ->> 'process_name', 'processRunId', v_record_id));
    end if;
    return null;
  end if;

  if tg_table_name = 'process_run_stages' then
    select r.org_id, r.module_id, r.record_id::text into v_parent_org_id, v_parent_module_id, v_parent_record_id
    from public.process_runs r where r.id = public.kalam_safe_uuid(v_row ->> 'process_run_id') and r.org_id = v_org_id;
    if v_parent_org_id is not null and v_parent_module_id is not null and v_parent_record_id is not null then
      v_stage_name := coalesce(nullif(v_row ->> 'stage_name',''), 'مرحله بدون عنوان');
      v_stage_kind := case when nullif(v_row ->> 'task_id','') is null then 'مرحله پیش‌نویس' else 'فعالیت' end;
      if tg_op = 'INSERT' then
        perform public.kalam_record_activity_emit(v_parent_org_id, v_parent_module_id, v_parent_record_id, 'process_stage_added', v_actor, v_title, null, null, null, null,
          jsonb_build_object('source','db_trigger','summary',format('%s «%s» اضافه شد',v_stage_kind,v_stage_name),'stageName',v_stage_name,'stageKind',v_stage_kind,'processRunStageId',v_record_id));
      elsif tg_op = 'DELETE' then
        perform public.kalam_record_activity_emit(v_parent_org_id, v_parent_module_id, v_parent_record_id, 'process_stage_removed', v_actor, v_title, null, null, null, null,
          jsonb_build_object('source','db_trigger','summary',format('%s «%s» حذف شد',v_stage_kind,v_stage_name),'stageName',v_stage_name,'stageKind',v_stage_kind,'processRunStageId',v_record_id));
      elsif (v_old ->> 'task_id') is null and (v_new ->> 'task_id') is not null then
        select p.full_name into v_assignee_label from public.profiles p where p.id = public.kalam_safe_uuid(v_new ->> 'assignee_user_id') and p.org_id = v_parent_org_id;
        perform public.kalam_record_activity_emit(v_parent_org_id, v_parent_module_id, v_parent_record_id, 'process_stage_activated', v_actor, v_title, null, null, null, null,
          jsonb_strip_nulls(jsonb_build_object('source','db_trigger','summary',format('مرحله پیش‌نویس «%s» به فعالیت تبدیل شد%s',v_stage_name,case when v_assignee_label is null then '' else ' و به «'||v_assignee_label||'» ارجاع شد' end),'stageName',v_stage_name,'stageKind','فعالیت','assigneeLabel',v_assignee_label,'processRunStageId',v_record_id)));
      elsif (v_old ->> 'sort_order') is distinct from (v_new ->> 'sort_order') then
        perform public.kalam_record_activity_emit(v_parent_org_id, v_parent_module_id, v_parent_record_id, 'process_stage_reordered', v_actor, v_title, null, null, null, null,
          jsonb_build_object('source','db_trigger','summary',format('ترتیب %s «%s» تغییر کرد',v_stage_kind,v_stage_name),'stageName',v_stage_name,'stageKind',v_stage_kind,'oldPosition',v_old ->> 'sort_order','newPosition',v_new ->> 'sort_order','processRunStageId',v_record_id));
      end if;
    end if;
    return null;
  end if;

  if tg_table_name = 'process_template_stages' then
    select t.org_id, 'process_templates', t.id::text, public.kalam_record_audit_title(to_jsonb(t))
    into v_parent_org_id, v_parent_module_id, v_parent_record_id, v_title
    from public.process_templates t
    where t.id = public.kalam_safe_uuid(v_row ->> 'template_id') and t.org_id = v_org_id;
    if v_parent_org_id is not null then
      v_stage_name := coalesce(nullif(v_row ->> 'stage_name',''), nullif(v_row ->> 'name',''), 'مرحله بدون عنوان');
      if tg_op = 'INSERT' then
        perform public.kalam_record_activity_emit(v_parent_org_id, v_parent_module_id, v_parent_record_id, 'process_stage_added', v_actor, v_title, null, null, null, null,
          jsonb_build_object('source','db_trigger','summary',format('مرحله پیش‌نویس «%s» به الگو اضافه شد',v_stage_name),'stageName',v_stage_name,'stageKind','مرحله پیش‌نویس'));
      elsif tg_op = 'DELETE' then
        perform public.kalam_record_activity_emit(v_parent_org_id, v_parent_module_id, v_parent_record_id, 'process_stage_removed', v_actor, v_title, null, null, null, null,
          jsonb_build_object('source','db_trigger','summary',format('مرحله پیش‌نویس «%s» از الگو حذف شد',v_stage_name),'stageName',v_stage_name,'stageKind','مرحله پیش‌نویس'));
      elsif (v_old ->> 'sort_order') is distinct from (v_new ->> 'sort_order') then
        perform public.kalam_record_activity_emit(v_parent_org_id, v_parent_module_id, v_parent_record_id, 'process_stage_reordered', v_actor, v_title, null, null, null, null,
          jsonb_build_object('source','db_trigger','summary',format('ترتیب مرحله پیش‌نویس «%s» تغییر کرد',v_stage_name),'stageName',v_stage_name,'stageKind','مرحله پیش‌نویس','oldPosition',v_old ->> 'sort_order','newPosition',v_new ->> 'sort_order'));
      end if;
    end if;
    return null;
  end if;

  if tg_op <> 'UPDATE' then return null; end if;
  if tg_table_name = 'tasks' then
    v_has_custom_task_changes := public.kalam_record_activity_custom_task_changes(v_org_id, v_record_id, v_actor, v_title, coalesce(v_old -> 'recurrence_info','{}'::jsonb), coalesce(v_new -> 'recurrence_info','{}'::jsonb));
  end if;

  for v_key, v_new_value in select key, value from jsonb_each(v_new) loop
    if v_key = any(v_excluded_fields) then continue; end if;
    v_old_value := v_old -> v_key;
    if v_old_value is not distinct from v_new_value then continue; end if;
    if v_key = 'recurrence_info' and v_has_custom_task_changes then continue; end if;
    v_field_label := public.kalam_record_activity_field_label(v_org_id, tg_table_name, v_key);
    v_is_table := jsonb_typeof(v_old_value) = 'array' and jsonb_typeof(v_new_value) = 'array';
    if v_is_table and public.kalam_record_activity_table_changes(v_org_id, tg_table_name, v_record_id, v_actor, v_title, v_key, v_field_label, v_old_value, v_new_value) then continue; end if;
    if jsonb_typeof(v_old_value) in ('object','array') or jsonb_typeof(v_new_value) in ('object','array') then continue; end if;
    perform public.kalam_record_activity_emit(v_org_id, tg_table_name, v_record_id, 'update', v_actor, v_title, v_key, v_field_label,
      case when v_old_value is null or v_old_value = 'null'::jsonb then null else v_old_value #>> '{}' end,
      case when v_new_value is null or v_new_value = 'null'::jsonb then null else v_new_value #>> '{}' end,
      jsonb_build_object('source','db_trigger','summary',format('«%s» تغییر کرد',coalesce(v_field_label,'فیلد ثبت‌شده')),'table_name',tg_table_name,'fieldKey',v_key)
      || case when tg_table_name = 'tasks' and v_key = 'status' then jsonb_build_object('options', coalesce(v_new -> 'recurrence_info' -> 'process_task_status_options', '[]'::jsonb)) else '{}'::jsonb end);
  end loop;
  return null;
end;
$$;

create or replace function public._extract_process_link_entries(p_links jsonb)
returns table(module_id text, record_id uuid)
language sql
immutable
set search_path = public
as $$
  select distinct
    btrim(entry.key) as module_id,
    entry.value::uuid as record_id
  from jsonb_each_text(
    case
      when jsonb_typeof(p_links) = 'object' then p_links
      else '{}'::jsonb
    end
  ) as entry(key, value)
  where nullif(btrim(coalesce(entry.key, '')), '') is not null
    and entry.value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
$$;

create or replace function public._prune_removed_process_run_links(
  p_org_id uuid,
  p_process_run_id uuid,
  p_removed jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_run public.process_runs%rowtype;
  v_entry record;
begin
  if p_org_id is null or p_process_run_id is null or jsonb_typeof(p_removed) <> 'array' then
    return;
  end if;

  select *
  into v_run
  from public.process_runs r
  where r.id = p_process_run_id
    and r.org_id = p_org_id;

  if not found then
    return;
  end if;

  for v_entry in
    select distinct
      btrim(item ->> 'module_id') as module_id,
      (item ->> 'record_id')::uuid as record_id
    from jsonb_array_elements(p_removed) as item
    where nullif(btrim(coalesce(item ->> 'module_id', '')), '') is not null
      and coalesce(item ->> 'record_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  loop
    if btrim(coalesce(v_run.module_id, '')) = v_entry.module_id
      and v_run.record_id = v_entry.record_id then
      continue;
    end if;

    if exists (
      select 1
      from public.process_run_stages s
      where s.process_run_id = p_process_run_id
        and (
          exists (
            select 1
            from public._extract_process_link_entries(s.metadata -> 'process_link_map') e
            where e.module_id = v_entry.module_id and e.record_id = v_entry.record_id
          )
          or exists (
            select 1
            from public._extract_process_link_entries(s.metadata -> 'process_links') e
            where e.module_id = v_entry.module_id and e.record_id = v_entry.record_id
          )
        )
    ) then
      continue;
    end if;

    if exists (
      select 1
      from public.tasks t
      where t.org_id = p_org_id
        and t.process_run_id = p_process_run_id
        and exists (
          select 1
          from public._extract_process_link_entries(t.recurrence_info -> 'process_links') e
          where e.module_id = v_entry.module_id and e.record_id = v_entry.record_id
        )
    ) then
      continue;
    end if;

    delete from public.process_run_links l
    where l.org_id = p_org_id
      and l.process_run_id = p_process_run_id
      and l.module_id = v_entry.module_id
      and l.record_id = v_entry.record_id
      and l.is_primary = false;
  end loop;
end;
$$;

create or replace function public.sync_process_run_links_from_process_run()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_module_id text := btrim(coalesce(new.module_id, ''));
begin
  if new.org_id is not null and v_module_id <> '' and new.record_id is not null then
    insert into public.process_run_links (org_id, process_run_id, module_id, record_id, is_primary)
    values (new.org_id, new.id, v_module_id, new.record_id, true)
    on conflict (process_run_id, module_id, record_id) do update
    set org_id = excluded.org_id,
        is_primary = true
    where public.process_run_links.org_id is distinct from excluded.org_id
       or public.process_run_links.is_primary is distinct from true;
  end if;
  return null;
end;
$$;

create or replace function public.sync_process_run_links_from_stage()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_run public.process_runs%rowtype;
  v_removed jsonb;
begin
  if tg_op = 'DELETE' then
    if old.process_run_id is null then
      return null;
    end if;
    select *
    into v_run
    from public.process_runs r
    where r.id = old.process_run_id;

    if not found or v_run.org_id is null then
      return null;
    end if;

    select coalesce(jsonb_agg(jsonb_build_object('module_id', old_link.module_id, 'record_id', old_link.record_id::text)), '[]'::jsonb)
    into v_removed
    from (
      select module_id, record_id from public._extract_process_link_entries(old.metadata -> 'process_link_map')
      union
      select module_id, record_id from public._extract_process_link_entries(old.metadata -> 'process_links')
    ) old_link;

    if jsonb_array_length(v_removed) > 0 then
      perform public._prune_removed_process_run_links(v_run.org_id, old.process_run_id, v_removed);
    end if;
    return null;
  end if;

  if new.process_run_id is null then
    return null;
  end if;

  select *
  into v_run
  from public.process_runs r
  where r.id = new.process_run_id;

  if not found or v_run.org_id is null then
    return null;
  end if;

  insert into public.process_run_links (org_id, process_run_id, module_id, record_id, is_primary)
  select distinct
    v_run.org_id,
    new.process_run_id,
    link.module_id,
    link.record_id,
    (link.module_id = btrim(coalesce(v_run.module_id, '')) and link.record_id = v_run.record_id)
  from (
    select module_id, record_id from public._extract_process_link_entries(new.metadata -> 'process_link_map')
    union
    select module_id, record_id from public._extract_process_link_entries(new.metadata -> 'process_links')
  ) as link
  on conflict (process_run_id, module_id, record_id) do update
  set org_id = excluded.org_id,
      is_primary = public.process_run_links.is_primary or excluded.is_primary
  where public.process_run_links.org_id is distinct from excluded.org_id
     or (excluded.is_primary and not public.process_run_links.is_primary);

  if tg_op = 'UPDATE' and (old.process_run_id is distinct from new.process_run_id or old.metadata is distinct from new.metadata) then
    if old.process_run_id is distinct from new.process_run_id and old.process_run_id is not null then
      select *
      into v_run
      from public.process_runs r
      where r.id = old.process_run_id;

      if found and v_run.org_id is not null then
        select coalesce(jsonb_agg(jsonb_build_object('module_id', old_link.module_id, 'record_id', old_link.record_id::text)), '[]'::jsonb)
        into v_removed
        from (
          select module_id, record_id from public._extract_process_link_entries(old.metadata -> 'process_link_map')
          union
          select module_id, record_id from public._extract_process_link_entries(old.metadata -> 'process_links')
        ) old_link;

        if jsonb_array_length(v_removed) > 0 then
          perform public._prune_removed_process_run_links(v_run.org_id, old.process_run_id, v_removed);
        end if;
      end if;
    else
      select coalesce(jsonb_agg(jsonb_build_object('module_id', old_link.module_id, 'record_id', old_link.record_id::text)), '[]'::jsonb)
      into v_removed
      from (
        select module_id, record_id from public._extract_process_link_entries(old.metadata -> 'process_link_map')
        union
        select module_id, record_id from public._extract_process_link_entries(old.metadata -> 'process_links')
      ) old_link
      where not exists (
        select 1
        from (
          select module_id, record_id from public._extract_process_link_entries(new.metadata -> 'process_link_map')
          union
          select module_id, record_id from public._extract_process_link_entries(new.metadata -> 'process_links')
        ) new_link
        where new_link.module_id = old_link.module_id
          and new_link.record_id = old_link.record_id
      );

      if jsonb_array_length(v_removed) > 0 then
        perform public._prune_removed_process_run_links(v_run.org_id, new.process_run_id, v_removed);
      end if;
    end if;
  end if;

  return null;
end;
$$;

create or replace function public.sync_process_run_links_from_task()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_run public.process_runs%rowtype;
  v_removed jsonb;
begin
  if tg_op = 'DELETE' then
    if old.process_run_id is not null and old.org_id is not null then
      select coalesce(jsonb_agg(jsonb_build_object('module_id', old_link.module_id, 'record_id', old_link.record_id::text)), '[]'::jsonb)
      into v_removed
      from public._extract_process_link_entries(old.recurrence_info -> 'process_links') old_link;

      if jsonb_array_length(v_removed) > 0 then
        perform public._prune_removed_process_run_links(old.org_id, old.process_run_id, v_removed);
      end if;
    end if;
    return null;
  end if;

  if new.process_run_id is not null and new.org_id is not null then
    select *
    into v_run
    from public.process_runs r
    where r.id = new.process_run_id
      and r.org_id = new.org_id;

    if found then
      insert into public.process_run_links (org_id, process_run_id, module_id, record_id, is_primary)
      select distinct
        v_run.org_id,
        new.process_run_id,
        link.module_id,
        link.record_id,
        (link.module_id = btrim(coalesce(v_run.module_id, '')) and link.record_id = v_run.record_id)
      from public._extract_process_link_entries(new.recurrence_info -> 'process_links') as link
      on conflict (process_run_id, module_id, record_id) do update
      set org_id = excluded.org_id,
          is_primary = public.process_run_links.is_primary or excluded.is_primary
      where public.process_run_links.org_id is distinct from excluded.org_id
         or (excluded.is_primary and not public.process_run_links.is_primary);
    end if;
  end if;

  if tg_op = 'UPDATE'
    and old.process_run_id is not null
    and old.org_id is not null
    and (
      old.process_run_id is distinct from new.process_run_id
      or (old.recurrence_info -> 'process_links') is distinct from (new.recurrence_info -> 'process_links')
    ) then
    select coalesce(jsonb_agg(jsonb_build_object('module_id', old_link.module_id, 'record_id', old_link.record_id::text)), '[]'::jsonb)
    into v_removed
    from public._extract_process_link_entries(old.recurrence_info -> 'process_links') old_link
    where old.process_run_id is distinct from new.process_run_id
       or not exists (
         select 1
         from public._extract_process_link_entries(new.recurrence_info -> 'process_links') new_link
         where new_link.module_id = old_link.module_id
           and new_link.record_id = old_link.record_id
       );

    if jsonb_array_length(v_removed) > 0 then
      perform public._prune_removed_process_run_links(old.org_id, old.process_run_id, v_removed);
    end if;
  end if;

  return null;
end;
$$;

drop trigger if exists trg_sync_process_run_links_from_run on public.process_runs;
create trigger trg_sync_process_run_links_from_run
after insert or update of org_id, module_id, record_id on public.process_runs
for each row
when (new.org_id is not null and nullif(btrim(coalesce(new.module_id, '')), '') is not null and new.record_id is not null)
execute function public.sync_process_run_links_from_process_run();

drop trigger if exists trg_sync_process_run_links_from_stage on public.process_run_stages;
drop trigger if exists trg_sync_process_run_links_from_stage_insert on public.process_run_stages;
create trigger trg_sync_process_run_links_from_stage_insert
after insert on public.process_run_stages
for each row
when (
  new.process_run_id is not null
  and (
    jsonb_typeof(new.metadata -> 'process_link_map') = 'object'
    or jsonb_typeof(new.metadata -> 'process_links') = 'object'
  )
)
execute function public.sync_process_run_links_from_stage();

drop trigger if exists trg_sync_process_run_links_from_stage_update on public.process_run_stages;
create trigger trg_sync_process_run_links_from_stage_update
after update of process_run_id, metadata on public.process_run_stages
for each row
when (
  (
    new.process_run_id is not null
    and (
      jsonb_typeof(new.metadata -> 'process_link_map') = 'object'
      or jsonb_typeof(new.metadata -> 'process_links') = 'object'
    )
  )
  or (
    old.process_run_id is not null
    and (
      old.process_run_id is distinct from new.process_run_id
      or (old.metadata -> 'process_link_map') is distinct from (new.metadata -> 'process_link_map')
      or (old.metadata -> 'process_links') is distinct from (new.metadata -> 'process_links')
    )
  )
)
execute function public.sync_process_run_links_from_stage();

drop trigger if exists trg_sync_process_run_links_from_stage_delete on public.process_run_stages;
create trigger trg_sync_process_run_links_from_stage_delete
after delete on public.process_run_stages
for each row
when (
  old.process_run_id is not null
  and (
    jsonb_typeof(old.metadata -> 'process_link_map') = 'object'
    or jsonb_typeof(old.metadata -> 'process_links') = 'object'
  )
)
execute function public.sync_process_run_links_from_stage();

drop trigger if exists trg_sync_process_run_links_from_task on public.tasks;
drop trigger if exists trg_sync_process_run_links_from_task_insert on public.tasks;
create trigger trg_sync_process_run_links_from_task_insert
after insert on public.tasks
for each row
when (
  new.process_run_id is not null
  and new.org_id is not null
  and jsonb_typeof(new.recurrence_info -> 'process_links') = 'object'
)
execute function public.sync_process_run_links_from_task();

drop trigger if exists trg_sync_process_run_links_from_task_update on public.tasks;
create trigger trg_sync_process_run_links_from_task_update
after update of org_id, process_run_id, recurrence_info on public.tasks
for each row
when (
  (
    new.process_run_id is not null
    and new.org_id is not null
    and jsonb_typeof(new.recurrence_info -> 'process_links') = 'object'
    and (
      old.process_run_id is distinct from new.process_run_id
      or old.org_id is distinct from new.org_id
      or (old.recurrence_info -> 'process_links') is distinct from (new.recurrence_info -> 'process_links')
    )
  )
  or (
    old.process_run_id is not null
    and old.org_id is not null
    and jsonb_typeof(old.recurrence_info -> 'process_links') = 'object'
    and (
      old.process_run_id is distinct from new.process_run_id
      or old.org_id is distinct from new.org_id
      or (old.recurrence_info -> 'process_links') is distinct from (new.recurrence_info -> 'process_links')
    )
  )
)
execute function public.sync_process_run_links_from_task();

drop trigger if exists trg_sync_process_run_links_from_task_delete on public.tasks;
create trigger trg_sync_process_run_links_from_task_delete
after delete on public.tasks
for each row
when (
  old.process_run_id is not null
  and old.org_id is not null
  and jsonb_typeof(old.recurrence_info -> 'process_links') = 'object'
)
execute function public.sync_process_run_links_from_task();

-- Backfill کامل تمام لینک‌های موجود به صورت idempotent
insert into public.process_run_links (org_id, process_run_id, module_id, record_id, is_primary)
select distinct
  r.org_id,
  r.id,
  btrim(r.module_id),
  r.record_id,
  true
from public.process_runs r
where r.org_id is not null
  and nullif(btrim(coalesce(r.module_id, '')), '') is not null
  and r.record_id is not null
on conflict (process_run_id, module_id, record_id) do update
set org_id = excluded.org_id,
    is_primary = true
where public.process_run_links.org_id is distinct from excluded.org_id
   or public.process_run_links.is_primary is distinct from true;

insert into public.process_run_links (org_id, process_run_id, module_id, record_id, is_primary)
select distinct
  r.org_id,
  t.process_run_id,
  link.module_id,
  link.record_id,
  (link.module_id = btrim(coalesce(r.module_id, '')) and link.record_id = r.record_id)
from public.tasks t
join public.process_runs r
  on r.id = t.process_run_id
 and r.org_id = t.org_id
cross join lateral public._extract_process_link_entries(t.recurrence_info -> 'process_links') as link
where t.org_id is not null
  and t.process_run_id is not null
  and jsonb_typeof(t.recurrence_info -> 'process_links') = 'object'
on conflict (process_run_id, module_id, record_id) do update
set org_id = excluded.org_id,
    is_primary = public.process_run_links.is_primary or excluded.is_primary
where public.process_run_links.org_id is distinct from excluded.org_id
   or (excluded.is_primary and not public.process_run_links.is_primary);

insert into public.process_run_links (org_id, process_run_id, module_id, record_id, is_primary)
select distinct
  r.org_id,
  s.process_run_id,
  link.module_id,
  link.record_id,
  (link.module_id = btrim(coalesce(r.module_id, '')) and link.record_id = r.record_id)
from public.process_run_stages s
join public.process_runs r
  on r.id = s.process_run_id
cross join lateral (
  select module_id, record_id from public._extract_process_link_entries(s.metadata -> 'process_link_map')
  union
  select module_id, record_id from public._extract_process_link_entries(s.metadata -> 'process_links')
) as link
where r.org_id is not null
  and s.process_run_id is not null
  and (
    jsonb_typeof(s.metadata -> 'process_link_map') = 'object'
    or jsonb_typeof(s.metadata -> 'process_links') = 'object'
  )
on conflict (process_run_id, module_id, record_id) do update
set org_id = excluded.org_id,
    is_primary = public.process_run_links.is_primary or excluded.is_primary
where public.process_run_links.org_id is distinct from excluded.org_id
   or (excluded.is_primary and not public.process_run_links.is_primary);

-- بهینه‌سازی RLS برای process_run_stages تا current_org_id() در هر کوئری فقط یک‌بار اجرا شود.
drop policy if exists p_process_run_stages_org_all on public.process_run_stages;
create policy p_process_run_stages_org_all on public.process_run_stages
  to authenticated
  using (
    exists (
      select 1
      from public.process_runs r
      where r.id = process_run_stages.process_run_id
        and r.org_id = (select public.current_org_id())
    )
  )
  with check (
    exists (
      select 1
      from public.process_runs r
      where r.id = process_run_stages.process_run_id
        and r.org_id = (select public.current_org_id())
    )
  );

-- حذف ایندکس‌های تکراری و افزودن ایندکس‌های org-scoped موردنیاز جدول tasks
drop index if exists public.idx_process_run_links_org_module_record_runtime;
drop index if exists public.idx_process_run_links_org_record_run;
drop index if exists public.idx_process_runs_org_module_record_runtime;
drop index if exists public.idx_process_run_stages_link_map_runtime_gin;
drop index if exists public.idx_process_run_stages_links_runtime_gin;
drop index if exists public.idx_tasks_org_process_links_runtime_gin;
drop index if exists public.idx_tasks_process_links_runtime_gin;

create index if not exists idx_tasks_org_process_run_stage_latest
  on public.tasks (org_id, process_run_stage_id, updated_at desc nulls last, id)
  where process_run_stage_id is not null;

create index if not exists idx_tasks_org_marketing_lead
  on public.tasks (org_id, marketing_lead_id)
  where marketing_lead_id is not null;

create index if not exists idx_tasks_org_related_product
  on public.tasks (org_id, related_product)
  where related_product is not null;

create index if not exists idx_tasks_org_related_customer
  on public.tasks (org_id, related_customer)
  where related_customer is not null;

create index if not exists idx_tasks_org_related_supplier
  on public.tasks (org_id, related_supplier)
  where related_supplier is not null;

create index if not exists idx_tasks_org_related_production_order
  on public.tasks (org_id, related_production_order)
  where related_production_order is not null;

create index if not exists idx_tasks_org_related_invoice
  on public.tasks (org_id, related_invoice)
  where related_invoice is not null;

create index if not exists idx_tasks_org_purchase_invoice
  on public.tasks (org_id, purchase_invoice_id)
  where purchase_invoice_id is not null;

create index if not exists idx_tasks_org_orphan_process_links_path_gin
  on public.tasks using gin ((recurrence_info -> 'process_links') jsonb_path_ops)
  where process_run_id is null and (recurrence_info ? 'process_links');

-- 1) Summary batch RPC (استفاده‌شده در ستون لیست‌ها)
create or replace function public.get_process_runtime_summary_batch_for_records(
  p_module_id text,
  p_record_ids uuid[]
)
returns table(record_id uuid, runs jsonb, stages jsonb)
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_module_id text := btrim(coalesce(p_module_id, ''));
  v_record_ids uuid[];
begin
  if auth.uid() is null or v_org_id is null then
    return;
  end if;

  select array_agg(distinct x)
  into v_record_ids
  from unnest(coalesce(p_record_ids, '{}'::uuid[])) as x
  where x is not null;

  if v_record_ids is null or cardinality(v_record_ids) = 0 then
    return;
  end if;

  return query
  with requested_records as materialized (
    select x as record_id
    from unnest(v_record_ids) as x
  ),
  matching_run_ids as materialized (
    select rr.record_id as requested_record_id, r.id as process_run_id
    from requested_records rr
    join public.process_runs r
      on r.org_id = v_org_id
     and r.module_id = v_module_id
     and r.record_id = rr.record_id

    union

    select rr.record_id as requested_record_id, l.process_run_id
    from requested_records rr
    join public.process_run_links l
      on l.org_id = v_org_id
     and l.module_id = v_module_id
     and l.record_id = rr.record_id
  ),
  matching_runs as materialized (
    select
      matched.requested_record_id,
      r.id,
      r.org_id,
      r.template_id,
      r.process_group_id,
      r.process_name,
      r.status,
      r.module_id,
      r.record_id,
      r.started_at,
      r.completed_at,
      r.created_at,
      r.updated_at
    from matching_run_ids matched
    join public.process_runs r
      on r.id = matched.process_run_id
     and r.org_id = v_org_id
  ),
  matched_stages as materialized (
    select
      r.requested_record_id,
      s.id,
      s.process_run_id,
      s.template_stage_id,
      s.stage_name,
      s.sort_order,
      s.status,
      s.task_id,
      s.assignee_user_id,
      s.assignee_role_id,
      s.wage,
      coalesce(
        case when s.process_node_key is not null then to_jsonb(s.process_node_key) end,
        s.metadata -> 'process_node_key'
      ) as process_node_key,
      coalesce(
        case when s.process_lane_key is not null then to_jsonb(s.process_lane_key) end,
        s.metadata -> 'process_lane_key'
      ) as process_lane_key,
      s.created_at,
      s.updated_at
    from matching_runs r
    join public.process_run_stages s
      on s.process_run_id = r.id
    where not exists (
      select 1
      from public.process_v2_deleted_stage_marks mark
      where mark.org_id = v_org_id
        and mark.process_run_stage_id = s.id
    )
  ),
  stage_task_candidates as (
    select ms.id as stage_id, t.id as task_id, t.status, t.updated_at
    from matched_stages ms
    join public.tasks t
      on t.org_id = v_org_id
     and ms.task_id is not null
     and t.id = ms.task_id

    union all

    select ms.id as stage_id, t.id as task_id, t.status, t.updated_at
    from matched_stages ms
    join public.tasks t
      on t.org_id = v_org_id
     and t.process_run_stage_id = ms.id
  ),
  stage_latest_task as (
    select distinct on (c.stage_id)
      c.stage_id,
      c.task_id,
      c.status
    from stage_task_candidates c
    order by c.stage_id, c.updated_at desc nulls last, c.task_id
  ),
  runs_agg as (
    select
      r.requested_record_id,
      jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'template_id', r.template_id,
          'process_group_id', r.process_group_id,
          'process_name', r.process_name,
          'status', r.status,
          'module_id', r.module_id,
          'record_id', r.record_id,
          'started_at', r.started_at,
          'completed_at', r.completed_at,
          'created_at', r.created_at,
          'updated_at', r.updated_at
        )
        order by r.created_at desc
      ) as runs
    from matching_runs r
    group by r.requested_record_id
  ),
  stages_agg as (
    select
      ms.requested_record_id,
      jsonb_agg(
        jsonb_build_object(
          'id', ms.id,
          'process_run_id', ms.process_run_id,
          'template_stage_id', ms.template_stage_id,
          'stage_name', ms.stage_name,
          'sort_order', ms.sort_order,
          'status', coalesce(task.status, ms.status),
          'task_id', coalesce(ms.task_id, task.task_id),
          'assignee_user_id', ms.assignee_user_id,
          'assignee_role_id', ms.assignee_role_id,
          'wage', ms.wage,
          'process_node_key', ms.process_node_key,
          'process_lane_key', ms.process_lane_key,
          'created_at', ms.created_at,
          'updated_at', ms.updated_at
        )
        order by ms.process_run_id, ms.sort_order
      ) as stages
    from matched_stages ms
    left join stage_latest_task task
      on task.stage_id = ms.id
    group by ms.requested_record_id
  )
  select
    rr.record_id,
    coalesce(ra.runs, '[]'::jsonb) as runs,
    coalesce(sa.stages, '[]'::jsonb) as stages
  from requested_records rr
  left join runs_agg ra on ra.requested_record_id = rr.record_id
  left join stages_agg sa on sa.requested_record_id = rr.record_id;
end;
$$;

revoke all on function public.get_process_runtime_summary_batch_for_records(text, uuid[]) from public;
grant execute on function public.get_process_runtime_summary_batch_for_records(text, uuid[]) to authenticated, service_role;

-- 2) Full batch RPC (استفاده‌شده در کانبان، کارت‌ها و صفحهٔ رکورد)
create or replace function public.get_process_runtime_batch_for_records(
  p_module_id text,
  p_record_ids uuid[]
)
returns table(record_id uuid, runs jsonb, stages jsonb)
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_module_id text := btrim(coalesce(p_module_id, ''));
  v_record_ids uuid[];
begin
  if auth.uid() is null or v_org_id is null then
    return;
  end if;

  select array_agg(distinct x)
  into v_record_ids
  from unnest(coalesce(p_record_ids, '{}'::uuid[])) as x
  where x is not null;

  if v_record_ids is null or cardinality(v_record_ids) = 0 then
    return;
  end if;

  return query
  with requested_records as materialized (
    select x as record_id
    from unnest(v_record_ids) as x
  ),
  matching_run_ids as materialized (
    select rr.record_id as requested_record_id, r.id as process_run_id
    from requested_records rr
    join public.process_runs r
      on r.org_id = v_org_id
     and r.module_id = v_module_id
     and r.record_id = rr.record_id

    union

    select rr.record_id as requested_record_id, l.process_run_id
    from requested_records rr
    join public.process_run_links l
      on l.org_id = v_org_id
     and l.module_id = v_module_id
     and l.record_id = rr.record_id
  ),
  matching_runs as materialized (
    select
      matched.requested_record_id,
      r.id,
      r.org_id,
      r.template_id,
      r.process_group_id,
      r.process_name,
      r.status,
      r.module_id,
      r.record_id,
      r.started_at,
      r.completed_at,
      r.created_by,
      r.updated_by,
      r.created_at,
      r.updated_at
    from matching_run_ids matched
    join public.process_runs r
      on r.id = matched.process_run_id
     and r.org_id = v_org_id
  ),
  runs_agg as (
    select
      r.requested_record_id,
      jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'template_id', r.template_id,
          'process_group_id', r.process_group_id,
          'process_name', r.process_name,
          'status', r.status,
          'module_id', r.module_id,
          'record_id', r.record_id,
          'started_at', r.started_at,
          'completed_at', r.completed_at,
          'created_at', r.created_at,
          'updated_at', r.updated_at,
          'created_by_name', creator.full_name,
          'updated_by_name', updater.full_name
        )
        order by r.created_at desc
      ) as runs
    from matching_runs r
    left join public.profiles creator
      on creator.id = r.created_by
     and creator.org_id = r.org_id
    left join public.profiles updater
      on updater.id = r.updated_by
     and updater.org_id = r.org_id
    group by r.requested_record_id
  ),
  stages_agg as (
    select
      r.requested_record_id,
      jsonb_agg(
        jsonb_build_object(
          'id', s.id,
          'process_run_id', s.process_run_id,
          'template_stage_id', s.template_stage_id,
          'stage_name', s.stage_name,
          'sort_order', s.sort_order,
          'status', s.status,
          'task_id', s.task_id,
          'assignee_user_id', s.assignee_user_id,
          'assignee_role_id', s.assignee_role_id,
          'wage', s.wage,
          'metadata', s.metadata,
          'process_node_key', coalesce(
            case when s.process_node_key is not null then to_jsonb(s.process_node_key) end,
            s.metadata -> 'process_node_key'
          ),
          'process_lane_key', coalesce(
            case when s.process_lane_key is not null then to_jsonb(s.process_lane_key) end,
            s.metadata -> 'process_lane_key'
          ),
          'created_at', s.created_at,
          'updated_at', s.updated_at
        )
        order by s.process_run_id, s.sort_order
      ) as stages
    from matching_runs r
    join public.process_run_stages s
      on s.process_run_id = r.id
    where not exists (
      select 1
      from public.process_v2_deleted_stage_marks mark
      where mark.org_id = v_org_id
        and mark.process_run_stage_id = s.id
    )
    group by r.requested_record_id
  )
  select
    rr.record_id,
    coalesce(ra.runs, '[]'::jsonb) as runs,
    coalesce(sa.stages, '[]'::jsonb) as stages
  from requested_records rr
  left join runs_agg ra on ra.requested_record_id = rr.record_id
  left join stages_agg sa on sa.requested_record_id = rr.record_id;
end;
$$;

revoke all on function public.get_process_runtime_batch_for_records(text, uuid[]) from public;
grant execute on function public.get_process_runtime_batch_for_records(text, uuid[]) to authenticated, service_role;

-- 3) Single-record runtime RPC
create or replace function public.get_process_runtime_for_record(
  p_module_id text,
  p_record_id uuid
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_module_id text := btrim(coalesce(p_module_id, ''));
  v_result jsonb;
begin
  if auth.uid() is null or v_org_id is null or p_record_id is null or v_module_id = '' then
    return jsonb_build_object('runs', '[]'::jsonb, 'stages', '[]'::jsonb);
  end if;

  with matching_run_ids as materialized (
    select r.id as process_run_id
    from public.process_runs r
    where r.org_id = v_org_id
      and r.module_id = v_module_id
      and r.record_id = p_record_id

    union

    select l.process_run_id
    from public.process_run_links l
    where l.org_id = v_org_id
      and l.module_id = v_module_id
      and l.record_id = p_record_id
  ),
  matching_runs as materialized (
    select r.*
    from matching_run_ids matched
    join public.process_runs r
      on r.id = matched.process_run_id
     and r.org_id = v_org_id
  ),
  run_rows as (
    select
      r.id,
      r.template_id,
      r.process_group_id,
      r.process_name,
      r.status,
      r.module_id,
      r.record_id,
      r.started_at,
      r.completed_at,
      r.created_at,
      r.updated_at,
      creator.full_name as created_by_name,
      updater.full_name as updated_by_name
    from matching_runs r
    left join public.profiles creator on creator.id = r.created_by and creator.org_id = r.org_id
    left join public.profiles updater on updater.id = r.updated_by and updater.org_id = r.org_id
  ),
  stage_rows as (
    select
      s.id,
      s.process_run_id,
      s.template_stage_id,
      s.stage_name,
      s.sort_order,
      s.status,
      s.task_id,
      s.assignee_user_id,
      s.assignee_role_id,
      s.wage,
      s.metadata,
      coalesce(nullif(btrim(s.process_node_key), ''), nullif(btrim(s.metadata ->> 'process_node_key'), '')) as process_node_key,
      coalesce(nullif(btrim(s.process_lane_key), ''), nullif(btrim(s.metadata ->> 'process_lane_key'), '')) as process_lane_key,
      s.created_at,
      s.updated_at
    from public.process_run_stages s
    join matching_runs r on r.id = s.process_run_id
    where not exists (
      select 1
      from public.process_v2_deleted_stage_marks mark
      where mark.org_id = v_org_id
        and mark.process_run_stage_id = s.id
    )
  )
  select jsonb_build_object(
    'runs', coalesce((select jsonb_agg(to_jsonb(rr) order by rr.created_at desc) from run_rows rr), '[]'::jsonb),
    'stages', coalesce((select jsonb_agg(to_jsonb(sr) order by sr.process_run_id, sr.sort_order) from stage_rows sr), '[]'::jsonb)
  )
  into v_result;

  return coalesce(v_result, jsonb_build_object('runs', '[]'::jsonb, 'stages', '[]'::jsonb));
end;
$$;

revoke all on function public.get_process_runtime_for_record(text, uuid) from public;
grant execute on function public.get_process_runtime_for_record(text, uuid) to authenticated, service_role;

-- 4) Tasks batch RPC
create or replace function public.get_process_runtime_tasks_batch_for_records(
  p_module_id text,
  p_record_ids uuid[]
)
returns table(record_id uuid, tasks jsonb)
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_module_id text := btrim(coalesce(p_module_id, ''));
  v_record_ids uuid[];
begin
  if auth.uid() is null or v_org_id is null then
    return;
  end if;

  select array_agg(distinct x)
  into v_record_ids
  from unnest(coalesce(p_record_ids, '{}'::uuid[])) as x
  where x is not null;

  if v_record_ids is null or cardinality(v_record_ids) = 0 then
    return;
  end if;

  return query
  with requested_records as materialized (
    select x as record_id
    from unnest(v_record_ids) as x
  ),
  matching_run_ids as materialized (
    select rr.record_id as requested_record_id, r.id as process_run_id
    from requested_records rr
    join public.process_runs r
      on r.org_id = v_org_id
     and r.module_id = v_module_id
     and r.record_id = rr.record_id

    union

    select rr.record_id as requested_record_id, l.process_run_id
    from requested_records rr
    join public.process_run_links l
      on l.org_id = v_org_id
     and l.module_id = v_module_id
     and l.record_id = rr.record_id
  ),
  matched_stages as materialized (
    select mr.requested_record_id, s.id as stage_id, s.task_id
    from matching_run_ids mr
    join public.process_run_stages s
      on s.process_run_id = mr.process_run_id
  ),
  matched_task_ids as (
    select rr.record_id, t.id as task_id
    from requested_records rr
    join public.tasks t
      on t.org_id = v_org_id
     and t.source_module_id = v_module_id
     and t.source_record_id = rr.record_id

    union

    select rr.record_id, t.id as task_id
    from requested_records rr
    join public.tasks t
      on t.org_id = v_org_id
     and t.process_run_id is null
     and (t.recurrence_info ? 'process_links')
     and (t.recurrence_info -> 'process_links') @> jsonb_build_object(v_module_id, rr.record_id::text)

    union

    select rr.record_id, t.id as task_id
    from requested_records rr
    join public.tasks t
      on v_module_id = 'process_runs'
     and t.org_id = v_org_id
     and t.process_run_id = rr.record_id

    union

    select rr.record_id, t.id as task_id
    from requested_records rr
    join public.tasks t
      on v_module_id = 'projects'
     and t.org_id = v_org_id
     and t.project_id = rr.record_id

    union

    select rr.record_id, t.id as task_id
    from requested_records rr
    join public.tasks t
      on v_module_id = 'marketing_leads'
     and t.org_id = v_org_id
     and t.marketing_lead_id = rr.record_id

    union

    select rr.record_id, t.id as task_id
    from requested_records rr
    join public.tasks t
      on v_module_id = 'products'
     and t.org_id = v_org_id
     and t.related_product = rr.record_id

    union

    select rr.record_id, t.id as task_id
    from requested_records rr
    join public.tasks t
      on v_module_id = 'customers'
     and t.org_id = v_org_id
     and t.related_customer = rr.record_id

    union

    select rr.record_id, t.id as task_id
    from requested_records rr
    join public.tasks t
      on v_module_id = 'suppliers'
     and t.org_id = v_org_id
     and t.related_supplier = rr.record_id

    union

    select rr.record_id, t.id as task_id
    from requested_records rr
    join public.tasks t
      on v_module_id = 'production_orders'
     and t.org_id = v_org_id
     and t.related_production_order = rr.record_id

    union

    select rr.record_id, t.id as task_id
    from requested_records rr
    join public.tasks t
      on v_module_id = 'invoices'
     and t.org_id = v_org_id
     and t.related_invoice = rr.record_id

    union

    select rr.record_id, t.id as task_id
    from requested_records rr
    join public.tasks t
      on v_module_id = 'purchase_invoices'
     and t.org_id = v_org_id
     and t.purchase_invoice_id = rr.record_id

    union

    select mr.requested_record_id, t.id as task_id
    from matching_run_ids mr
    join public.tasks t
      on t.org_id = v_org_id
     and t.process_run_id = mr.process_run_id

    union

    select ms.requested_record_id, t.id as task_id
    from matched_stages ms
    join public.tasks t
      on t.org_id = v_org_id
     and ms.task_id is not null
     and t.id = ms.task_id

    union

    select ms.requested_record_id, t.id as task_id
    from matched_stages ms
    join public.tasks t
      on t.org_id = v_org_id
     and t.process_run_stage_id = ms.stage_id
  ),
  tasks_agg as (
    select
      matched.record_id,
      jsonb_agg(
        jsonb_build_object(
          'id', t.id,
          'name', t.name,
          'status', t.status,
          'task_type', t.task_type,
          'assignee_id', t.assignee_id,
          'assignee_role_id', t.assignee_role_id,
          'assignee_type', t.assignee_type,
          'sort_order', t.sort_order,
          'process_group_id', t.process_group_id,
          'process_run_id', t.process_run_id,
          'process_run_stage_id', t.process_run_stage_id,
          'recurrence_info', t.recurrence_info,
          'source_module_id', t.source_module_id,
          'source_record_id', t.source_record_id,
          'source_template_id', t.source_template_id,
          'source_stage_sort_order', t.source_stage_sort_order,
          'process_node_key', t.process_node_key,
          'process_lane_key', t.process_lane_key,
          'due_date', t.due_date,
          'created_at', t.created_at,
          'updated_at', t.updated_at
        )
        order by t.sort_order nulls last, t.source_stage_sort_order nulls last, t.due_date nulls last, t.id
      ) as tasks
    from matched_task_ids matched
    join public.tasks t
      on t.id = matched.task_id
     and t.org_id = v_org_id
    group by matched.record_id
  )
  select
    rr.record_id,
    coalesce(ta.tasks, '[]'::jsonb) as tasks
  from requested_records rr
  left join tasks_agg ta on ta.record_id = rr.record_id;
end;
$$;

revoke all on function public.get_process_runtime_tasks_batch_for_records(text, uuid[]) from public;
grant execute on function public.get_process_runtime_tasks_batch_for_records(text, uuid[]) to authenticated, service_role;

-- 5) Single-record tasks RPC
create or replace function public.get_process_runtime_tasks_for_record(
  p_module_id text,
  p_record_id uuid,
  p_task_ids uuid[] default '{}'::uuid[],
  p_process_run_ids uuid[] default '{}'::uuid[],
  p_process_run_stage_ids uuid[] default '{}'::uuid[]
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_org_id uuid := public.current_org_id();
  v_module_id text := btrim(coalesce(p_module_id, ''));
  v_task_ids uuid[] := coalesce(p_task_ids, '{}'::uuid[]);
  v_run_ids uuid[] := coalesce(p_process_run_ids, '{}'::uuid[]);
  v_stage_ids uuid[] := coalesce(p_process_run_stage_ids, '{}'::uuid[]);
  v_result jsonb;
begin
  if auth.uid() is null or v_org_id is null then
    return '[]'::jsonb;
  end if;

  with matching_run_ids as materialized (
    select r.id as process_run_id
    from public.process_runs r
    where p_record_id is not null
      and v_module_id <> ''
      and r.org_id = v_org_id
      and (
        (v_module_id = 'process_runs' and r.id = p_record_id)
        or (r.module_id = v_module_id and r.record_id = p_record_id)
      )

    union

    select l.process_run_id
    from public.process_run_links l
    where p_record_id is not null
      and v_module_id <> ''
      and l.org_id = v_org_id
      and l.module_id = v_module_id
      and l.record_id = p_record_id

    union

    select x as process_run_id
    from unnest(v_run_ids) as x
    where cardinality(v_run_ids) > 0
  ),
  matched_stages as materialized (
    select s.id as stage_id, s.task_id
    from matching_run_ids mr
    join public.process_run_stages s
      on s.process_run_id = mr.process_run_id
  ),
  matched_task_ids as (
    select t.id as task_id
    from public.tasks t
    where t.org_id = v_org_id
      and cardinality(v_task_ids) > 0
      and t.id = any(v_task_ids)

    union

    select t.id as task_id
    from public.tasks t
    where t.org_id = v_org_id
      and cardinality(v_run_ids) > 0
      and t.process_run_id = any(v_run_ids)

    union

    select t.id as task_id
    from public.tasks t
    where t.org_id = v_org_id
      and cardinality(v_stage_ids) > 0
      and t.process_run_stage_id = any(v_stage_ids)

    union

    select t.id as task_id
    from public.tasks t
    where p_record_id is not null
      and v_module_id <> ''
      and t.org_id = v_org_id
      and t.source_module_id = v_module_id
      and t.source_record_id = p_record_id

    union

    select t.id as task_id
    from public.tasks t
    where p_record_id is not null
      and v_module_id <> ''
      and t.org_id = v_org_id
      and t.process_run_id is null
      and (t.recurrence_info ? 'process_links')
      and (t.recurrence_info -> 'process_links') @> jsonb_build_object(v_module_id, p_record_id::text)

    union

    select t.id as task_id
    from matching_run_ids mr
    join public.tasks t
      on t.org_id = v_org_id
     and t.process_run_id = mr.process_run_id

    union

    select t.id as task_id
    from matched_stages ms
    join public.tasks t
      on t.org_id = v_org_id
     and ms.task_id is not null
     and t.id = ms.task_id

    union

    select t.id as task_id
    from matched_stages ms
    join public.tasks t
      on t.org_id = v_org_id
     and t.process_run_stage_id = ms.stage_id

    union

    select t.id as task_id
    from public.tasks t
    where p_record_id is not null and v_module_id = 'projects' and t.org_id = v_org_id and t.project_id = p_record_id

    union

    select t.id as task_id
    from public.tasks t
    where p_record_id is not null and v_module_id = 'marketing_leads' and t.org_id = v_org_id and t.marketing_lead_id = p_record_id

    union

    select t.id as task_id
    from public.tasks t
    where p_record_id is not null and v_module_id = 'products' and t.org_id = v_org_id and t.related_product = p_record_id

    union

    select t.id as task_id
    from public.tasks t
    where p_record_id is not null and v_module_id = 'customers' and t.org_id = v_org_id and t.related_customer = p_record_id

    union

    select t.id as task_id
    from public.tasks t
    where p_record_id is not null and v_module_id = 'suppliers' and t.org_id = v_org_id and t.related_supplier = p_record_id

    union

    select t.id as task_id
    from public.tasks t
    where p_record_id is not null and v_module_id = 'production_orders' and t.org_id = v_org_id and t.related_production_order = p_record_id

    union

    select t.id as task_id
    from public.tasks t
    where p_record_id is not null and v_module_id = 'invoices' and t.org_id = v_org_id and t.related_invoice = p_record_id

    union

    select t.id as task_id
    from public.tasks t
    where p_record_id is not null and v_module_id = 'purchase_invoices' and t.org_id = v_org_id and t.purchase_invoice_id = p_record_id
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'status', t.status,
        'task_type', t.task_type,
        'assignee_id', t.assignee_id,
        'assignee_role_id', t.assignee_role_id,
        'assignee_type', t.assignee_type,
        'sort_order', t.sort_order,
        'process_group_id', t.process_group_id,
        'process_run_id', t.process_run_id,
        'process_run_stage_id', t.process_run_stage_id,
        'recurrence_info', t.recurrence_info,
        'source_module_id', t.source_module_id,
        'source_record_id', t.source_record_id,
        'source_template_id', t.source_template_id,
        'source_stage_sort_order', t.source_stage_sort_order,
        'process_node_key', t.process_node_key,
        'process_lane_key', t.process_lane_key,
        'due_date', t.due_date,
        'created_at', t.created_at,
        'updated_at', t.updated_at
      )
      order by t.sort_order nulls last, t.source_stage_sort_order nulls last, t.due_date nulls last, t.id
    ),
    '[]'::jsonb
  )
  into v_result
  from matched_task_ids matched
  join public.tasks t
    on t.id = matched.task_id
   and t.org_id = v_org_id;

  return coalesce(v_result, '[]'::jsonb);
end;
$$;

revoke all on function public.get_process_runtime_tasks_for_record(text, uuid, uuid[], uuid[], uuid[]) from public;
grant execute on function public.get_process_runtime_tasks_for_record(text, uuid, uuid[], uuid[], uuid[]) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
