import { describe, expect, it, vi } from 'vitest';
import {
  computeExpenseItemFinancials,
  resolveExpenseNature,
  syncExpenseAssetRows,
  syncExpenseOrganizationUsageStock,
} from './expenseAssetsAndStock';

describe('expenseAssetsAndStock', () => {
  it('resolves legacy is_asset rows as asset_purchase', () => {
    expect(resolveExpenseNature({ is_asset: true })).toBe('asset_purchase');
    expect(resolveExpenseNature({ expense_nature: 'org_usage' })).toBe('org_usage');
    expect(resolveExpenseNature({})).toBe('regular');
  });

  it('computes buy/sell totals for org_usage and preserves manual final cost override', () => {
    const autoRow = computeExpenseItemFinancials({
      expense_nature: 'org_usage',
      quantity: 3,
      buy_unit_price: 1000,
      sell_unit_price: 1500,
    });
    expect(autoRow.buy_total_price).toBe(3000);
    expect(autoRow.sell_total_price).toBe(4500);
    expect(autoRow.total_price).toBe(3000);

    const manualRow = computeExpenseItemFinancials({
      expense_nature: 'org_usage',
      quantity: 3,
      buy_unit_price: 1000,
      sell_unit_price: 1500,
      total_price: 2750,
      total_price_manual: true,
    });
    expect(manualRow.buy_total_price).toBe(3000);
    expect(manualRow.sell_total_price).toBe(4500);
    expect(manualRow.total_price).toBe(2750);
  });

  it('creates separate asset rows idempotently when asset_registration_mode is per_unit', async () => {
    const inserts: any[] = [];
    const supabase = {
      from: vi.fn((table: string) => {
        if (table === 'assets') {
          return {
            select: () => ({
              eq: async () => ({ data: [], error: null }),
            }),
            insert: async (payload: any) => {
              inserts.push(payload);
              return { error: null };
            },
          };
        }
        throw new Error(`Unexpected table ${table}`);
      }),
    } as any;

    const result = await syncExpenseAssetRows({
      supabase,
      expenseDocumentId: 'exp-1',
      expenseTitle: 'خرید مانیتور',
      expenseItems: [
        {
          row_key: 'r1',
          expense_nature: 'asset_purchase',
          asset_registration_mode: 'per_unit',
          quantity: 2,
          description: 'مانیتور ۲۷ اینچ',
          asset_units: [
            { unit_index: 1, asset_tag_code: 'AS-001', image_url: 'https://img/1.jpg' },
            { unit_index: 2, asset_tag_code: 'AS-002', image_url: 'https://img/2.jpg' },
          ],
        },
      ],
      orgId: 'org-1',
      userId: 'user-1',
    });

    expect(result).toEqual({ created: 2, updated: 0 });
    expect(inserts).toHaveLength(2);
    expect(inserts[0]).toMatchObject({ source_expense_unit_index: 1, asset_tag_code: 'AS-001', image_url: 'https://img/1.jpg' });
    expect(inserts[1]).toMatchObject({ source_expense_unit_index: 2, asset_tag_code: 'AS-002', image_url: 'https://img/2.jpg' });
  });

  it('returns nextAppliedMap cleanly when no org_usage rows exist', async () => {
    const res = await syncExpenseOrganizationUsageStock({
      supabase: {} as any,
      expenseDocumentId: 'exp-2',
      expenseItems: [{ expense_nature: 'regular', quantity: 1 }],
      previousAppliedMap: {},
    });
    expect(res).toEqual({ nextAppliedMap: {}, adjustedProducts: 0 });
  });
});
