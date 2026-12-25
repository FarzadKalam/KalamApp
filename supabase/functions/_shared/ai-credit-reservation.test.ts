// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  createCreditReservationClient,
  evaluateTaskCostBudget,
} from './ai-credit-reservation';

describe('ai-credit-reservation', () => {
  it('never blocks work when maxCostIrt is unset or zero', () => {
    expect(evaluateTaskCostBudget({ spentIrt: 50000, budget: null })).toMatchObject({
      configured: false,
      exceeded: false,
      shouldStopFurtherRounds: false,
      warningFa: null,
    });
    expect(evaluateTaskCostBudget({ spentIrt: 50000, budget: { maxCostIrt: 0 } }).shouldStopFurtherRounds).toBe(false);
  });

  it('defaults to advisory mode so soft budget warning does not abort work unexpectedly', () => {
    const res = evaluateTaskCostBudget({ spentIrt: 12000, budget: { maxCostIrt: 10000 } });
    expect(res.configured).toBe(true);
    expect(res.exceeded).toBe(true);
    expect(res.shouldStopFurtherRounds).toBe(false);
    expect(res.warningFa).toContain('هزینهٔ این اجرا');
  });

  it('stops further optional tool rounds only when mode is soft_stop and budget exceeded', () => {
    const res = evaluateTaskCostBudget({ spentIrt: 12000, budget: { maxCostIrt: 10000, mode: 'soft_stop' } });
    expect(res.shouldStopFurtherRounds).toBe(true);
  });

  it('bypasses cleanly if reservation RPC is not deployed yet', async () => {
    const client = createCreditReservationClient(async () => {
      throw new Error('Could not find the function public.reserve_org_ai_credit in the schema cache');
    });
    const res = await client.reserve({ orgId: 'org-1', refKey: 'job-1', estimatedIrt: 500 });
    expect(res.status).toBe('bypassed');
    expect(res.reason).toBe('rpc_not_deployed');
  });

  it('reserves and settles atomically when RPC is available', async () => {
    const rpc = vi.fn(async (fnName: string) => {
      if (fnName === 'reserve_org_ai_credit') return [{ status: 'reserved', reserved_irt: 1000, available_after_irt: 9000 }];
      if (fnName === 'settle_org_ai_credit_reservation') return [{ released_reserved_irt: 1000, remaining_balance_irt: 9650 }];
      return [];
    });
    const client = createCreditReservationClient(rpc);
    const reserved = await client.reserve({ orgId: 'org-1', refKey: 'job-1', estimatedIrt: 1000 });
    expect(reserved).toEqual({
      status: 'reserved',
      refKey: 'job-1',
      reservedIrt: 1000,
      availableAfterIrt: 9000,
    });
    const settled = await client.settle({ orgId: 'org-1', refKey: 'job-1', actualCostIrt: 350 });
    expect(settled).toEqual({
      settled: true,
      refKey: 'job-1',
      actualCostIrt: 350,
      releasedReservedIrt: 1000,
      remainingBalanceIrt: 9650,
    });
  });
});
