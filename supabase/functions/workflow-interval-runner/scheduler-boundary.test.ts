// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = (name: string) => readFileSync(new URL('../../../database_v1_phase' + name + '.sql', import.meta.url), 'utf8');
const scheduler = (name: string) => {
  const sql = migration(name);
  const start = sql.indexOf('create or replace function public.queue_due_interval_workflows()');
  const end = sql.indexOf('grant execute on function public.queue_due_interval_workflows() to service_role;', start);
  if (start < 0 || end < start) throw new Error('Scheduler or its service-only grant is missing');
  return sql.slice(start, end).replace(/\s+/g, ' ').trim();
};
const restored = scheduler('685_restore_agent_task_scheduler_boundary');

describe('ordinary interval scheduling and agent jobs', () => {
  it('excludes confirmed agent tasks before modifying the legacy queue', () => {
    const workflowUpdate = restored.split('update public.report_definitions')[0];
    expect(workflowUpdate).toContain("and w.trigger_type = 'interval' and w.agent_task_config is null and w.server_queued_at is null");
    expect(restored).toContain('security definer set search_path = public');
    expect(restored).toContain('revoke all on function public.queue_due_interval_workflows() from public, anon, authenticated;');
  });

  it('limits only fixed daily reminders to the current scheduling day', () => {
    expect(restored).toContain("w.interval_unit = 'day' and w.interval_value = 1 and nullif(w.interval_at, '') is not null");
    expect(restored).toContain("date_trunc('day', v_now, 'Asia/Tehran')");
    expect(restored).toContain("else '-infinity'::timestamptz");
  });

  it('retains all report archive and notification logic', () => {
    const reports = (sql: string) => sql.slice(sql.indexOf('update public.report_definitions'));
    expect(reports(restored)).toEqual(reports(scheduler('678_report_result_snapshots_and_archive')));
    expect(restored).toContain('set archive_server_queued_at = v_now');
    expect(restored).toContain('set notification_server_queued_at = v_now');
  });
});
