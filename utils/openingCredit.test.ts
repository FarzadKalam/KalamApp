import { describe, expect, it, vi } from 'vitest';
import { fetchCustomerOpeningCreditSummary } from './openingCredit';

const makeSupabase = (balance: number, invoices: any[]) => ({
  from: vi.fn((table: string) => {
    if (table === 'customers') {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { id: 'c1', previous_system_balance_total: balance }, error: null }),
          }),
        }),
      };
    }
    if (table === 'invoices') {
      return {
        select: () => ({
          eq: async () => ({ data: invoices, error: null }),
        }),
      };
    }
    throw new Error(`Unexpected table ${table}`);
  }),
}) as any;

describe('openingCredit', () => {
  it('treats negative customer opening balance as spendable credit and locks after use', async () => {
    const res = await fetchCustomerOpeningCreditSummary(
      makeSupabase(-5000000, [
        { id: 'inv-1', status: 'confirmed', payments: [{ payment_type: 'opening_credit', amount: 1500000, status: 'received' }] },
        { id: 'inv-2', status: 'canceled', payments: [{ payment_type: 'opening_credit', amount: 500000, status: 'received' }] },
      ]),
      'c1',
    );
    expect(res.initialCredit).toBe(5000000);
    expect(res.usedCredit).toBe(1500000);
    expect(res.availableCredit).toBe(3500000);
    expect(res.isLocked).toBe(true);
  });

  it('gives zero spendable credit when customer owes us (positive opening balance)', async () => {
    const res = await fetchCustomerOpeningCreditSummary(makeSupabase(2000000, []), 'c1');
    expect(res.initialCredit).toBe(0);
    expect(res.availableCredit).toBe(0);
    expect(res.isLocked).toBe(false);
  });
});
