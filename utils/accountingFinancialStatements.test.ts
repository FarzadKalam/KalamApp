import { describe, expect, it } from 'vitest';
import {
  buildBalanceSheet,
  buildIncomeStatement,
  buildPermanentClosingAndOpeningLines,
  buildTemporaryClosingLines,
  type FinancialAccount,
  type FinancialJournalLine,
} from './accountingFinancialStatements';

const ACCOUNTS: FinancialAccount[] = [
  { id: 'cash', code: '1101', name: 'صندوق', account_type: 'asset', nature: 'debit' },
  { id: 'ar', code: '1111', name: 'حساب‌های دریافتنی', account_type: 'asset', nature: 'debit' },
  { id: 'equip', code: '1401', name: 'تجهیزات', account_type: 'asset', nature: 'debit' },
  { id: 'ap', code: '2101', name: 'حساب‌های پرداختنی', account_type: 'liability', nature: 'credit' },
  { id: 'capital', code: '3101', name: 'سرمایه', account_type: 'equity', nature: 'credit' },
  { id: 'retained', code: '3201', name: 'سود و زیان انباشته', account_type: 'equity', nature: 'credit' },
  { id: 'summary', code: '3202', name: 'خلاصه سود و زیان', account_type: 'equity', nature: 'credit' },
  { id: 'closing', code: '9901', name: 'تراز اختتامیه', account_type: 'equity', nature: 'none' },
  { id: 'opening', code: '9902', name: 'تراز افتتاحیه', account_type: 'equity', nature: 'none' },
  { id: 'sales', code: '4101', name: 'فروش کالا و خدمات', account_type: 'income', nature: 'credit' },
  { id: 'discount', code: '4102', name: 'برگشت از فروش و تخفیفات', account_type: 'income', nature: 'debit' },
  { id: 'cogs', code: '5101', name: 'بهای تمام شده', account_type: 'expense', nature: 'debit' },
  { id: 'salary', code: '5201', name: 'هزینه حقوق', account_type: 'expense', nature: 'debit' },
  { id: 'bank_fee', code: '5401', name: 'کارمزد بانکی', account_type: 'expense', nature: 'debit' },
];

const SAMPLE_LINES: FinancialJournalLine[] = [
  // Capital injection: Cash 1000 / Capital 1000
  { account_id: 'cash', debit: 1000, credit: 0, entry_date: '2026-03-21' },
  { account_id: 'capital', debit: 0, credit: 1000, entry_date: '2026-03-21' },
  // Sale: AR 600 / Sales 600
  { account_id: 'ar', debit: 600, credit: 0, entry_date: '2026-04-01' },
  { account_id: 'sales', debit: 0, credit: 600, entry_date: '2026-04-01' },
  // Discount: Discount 50 / AR 50
  { account_id: 'discount', debit: 50, credit: 0, entry_date: '2026-04-02' },
  { account_id: 'ar', debit: 0, credit: 50, entry_date: '2026-04-02' },
  // COGS: 200 / AP 200
  { account_id: 'cogs', debit: 200, credit: 0, entry_date: '2026-04-05' },
  { account_id: 'ap', debit: 0, credit: 200, entry_date: '2026-04-05' },
  // Salary: 100 / Cash 100
  { account_id: 'salary', debit: 100, credit: 0, entry_date: '2026-04-10' },
  { account_id: 'cash', debit: 0, credit: 100, entry_date: '2026-04-10' },
  // Bank fee: 20 / Cash 20
  { account_id: 'bank_fee', debit: 20, credit: 0, entry_date: '2026-04-11' },
  { account_id: 'cash', debit: 0, credit: 20, entry_date: '2026-04-11' },
];

describe('accountingFinancialStatements', () => {
  it('computes income statement totals accurately', () => {
    const result = buildIncomeStatement({
      accounts: ACCOUNTS,
      lines: SAMPLE_LINES,
      dateFrom: '2026-03-21',
      dateTo: '2026-12-31',
    });

    expect(result.grossRevenue).toBe(600);
    expect(result.salesDiscountsReturns).toBe(50);
    expect(result.netSales).toBe(550);
    expect(result.cogs).toBe(200);
    expect(result.grossProfit).toBe(350);
    expect(result.operatingExpenses).toBe(100);
    expect(result.operatingProfit).toBe(250);
    expect(result.financialExpenses).toBe(20);
    expect(result.netProfit).toBe(230);
  });

  it('computes a balanced balance sheet including unclosed net profit', () => {
    const bs = buildBalanceSheet({
      accounts: ACCOUNTS,
      lines: SAMPLE_LINES,
      asOfDate: '2026-12-31',
    });

    // Cash = 1000 - 100 - 20 = 880, AR = 550 => Total Assets = 1430
    expect(bs.totalAssets).toBe(1430);
    // Liabilities = AP 200, Equity = Capital 1000 + Current Profit 230 = 1230 => 1430
    expect(bs.totalLiabilities).toBe(200);
    expect(bs.currentPeriodProfit).toBe(230);
    expect(bs.totalEquity).toBe(1230);
    expect(bs.isBalanced).toBe(true);
    expect(bs.difference).toBe(0);
  });

  it('builds balanced temporary closing, permanent closing, and mirror opening entries', () => {
    const temp = buildTemporaryClosingLines({
      accounts: ACCOUNTS,
      lines: SAMPLE_LINES,
      retainedEarningsAccountId: 'retained',
      summaryAccountId: 'summary',
    });

    expect(temp.netProfit).toBe(230);
    const tempDebit = temp.lines.reduce((s, l) => s + l.debit, 0);
    const tempCredit = temp.lines.reduce((s, l) => s + l.credit, 0);
    expect(tempDebit).toBe(tempCredit);

    // Combine original + temporary closing lines before closing permanent accounts
    const afterTempLines: FinancialJournalLine[] = [
      ...SAMPLE_LINES,
      ...temp.lines.map((l) => ({
        account_id: l.account_id,
        debit: l.debit,
        credit: l.credit,
        entry_date: '2026-12-31',
        entry_kind: 'closing_temporary',
      })),
    ];

    // Balance sheet after closing temporary accounts must NOT double-count net profit
    const bsClosedTemp = buildBalanceSheet({
      accounts: ACCOUNTS,
      lines: afterTempLines,
      asOfDate: '2026-12-31',
    });
    expect(bsClosedTemp.currentPeriodProfit).toBe(0);
    expect(bsClosedTemp.equityBeforeCurrentProfit).toBe(1230);
    expect(bsClosedTemp.isBalanced).toBe(true);

    const perm = buildPermanentClosingAndOpeningLines({
      accounts: ACCOUNTS,
      lines: afterTempLines,
      closingAccountId: 'closing',
      openingAccountId: 'opening',
    });

    const closeDebit = perm.closingLines.reduce((s, l) => s + l.debit, 0);
    const closeCredit = perm.closingLines.reduce((s, l) => s + l.credit, 0);
    const openDebit = perm.openingLines.reduce((s, l) => s + l.debit, 0);
    const openCredit = perm.openingLines.reduce((s, l) => s + l.credit, 0);

    expect(closeDebit).toBe(closeCredit);
    expect(openDebit).toBe(openCredit);
    expect(closeDebit).toBe(openDebit);
    expect(perm.totalAmount).toBe(1430);
  });
});
