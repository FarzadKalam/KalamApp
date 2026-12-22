import type { SupabaseClient } from '@supabase/supabase-js';
import { normalizeCashBankPaymentType } from './cashBankPaymentType';

const toAmount = (value: unknown): number => {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
};

export interface CustomerOpeningCreditSummary {
  customerId: string;
  initialCredit: number;
  usedCredit: number;
  availableCredit: number;
  isLocked: boolean;
}

/**
 * Computes how much of a customer's `previous_system_balance_total` opening credit
 * is already spent across sales invoices (excluding an optional current invoice ID).
 */
export const fetchCustomerOpeningCreditSummary = async (
  supabase: SupabaseClient,
  customerId: string,
  excludeInvoiceId?: string | null,
): Promise<CustomerOpeningCreditSummary> => {
  const normalizedCustomerId = String(customerId || '').trim();
  if (!normalizedCustomerId) {
    return {
      customerId: '',
      initialCredit: 0,
      usedCredit: 0,
      availableCredit: 0,
      isLocked: false,
    };
  }

  const [{ data: customerRow, error: customerErr }, { data: invoiceRows, error: invoiceErr }] = await Promise.all([
    supabase
      .from('customers')
      .select('id,previous_system_balance_total')
      .eq('id', normalizedCustomerId)
      .maybeSingle(),
    supabase
      .from('invoices')
      .select('id,payments,status')
      .eq('customer_id', normalizedCustomerId),
  ]);

  if (customerErr) throw customerErr;
  if (invoiceErr) throw invoiceErr;

  const rawBalance = toAmount(customerRow?.previous_system_balance_total);
  // In TazeSystem customers config: negative previous_system_balance_total means
  // "بدهی به مشتری" (customer has opening credit available to spend on invoices).
  const initialCredit = rawBalance < 0 ? Math.abs(rawBalance) : 0;
  let usedCredit = 0;
  let totalSpentAnywhere = 0;

  (invoiceRows || []).forEach((invoice: any) => {
    const status = String(invoice?.status || '').trim().toLowerCase();
    if (status === 'canceled' || status === 'cancelled') return;
    const payments = Array.isArray(invoice?.payments) ? invoice.payments : [];
    const invoiceOpeningSum = payments.reduce((sum: number, payment: any) => {
      const pType = normalizeCashBankPaymentType(payment?.payment_type);
      const pStatus = String(payment?.status || '').trim().toLowerCase();
      if (pType !== 'opening_credit' || pStatus === 'canceled' || pStatus === 'returned') return sum;
      return sum + Math.abs(toAmount(payment?.amount));
    }, 0);
    totalSpentAnywhere += invoiceOpeningSum;
    if (!excludeInvoiceId || String(invoice?.id || '') !== String(excludeInvoiceId)) {
      usedCredit += invoiceOpeningSum;
    }
  });

  return {
    customerId: normalizedCustomerId,
    initialCredit,
    usedCredit: Math.round(usedCredit * 100) / 100,
    availableCredit: Math.max(0, Math.round((initialCredit - usedCredit) * 100) / 100),
    isLocked: totalSpentAnywhere > 0,
  };
};
