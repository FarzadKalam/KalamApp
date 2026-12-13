import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAppRuntimeCache } from './appRuntimeCache';
import { clearOrganizationContext } from './organizationContext';
import { fetchProcessRuntimeTasksForRecord } from './processRuntimeTasks';

const RECORD_A = '11111111-1111-4111-8111-111111111111';
const RECORD_B = '22222222-2222-4222-8222-222222222222';
const makeRecordId = (index: number) =>
  `22222222-2222-4222-8222-${String(index).padStart(12, '0')}`;

describe('process runtime task batching', () => {
  beforeEach(() => {
    clearAppRuntimeCache('process-runtime-tasks:');
    clearOrganizationContext();
  });

  it('loads task cards for multiple records with one batch RPC', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [
        { record_id: RECORD_A, tasks: [{ id: 'task-a', process_run_id: 'run-a' }] },
        { record_id: RECORD_B, tasks: [{ id: 'task-b', process_run_id: 'run-b' }] },
      ],
      error: null,
    });

    const [first, second] = await Promise.all([
      fetchProcessRuntimeTasksForRecord({ rpc }, 'projects', RECORD_A, { runs: [], stages: [] }),
      fetchProcessRuntimeTasksForRecord({ rpc }, 'projects', RECORD_B, { runs: [], stages: [] }),
    ]);

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('get_process_runtime_tasks_batch_for_records', {
      p_module_id: 'projects',
      p_record_ids: [RECORD_A, RECORD_B],
    });
    expect(first).toEqual([{ id: 'task-a', process_run_id: 'run-a' }]);
    expect(second).toEqual([{ id: 'task-b', process_run_id: 'run-b' }]);
  });

  it('uses the lightweight record RPC for a single runtime card', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [{ id: 'task-a' }], error: null });

    const tasks = await fetchProcessRuntimeTasksForRecord(
      { rpc },
      'projects',
      RECORD_A,
      { runs: [], stages: [] },
    );

    expect(tasks).toEqual([{ id: 'task-a' }]);
    expect(rpc).toHaveBeenCalledWith('get_process_runtime_tasks_for_record', expect.objectContaining({
      p_module_id: 'projects',
      p_record_id: RECORD_A,
    }));
    expect(rpc).not.toHaveBeenCalledWith('get_process_runtime_tasks_batch_for_records', expect.anything());
  });

  it('uses controlled single-record fallback after an internal batch failure without duplicating records', async () => {
    const rpc = vi.fn(async (name: string, params: any) => {
      if (name === 'get_process_runtime_tasks_batch_for_records') {
        return { data: null, error: { code: 'XX000', message: 'internal error in batch runtime function' } };
      }
      return { data: [{ id: `task:${params.p_record_id}` }], error: null };
    });

    const [first, second, third] = await Promise.all([
      fetchProcessRuntimeTasksForRecord({ rpc }, 'projects', RECORD_A, { runs: [], stages: [] }, { force: true }),
      fetchProcessRuntimeTasksForRecord({ rpc }, 'projects', RECORD_A, { runs: [], stages: [] }, { force: true }),
      fetchProcessRuntimeTasksForRecord({ rpc }, 'projects', RECORD_B, { runs: [], stages: [] }, { force: true }),
    ]);

    expect(first).toEqual([{ id: `task:${RECORD_A}` }]);
    expect(second).toEqual([{ id: `task:${RECORD_A}` }]);
    expect(third).toEqual([{ id: `task:${RECORD_B}` }]);
    expect(rpc).toHaveBeenCalledTimes(3);
  });

  it('splits a timed-out batch and still resolves every record', async () => {
    const rpc = vi.fn(async (name: string, params: any) => {
      if (name !== 'get_process_runtime_tasks_batch_for_records') return { data: [], error: null };
      if (params.p_record_ids.length > 1) {
        return { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } };
      }
      const recordId = params.p_record_ids[0];
      return { data: [{ record_id: recordId, tasks: [{ id: `task:${recordId}` }] }], error: null };
    });

    const [first, second] = await Promise.all([
      fetchProcessRuntimeTasksForRecord({ rpc }, 'invoices', RECORD_A, { runs: [], stages: [] }, { force: true }),
      fetchProcessRuntimeTasksForRecord({ rpc }, 'invoices', RECORD_B, { runs: [], stages: [] }, { force: true }),
    ]);

    expect(first).toEqual([{ id: `task:${RECORD_A}` }]);
    expect(second).toEqual([{ id: `task:${RECORD_B}` }]);
    expect(rpc).toHaveBeenCalledTimes(3);
  });

  it('chunks large task batches into 25-record chunks with bounded concurrency <= 2', async () => {
    let active = 0;
    let maxActive = 0;
    const rpc = vi.fn(async (_name: string, params: any) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;
      return {
        data: params.p_record_ids.map((id: string) => ({ record_id: id, tasks: [{ id: `t:${id}` }] })),
        error: null,
      };
    });

    const ids = Array.from({ length: 55 }, (_, idx) => makeRecordId(idx + 1));
    const results = await Promise.all(
      ids.map((id) => fetchProcessRuntimeTasksForRecord({ rpc }, 'projects', id, { runs: [], stages: [] }, { force: true })),
    );

    expect(rpc).toHaveBeenCalledTimes(3);
    expect(rpc.mock.calls.map((call) => call[1].p_record_ids.length)).toEqual([25, 25, 5]);
    expect(maxActive).toBeLessThanOrEqual(2);
    expect(results[54]).toEqual([{ id: `t:${ids[54]}` }]);
  });
});
