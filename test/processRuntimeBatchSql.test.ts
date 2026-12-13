// @vitest-environment node
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const schema = readFileSync('database_v1_bootstrap_clean.sql', 'utf8');
const migration = readFileSync('database_v1_phase657_process_runtime_performance.sql', 'utf8');

const ORG_A = '71000000-0000-4000-8000-000000000001';
const ORG_B = '71000000-0000-4000-8000-000000000002';
const USER_A = '72000000-0000-4000-8000-000000000001';
const USER_B = '72000000-0000-4000-8000-000000000002';

const extractTableSql = (tableName: string) => {
  const match = schema.match(new RegExp(String.raw`CREATE TABLE public\.${tableName} \([\s\S]*?\n\);`))?.[0];
  if (!match) throw new Error(`Missing table SQL for ${tableName}`);
  return match;
};

let db: PGlite;

const setActor = async (orgId: string | null, userId: string | null) => {
  await db.query("select set_config('test.org', $1, false), set_config('test.user', $2, false)", [
    orgId || '',
    userId || '',
  ]);
};

describe('phase 657 process runtime performance and tenant isolation SQL', () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user', true), '')::uuid$$;
      create function auth.role() returns text language sql stable as $$select 'authenticated'::text$$;
      grant usage on schema auth to authenticated;
      grant execute on function auth.uid() to authenticated;
      grant execute on function auth.role() to authenticated;
      create function public.current_org_id() returns uuid language sql stable as $$select nullif(current_setting('test.org', true), '')::uuid$$;

      create table public.organizations (id uuid primary key, name text);
      create table public.profiles (id uuid primary key, org_id uuid, full_name text);
      create table public.process_templates (id uuid primary key default gen_random_uuid(), org_id uuid, name text);
      create table public.process_template_stages (id uuid primary key default gen_random_uuid(), template_id uuid, stage_name text);
      create table public.recycle_bin_records (id uuid primary key default gen_random_uuid(), org_id uuid, source_table text, source_record_id uuid, deleted_by uuid, record_title text, deleted_at timestamptz default now());
      create table public.emitted_activities (org_id uuid, module_id text, record_id text, action text);

      create function public.kalam_safe_uuid(p_text text) returns uuid language sql immutable as $$
        select case when p_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_text::uuid else null end;
      $$;
      create function public.kalam_record_audit_title(p_row jsonb) returns text language sql immutable as $$
        select coalesce(nullif(p_row->>'name', ''), nullif(p_row->>'process_name', ''), 'عنوان');
      $$;
      create function public.kalam_record_activity_emit(
        p_org_id uuid, p_module_id text, p_record_id text, p_action text, p_actor uuid,
        p_title text, p_field_key text, p_field_label text, p_old text, p_new text, p_meta jsonb
      ) returns void language plpgsql as $$
      begin
        insert into public.emitted_activities (org_id, module_id, record_id, action)
        values (p_org_id, p_module_id, p_record_id, p_action);
      end;
      $$;
      create function public.kalam_record_activity_custom_task_changes(uuid, text, uuid, text, jsonb, jsonb) returns boolean language sql immutable as $$select false$$;
      create function public.kalam_record_activity_field_label(uuid, text, text) returns text language sql immutable as $$select $3$$;
      create function public.kalam_record_activity_table_changes(uuid, text, text, uuid, text, text, text, jsonb, jsonb) returns boolean language sql immutable as $$select false$$;
    `);

    for (const table of [
      'process_runs',
      'process_run_links',
      'process_run_stages',
      'process_v2_deleted_stage_marks',
      'tasks',
    ]) {
      await db.exec(extractTableSql(table));
    }

    await db.exec(`
      alter table public.process_runs add primary key (id);
      alter table public.process_run_links add primary key (id);
      alter table public.process_run_stages add primary key (id);
      alter table public.tasks add primary key (id);
      create unique index idx_process_run_links_unique on public.process_run_links (process_run_id, module_id, record_id);
      create unique index idx_process_v2_deleted_stage_marks_unique on public.process_v2_deleted_stage_marks (org_id, process_run_stage_id);
      create index idx_process_runs_org_module_record on public.process_runs (org_id, module_id, record_id, created_at desc);
      create index idx_process_run_links_org_module_record_run on public.process_run_links (org_id, module_id, record_id, process_run_id);
      create index idx_process_run_stages_run on public.process_run_stages (process_run_id, sort_order);
      create index idx_tasks_org_process_run_runtime on public.tasks (org_id, process_run_id);
      create index idx_tasks_org_process_run_stage on public.tasks (org_id, process_run_stage_id) where process_run_stage_id is not null;
      create index idx_tasks_org_source_record_sort on public.tasks (org_id, source_module_id, source_record_id, sort_order) where source_module_id is not null and source_record_id is not null;
      create index idx_tasks_org_project_sort on public.tasks (org_id, project_id, sort_order) where project_id is not null;

      alter table public.process_runs enable row level security;
      alter table public.process_run_links enable row level security;
      alter table public.process_run_stages enable row level security;
      alter table public.process_v2_deleted_stage_marks enable row level security;
      alter table public.tasks enable row level security;

      create policy p_process_runs_org_all on public.process_runs to authenticated using (org_id = public.current_org_id()) with check (org_id = public.current_org_id());
      create policy p_process_run_links_org_all on public.process_run_links to authenticated using (org_id = public.current_org_id()) with check (org_id = public.current_org_id());
      create policy p_process_run_stages_org_all on public.process_run_stages to authenticated using (exists (select 1 from public.process_runs r where r.id = process_run_stages.process_run_id and r.org_id = public.current_org_id()));
      create policy p_process_v2_deleted_stage_marks_org_all on public.process_v2_deleted_stage_marks to authenticated using (org_id = public.current_org_id()) with check (org_id = public.current_org_id());
      create policy p_tasks_org_all on public.tasks to authenticated using (org_id = public.current_org_id()) with check (org_id = public.current_org_id());

      grant select, insert, update, delete on public.process_runs, public.process_run_links, public.process_run_stages, public.process_v2_deleted_stage_marks, public.tasks, public.profiles to authenticated;

      insert into public.organizations values ('${ORG_A}', 'Org A'), ('${ORG_B}', 'Org B');
      insert into public.profiles values ('${USER_A}', '${ORG_A}', 'کاربر الف'), ('${USER_B}', '${ORG_B}', 'کاربر ب');
    `);

    const projectA1 = '81000000-0000-4000-8000-000000000001';
    const customerA1 = '82000000-0000-4000-8000-000000000001';
    const invoiceA1 = '83000000-0000-4000-8000-000000000001';
    const projectB1 = '81000000-0000-4000-8000-000000000099';
    const runA1 = '91000000-0000-4000-8000-000000000001';
    const runB1 = '91000000-0000-4000-8000-000000000099';
    const stageA1 = '92000000-0000-4000-8000-000000000001';
    const stageA2Deleted = '92000000-0000-4000-8000-000000000002';
    const taskA1 = '93000000-0000-4000-8000-000000000001';
    const orphanTaskA = '93000000-0000-4000-8000-000000000002';

    // Seed pre-migration rows WITHOUT populating process_run_links (verifies backfill)
    await db.exec(`
      insert into public.process_runs (id, org_id, module_id, record_id, process_name, status, created_by, updated_by)
      values
        ('${runA1}', '${ORG_A}', 'projects', '${projectA1}', 'فرآیند پروژه الف', 'active', '${USER_A}', '${USER_A}'),
        ('${runB1}', '${ORG_B}', 'projects', '${projectB1}', 'فرآیند سازمان ب', 'active', '${USER_B}', '${USER_B}');

      insert into public.process_run_stages (id, process_run_id, stage_name, sort_order, status, task_id, metadata)
      values
        ('${stageA1}', '${runA1}', 'طراحی', 10, 'todo', '${taskA1}', jsonb_build_object('process_link_map', jsonb_build_object('customers', '${customerA1}'), 'process_node_key', 'design_node', 'process_lane_key', 'design_lane')),
        ('${stageA2Deleted}', '${runA1}', 'مرحله حذف‌شده', 20, 'todo', null, '{}'::jsonb);

      insert into public.process_v2_deleted_stage_marks (org_id, process_run_stage_id, process_run_id)
      values ('${ORG_A}', '${stageA2Deleted}', '${runA1}');

      insert into public.tasks (id, org_id, name, status, process_run_id, process_run_stage_id, recurrence_info)
      values
        ('${taskA1}', '${ORG_A}', 'اجرای طراحی', 'in_progress', '${runA1}', '${stageA1}', jsonb_build_object('process_links', jsonb_build_object('invoices', '${invoiceA1}'))),
        ('${orphanTaskA}', '${ORG_A}', 'فعالیت آزاد متصل', 'todo', null, null, jsonb_build_object('process_links', jsonb_build_object('projects', '${projectA1}')));
    `);

    // Apply migration twice to guarantee idempotency
    await db.exec(migration);
    await db.exec(migration);

    // Attach activity trigger to process_run_links to verify zero activity noise on trigger sync
    await db.exec(`
      create trigger trg_kalam_record_activity_after
      after insert or delete or update on public.process_run_links
      for each row execute function public.kalam_record_activity_after();
    `);
  });

  afterAll(async () => {
    await db.close();
  });

  it('backfills primary, stage metadata, and task links into process_run_links and resolves summary/full/tasks as authenticated', async () => {
    const projectA1 = '81000000-0000-4000-8000-000000000001';
    const customerA1 = '82000000-0000-4000-8000-000000000001';
    const invoiceA1 = '83000000-0000-4000-8000-000000000001';
    const emptyRecord = '89000000-0000-4000-8000-000000000001';

    await setActor(ORG_A, USER_A);
    await db.exec('set role authenticated;');

    const summary = await db.query<any>(
      'select * from public.get_process_runtime_summary_batch_for_records($1, $2::uuid[])',
      ['customers', [customerA1, emptyRecord]],
    );
    expect(summary.rows).toHaveLength(2);
    const matchedCustomer = summary.rows.find((row) => row.record_id === customerA1);
    const unmatched = summary.rows.find((row) => row.record_id === emptyRecord);
    expect(matchedCustomer.runs).toHaveLength(1);
    expect(matchedCustomer.runs[0].process_name).toBe('فرآیند پروژه الف');
    // Tombstoned stage is excluded and task status overrides stage status
    expect(matchedCustomer.stages).toHaveLength(1);
    expect(matchedCustomer.stages[0]).toMatchObject({
      stage_name: 'طراحی',
      status: 'in_progress',
      process_node_key: 'design_node',
      process_lane_key: 'design_lane',
    });
    expect(unmatched.runs).toEqual([]);
    expect(unmatched.stages).toEqual([]);

    const fullBatch = await db.query<any>(
      'select * from public.get_process_runtime_batch_for_records($1, $2::uuid[])',
      ['invoices', [invoiceA1]],
    );
    expect(fullBatch.rows[0].runs[0].created_by_name).toBe('کاربر الف');
    expect(fullBatch.rows[0].stages).toHaveLength(1);

    const tasksBatch = await db.query<any>(
      'select * from public.get_process_runtime_tasks_batch_for_records($1, $2::uuid[])',
      ['projects', [projectA1]],
    );
    expect(tasksBatch.rows[0].tasks.map((t: any) => t.name).sort()).toEqual([
      'اجرای طراحی',
      'فعالیت آزاد متصل',
    ]);

    const singleRuntime = await db.query<any>(
      'select public.get_process_runtime_for_record($1, $2::uuid) as runtime',
      ['customers', customerA1],
    );
    expect(singleRuntime.rows[0].runtime.runs).toHaveLength(1);
    expect(singleRuntime.rows[0].runtime.stages).toHaveLength(1);

    await db.exec('reset role;');
  });

  it('keeps process_run_links synchronized on live stage/task updates without emitting changelog activity', async () => {
    const runA1 = '91000000-0000-4000-8000-000000000001';
    const stageA3 = '92000000-0000-4000-8000-000000000003';
    const dynamicCustomer = '82000000-0000-4000-8000-000000000077';

    await db.exec(`
      insert into public.process_run_stages (id, process_run_id, stage_name, sort_order, metadata)
      values ('${stageA3}', '${runA1}', 'مرحله جدید', 30, jsonb_build_object('process_link_map', jsonb_build_object('customers', '${dynamicCustomer}')));
    `);

    await setActor(ORG_A, USER_A);
    await db.exec('set role authenticated;');

    const beforeRemove = await db.query<any>(
      'select * from public.get_process_runtime_summary_batch_for_records($1, $2::uuid[])',
      ['customers', [dynamicCustomer]],
    );
    expect(beforeRemove.rows[0].runs).toHaveLength(1);

    await db.exec('reset role;');
    await db.exec(`
      update public.process_run_stages
      set metadata = '{}'::jsonb
      where id = '${stageA3}';
    `);

    await setActor(ORG_A, USER_A);
    await db.exec('set role authenticated;');
    const afterRemove = await db.query<any>(
      'select * from public.get_process_runtime_summary_batch_for_records($1, $2::uuid[])',
      ['customers', [dynamicCustomer]],
    );
    expect(afterRemove.rows[0].runs).toEqual([]);
    await db.exec('reset role;');

    const activities = await db.query<any>(
      "select count(*)::int as cnt from public.emitted_activities where module_id = 'process_run_links'",
    );
    expect(activities.rows[0].cnt).toBe(0);
  });

  it('fails closed across tenants and when org/auth context is missing', async () => {
    const projectA1 = '81000000-0000-4000-8000-000000000001';
    const projectB1 = '81000000-0000-4000-8000-000000000099';

    // Org B cannot read Org A's processes
    await setActor(ORG_B, USER_B);
    await db.exec('set role authenticated;');
    const crossOrg = await db.query<any>(
      'select * from public.get_process_runtime_summary_batch_for_records($1, $2::uuid[])',
      ['projects', [projectA1, projectB1]],
    );
    expect(crossOrg.rows.find((r) => r.record_id === projectA1).runs).toEqual([]);
    expect(crossOrg.rows.find((r) => r.record_id === projectB1).runs).toHaveLength(1);

    // Null org fails closed (0 rows)
    await setActor(null, USER_A);
    const nullOrg = await db.query<any>(
      'select * from public.get_process_runtime_summary_batch_for_records($1, $2::uuid[])',
      ['projects', [projectA1]],
    );
    expect(nullOrg.rows).toEqual([]);

    // Null auth.uid fails closed (0 rows)
    await setActor(ORG_A, null);
    const nullUser = await db.query<any>(
      'select * from public.get_process_runtime_summary_batch_for_records($1, $2::uuid[])',
      ['projects', [projectA1]],
    );
    expect(nullUser.rows).toEqual([]);

    await db.exec('reset role;');
  });
});
