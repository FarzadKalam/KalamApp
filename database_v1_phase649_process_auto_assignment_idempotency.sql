begin;

create or replace function public.guard_process_v2_auto_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.recurrence_info->'process_v2_auto_assignment' is distinct from 'true'::jsonb then
    return new;
  end if;

  -- This flag describes one insert and must not be inherited when copying a task.
  new.recurrence_info := new.recurrence_info - 'process_v2_auto_assignment';

  if new.org_id is null or new.process_run_id is null or new.process_run_stage_id is null
    or (auth.role() = 'authenticated' and new.org_id is distinct from public.current_org_id()) then
    raise exception 'اجرای معتبر مرحلهٔ فرآیند پیدا نشد.' using errcode = '42501';
  end if;

  perform 1
  from public.process_run_stages s
  join public.process_runs r on r.id = s.process_run_id
  where s.id = new.process_run_stage_id
    and r.id = new.process_run_id
    and r.org_id = new.org_id
    and r.module_id = new.source_module_id
    and r.record_id = new.source_record_id
  for update of s;
  if not found then
    raise exception 'اجرای معتبر مرحلهٔ فرآیند پیدا نشد.' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.tasks t
    where t.org_id = new.org_id and t.process_run_stage_id = new.process_run_stage_id
  ) then
    return null;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_process_v2_auto_assignment() from public, anon, authenticated;
-- Run after the normal task write-permission check.
drop trigger if exists zz_guard_process_v2_auto_assignment on public.tasks;
create trigger zz_guard_process_v2_auto_assignment
before insert on public.tasks
for each row execute function public.guard_process_v2_auto_assignment();

commit;
