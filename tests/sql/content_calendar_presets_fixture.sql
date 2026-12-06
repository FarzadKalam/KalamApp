-- Isolated test schema used by CI for the calendar-specific RLS and write contract.
do $$
begin
  if not exists(select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists(select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
end $$;
create schema auth;
grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('fixture.user_id', true), '')::uuid
$$;
create function public.current_org_id() returns uuid language sql stable as $$
  select nullif(current_setting('fixture.org_id', true), '')::uuid
$$;
create function public.current_user_can_access_content_calendar() returns boolean language sql stable as $$
  select current_setting('fixture.calendar_enabled', true) = 'yes'
$$;
create function public.current_user_has_role_permission_entry(text, text, text, boolean) returns boolean language sql stable as $$
  select $2 = 'view' or current_setting('fixture.calendar_edit', true) = 'yes'
$$;
create function public.enforce_saas_org_readonly() returns trigger language plpgsql as $$ begin return null; end; $$;
create function public.local_installation_write_fence() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create table public.organizations(id uuid primary key);
create table public.content_calendars(id uuid primary key, org_id uuid not null, execution_process_draft jsonb not null default '[]');
create table public.process_runs(id uuid primary key, org_id uuid not null, module_id text, record_id uuid);
create table public.process_run_stages(
  id uuid primary key, process_run_id uuid not null, task_id uuid, stage_name text, planned_start_at timestamptz,
  planned_due_at timestamptz, metadata jsonb not null default '{}'
);
create table public.fixture_deleted_stages(id uuid primary key);
create function public.delete_process_run_stages_v2_safe(uuid[], uuid, text, uuid) returns integer language sql as $$
  with marks as (insert into public.fixture_deleted_stages select unnest($1) returning id) select count(*)::integer from marks
$$;
grant select, update on public.content_calendars, public.process_run_stages to authenticated;
grant select on public.process_runs, public.fixture_deleted_stages to authenticated;
grant insert on public.fixture_deleted_stages to authenticated;
alter table public.content_calendars enable row level security;
create policy calendar_scope on public.content_calendars to authenticated
  using (org_id = public.current_org_id()) with check (org_id = public.current_org_id());
insert into public.organizations values ('20000000-0000-0000-0000-000000000001'), ('20000000-0000-0000-0000-000000000002');
insert into public.content_calendars(id, org_id) values
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002');
