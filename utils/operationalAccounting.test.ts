import { describe, expect, it } from 'vitest';
import { buildPayrollAccrualLines } from './operationalAccounting';

describe('buildPayrollAccrualLines', () => {
  const defaults = {
    default_payroll_expense_id: 'acc-5201',
    default_payroll_payable_id: 'acc-2121',
    default_payroll_tax_id: 'acc-2122',
    default_employee_insurance_payable_id: 'acc-2123',
    default_employer_insurance_expense_id: 'acc-5203',
    default_employer_insurance_payable_id: 'acc-2123-emp',
  };

  it('produces strictly balanced lines including employee tax, employee insurance, and employer insurance', () => {
    const warnings: string[] = [];
    const lines = buildPayrollAccrualLines(
      {
        gross_amount: 10_000_000,
        net_amount: 7_000_000,
        income_tax_amount: 500_000,
        insurance_employee_amount: 700_000,
        insurance_employer_amount: 2_300_000,
      },
      defaults,
      'PS-101',
      warnings,
    );

    expect(warnings).toEqual([]);
    const totalDebit = lines.reduce((sum, line) => sum + line.debit, 0);
    const totalCredit = lines.reduce((sum, line) => sum + line.credit, 0);
    expect(totalDebit).toBe(totalCredit);
    expect(totalDebit).toBe(10_000_000 + 500_000 + 700_000 + 2_300_000);
    expect(lines.some((line) => line.account_id === 'acc-2123-emp' && line.credit === 2_300_000)).toBe(true);
  });

  it('falls back to employee insurance payable account when employer payable default is absent', () => {
    const warnings: string[] = [];
    const lines = buildPayrollAccrualLines(
      {
        gross_amount: 8_000_000,
        insurance_employer_amount: 1_840_000,
      },
      {
        ...defaults,
        default_employer_insurance_payable_id: null,
      },
      'PS-102',
      warnings,
    );

    expect(warnings).toEqual([]);
    const totalDebit = lines.reduce((sum, line) => sum + line.debit, 0);
    const totalCredit = lines.reduce((sum, line) => sum + line.credit, 0);
    expect(totalDebit).toBe(totalCredit);
    expect(lines.some((line) => line.account_id === 'acc-2123' && line.credit === 1_840_000)).toBe(true);
  });

  it('never creates an unbalanced entry when employer insurance accounts are missing', () => {
    const warnings: string[] = [];
    const lines = buildPayrollAccrualLines(
      {
        gross_amount: 8_000_000,
        insurance_employer_amount: 1_840_000,
      },
      {
        default_payroll_expense_id: 'acc-5201',
        default_payroll_payable_id: 'acc-2121',
        default_employer_insurance_expense_id: 'acc-5203',
        default_employer_insurance_payable_id: null,
        default_employee_insurance_payable_id: null,
      },
      'PS-103',
      warnings,
    );

    const totalDebit = lines.reduce((sum, line) => sum + line.debit, 0);
    const totalCredit = lines.reduce((sum, line) => sum + line.credit, 0);
    expect(totalDebit).toBe(totalCredit);
    expect(warnings.length).toBeGreaterThan(0);
  });
});
