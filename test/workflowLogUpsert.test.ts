// @vitest-environment node
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

it('reconciles a scheduled report once and keeps unrelated legacy logs', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table public.workflow_logs (execution_run_key text, status text);
      create unique index uq_workflow_logs_execution_run_key
        on public.workflow_logs(execution_run_key) where execution_run_key is not null;
      insert into public.workflow_logs values (null,'legacy'),(null,'legacy'),('run','pending');
    `);
    const sql = readFileSync(new URL('../database_v1_phase686_workflow_log_upsert_key.sql', import.meta.url), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
    await db.exec(`
      insert into public.workflow_logs values ('run','success')
      on conflict (execution_run_key) do update set status=excluded.status;
    `);
    const result = await db.query('select status from public.workflow_logs order by status');
    expect(result.rows).toEqual([{status: 'legacy'}, {status: 'legacy'}, {status: 'success'}]);
  } finally {
    await db.close();
  }
}, 30000);
