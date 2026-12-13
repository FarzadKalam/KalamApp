import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAppRuntimeCache } from './appRuntimeCache';
import { clearOrganizationContext, selectOrganizationContext } from './organizationContext';
import { fetchProcessRuntimeBatchForRecord } from './processRuntimeBatch';

const RECORD_A = '11111111-1111-4111-8111-111111111111';
const RECORD_B = '22222222-2222-4222-8222-222222222222';
const ORG_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ORG_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const makeRecordId = (index: number) =>
  `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`;

describe('process runtime summary batching', () => {
  beforeEach(() => {
    clearAppRuntimeCache('process-runtime:');
    clearOrganizationContext();
  });

  it('uses one compact summary RPC for multiple column records', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [
        {
          record_id: RECORD_A,
          runs: [{ id: 'run-a' }],
          stages: [{ id: 'stage-a', process_lane_key: 'lane_design', process_node_key: 'design' }],
        },
        { record_id: RECORD_B, runs: [{ id: 'run-b' }], stages: [{ id: 'stage-b' }] },
      ],
      error: null,
    });

    const [first, second] = await Promise.all([
      fetchProcessRuntimeBatchForRecord({ rpc }, 'projects', RECORD_A, { force: true, mode: 'summary' }),
      fetchProcessRuntimeBatchForRecord({ rpc }, 'projects', RECORD_B, { force: true, mode: 'summary' }),
    ]);

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('get_process_runtime_summary_batch_for_records', {
      p_module_id: 'projects',
      p_record_ids: [RECORD_A, RECORD_B],
    });
    expect(first).toMatchObject({
      isSummary: true,
      runs: [{ id: 'run-a' }],
      stages: [{ id: 'stage-a', process_lane_key: 'lane_design', process_node_key: 'design' }],
    });
    expect(second).toMatchObject({ isSummary: true, stages: [{ id: 'stage-b' }] });
  });

  it('keeps the former full batch RPC as a safe fallback before migration deployment', async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'function not found' } })
      .mockResolvedValueOnce({ data: [{ record_id: RECORD_A, runs: [], stages: [{ id: 'stage-a' }] }], error: null });

    const snapshot = await fetchProcessRuntimeBatchForRecord(
      { rpc },
      'projects',
      RECORD_A,
      { force: true, mode: 'summary' },
    );

    expect(rpc).toHaveBeenLastCalledWith('get_process_runtime_batch_for_records', {
      p_module_id: 'projects',
      p_record_ids: [RECORD_A],
    });
    expect(snapshot).toMatchObject({ isSummary: false, stages: [{ id: 'stage-a' }] });
  });

  it('chunks large lists into 25-record batches with bounded concurrency <= 2', async () => {
    let activeCalls = 0;
    let maxActiveCalls = 0;
    const rpc = vi.fn(async (_name: string, params: any) => {
      activeCalls += 1;
      maxActiveCalls = Math.max(maxActiveCalls, activeCalls);
      await new Promise((resolve) => setTimeout(resolve, 10));
      activeCalls -= 1;
      return {
        data: params.p_record_ids.map((id: string) => ({
          record_id: id,
          runs: [{ id: `run:${id}` }],
          stages: [],
        })),
        error: null,
      };
    });

    const ids = Array.from({ length: 60 }, (_, idx) => makeRecordId(idx + 1));
    const results = await Promise.all(
      ids.map((id) => fetchProcessRuntimeBatchForRecord({ rpc }, 'projects', id, { force: true, mode: 'summary' })),
    );

    expect(rpc).toHaveBeenCalledTimes(3);
    expect(rpc.mock.calls.map((call) => call[1].p_record_ids.length)).toEqual([25, 25, 10]);
    expect(maxActiveCalls).toBeLessThanOrEqual(2);
    expect(results[0].runs).toEqual([{ id: `run:${ids[0]}` }]);
    expect(results[59].runs).toEqual([{ id: `run:${ids[59]}` }]);
  });

  it('splits timed-out batches and isolates single failing records without dropping healthy records', async () => {
    const rpc = vi.fn(async (_name: string, params: any) => {
      const ids: string[] = params.p_record_ids;
      if (ids.includes(RECORD_B) && ids.length > 1) {
        return { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } };
      }
      if (ids.length === 1 && ids[0] === RECORD_B) {
        return { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } };
      }
      return {
        data: ids.map((id) => ({ record_id: id, runs: [{ id: `run:${id}` }], stages: [] })),
        error: null,
      };
    });

    const recordC = makeRecordId(3);
    const settled = await Promise.allSettled([
      fetchProcessRuntimeBatchForRecord({ rpc }, 'projects', RECORD_A, { force: true, mode: 'summary' }),
      fetchProcessRuntimeBatchForRecord({ rpc }, 'projects', RECORD_B, { force: true, mode: 'summary' }),
      fetchProcessRuntimeBatchForRecord({ rpc }, 'projects', recordC, { force: true, mode: 'summary' }),
    ]);

    expect(settled[0].status).toBe('fulfilled');
    if (settled[0].status === 'fulfilled') {
      expect(settled[0].value.runs).toEqual([{ id: `run:${RECORD_A}` }]);
    }
    expect(settled[1].status).toBe('rejected');
    expect(settled[2].status).toBe('fulfilled');
    if (settled[2].status === 'fulfilled') {
      expect(settled[2].value.runs).toEqual([{ id: `run:${recordC}` }]);
    }
  });

  it('isolates cached runtime snapshots per organization context', async () => {
    const rpc = vi.fn(async () => ({
      data: [{ record_id: RECORD_A, runs: [{ id: `run:${rpc.mock.calls.length}` }], stages: [] }],
      error: null,
    }));

    selectOrganizationContext(ORG_A);
    const first = await fetchProcessRuntimeBatchForRecord({ rpc }, 'projects', RECORD_A, { mode: 'summary' });

    selectOrganizationContext(ORG_B);
    const second = await fetchProcessRuntimeBatchForRecord({ rpc }, 'projects', RECORD_A, { mode: 'summary' });

    expect(rpc).toHaveBeenCalledTimes(2);
    expect(first.runs[0].id).toBe('run:1');
    expect(second.runs[0].id).toBe('run:2');
  });
});
