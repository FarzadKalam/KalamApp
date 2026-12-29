export interface FinancialAccount {
  id: string;
  code: string;
  name: string;
  account_type: 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  account_level?: string | null;
  nature?: 'debit' | 'credit' | 'none' | null;
  parent_id?: string | null;
  is_leaf?: boolean;
  is_active?: boolean;
}

export interface FinancialJournalLine {
  id?: string;
  account_id: string;
  debit: number;
  credit: number;
  entry_date: string;
  entry_kind?: string | null;
  status?: string | null;
}

export interface StatementLineRow {
  key: string;
  section: string;
  account_id?: string;
  account_code: string;
  account_name: string;
  amount: number;
  is_subtotal?: boolean;
  is_total?: boolean;
}

export interface IncomeStatementResult {
  grossRevenue: number;
  salesDiscountsReturns: number;
  netSales: number;
  cogs: number;
  grossProfit: number;
  operatingExpenses: number;
  operatingProfit: number;
  otherIncome: number;
  financialExpenses: number;
  netProfit: number;
  tableRows: StatementLineRow[];
}

export interface BalanceSheetResult {
  currentAssets: number;
  nonCurrentAssets: number;
  totalAssets: number;
  currentLiabilities: number;
  nonCurrentLiabilities: number;
  totalLiabilities: number;
  equityBeforeCurrentProfit: number;
  currentPeriodProfit: number;
  totalEquity: number;
  totalLiabilitiesAndEquity: number;
  difference: number;
  isBalanced: boolean;
  tableRows: StatementLineRow[];
}

const CLOSING_KINDS = new Set(['closing_temporary', 'closing_permanent']);

const toNum = (val: unknown) => {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const sortByCode = (a: FinancialAccount, b: FinancialAccount) =>
  String(a.code || '').localeCompare(String(b.code || ''), 'fa', { numeric: true, sensitivity: 'base' });

export const buildIncomeStatement = ({
  accounts,
  lines,
  dateFrom,
  dateTo,
}: {
  accounts: FinancialAccount[];
  lines: FinancialJournalLine[];
  dateFrom: string;
  dateTo: string;
}): IncomeStatementResult => {
  const accountMap = new Map(accounts.map((a) => [String(a.id), a]));
  const totalsByAccount = new Map<string, { debit: number; credit: number }>();

  for (const line of lines) {
    const entryKind = String(line.entry_kind || '').trim();
    if (CLOSING_KINDS.has(entryKind)) continue;
    const entryDate = String(line.entry_date || '').slice(0, 10);
    if (!entryDate || entryDate < dateFrom || entryDate > dateTo) continue;
    const accountId = String(line.account_id || '').trim();
    const account = accountMap.get(accountId);
    if (!account || (account.account_type !== 'income' && account.account_type !== 'expense')) continue;
    const prev = totalsByAccount.get(accountId) || { debit: 0, credit: 0 };
    prev.debit += toNum(line.debit);
    prev.credit += toNum(line.credit);
    totalsByAccount.set(accountId, prev);
  }

  const revenueRows: StatementLineRow[] = [];
  const discountRows: StatementLineRow[] = [];
  const cogsRows: StatementLineRow[] = [];
  const opexRows: StatementLineRow[] = [];
  const otherIncomeRows: StatementLineRow[] = [];
  const finExpenseRows: StatementLineRow[] = [];

  const sortedAccounts = [...accounts].sort(sortByCode);
  for (const account of sortedAccounts) {
    const totals = totalsByAccount.get(String(account.id));
    if (!totals) continue;
    const code = String(account.code || '').trim();
    if (account.account_type === 'income') {
      const creditNet = totals.credit - totals.debit;
      if (Math.abs(creditNet) < 0.005) continue;
      if (code.startsWith('4102') || account.nature === 'debit') {
        const amount = totals.debit - totals.credit;
        discountRows.push({
          key: `disc:${account.id}`,
          section: 'برگشت از فروش و تخفیفات',
          account_id: account.id,
          account_code: code,
          account_name: account.name,
          amount,
        });
      } else if (code.startsWith('42')) {
        otherIncomeRows.push({
          key: `other:${account.id}`,
          section: 'سایر درآمدها',
          account_id: account.id,
          account_code: code,
          account_name: account.name,
          amount: creditNet,
        });
      } else {
        revenueRows.push({
          key: `rev:${account.id}`,
          section: 'درآمدهای عملیاتی',
          account_id: account.id,
          account_code: code,
          account_name: account.name,
          amount: creditNet,
        });
      }
    } else if (account.account_type === 'expense') {
      const debitNet = totals.debit - totals.credit;
      if (Math.abs(debitNet) < 0.005) continue;
      if (code.startsWith('51')) {
        cogsRows.push({
          key: `cogs:${account.id}`,
          section: 'بهای تمام شده کالای فروش رفته',
          account_id: account.id,
          account_code: code,
          account_name: account.name,
          amount: debitNet,
        });
      } else if (code.startsWith('54')) {
        finExpenseRows.push({
          key: `fin:${account.id}`,
          section: 'هزینه‌های مالی',
          account_id: account.id,
          account_code: code,
          account_name: account.name,
          amount: debitNet,
        });
      } else {
        opexRows.push({
          key: `opex:${account.id}`,
          section: 'هزینه‌های عملیاتی و عمومی',
          account_id: account.id,
          account_code: code,
          account_name: account.name,
          amount: debitNet,
        });
      }
    }
  }

  const sumRows = (rows: StatementLineRow[]) => rows.reduce((s, r) => s + r.amount, 0);
  const grossRevenue = sumRows(revenueRows);
  const salesDiscountsReturns = sumRows(discountRows);
  const netSales = grossRevenue - salesDiscountsReturns;
  const cogs = sumRows(cogsRows);
  const grossProfit = netSales - cogs;
  const operatingExpenses = sumRows(opexRows);
  const operatingProfit = grossProfit - operatingExpenses;
  const otherIncome = sumRows(otherIncomeRows);
  const financialExpenses = sumRows(finExpenseRows);
  const netProfit = operatingProfit + otherIncome - financialExpenses;

  const tableRows: StatementLineRow[] = [
    ...revenueRows,
    ...discountRows,
    { key: 'sub_net_sales', section: 'جمع', account_code: '', account_name: 'فروش خالص', amount: netSales, is_subtotal: true },
    ...cogsRows,
    { key: 'sub_gross_profit', section: 'جمع', account_code: '', account_name: 'سود (زیان) ناخالص', amount: grossProfit, is_subtotal: true },
    ...opexRows,
    { key: 'sub_op_profit', section: 'جمع', account_code: '', account_name: 'سود (زیان) عملیاتی', amount: operatingProfit, is_subtotal: true },
    ...otherIncomeRows,
    ...finExpenseRows,
    { key: 'total_net_profit', section: 'نتیجه نهایی', account_code: '', account_name: 'سود (زیان) خالص دوره', amount: netProfit, is_total: true },
  ];

  return {
    grossRevenue,
    salesDiscountsReturns,
    netSales,
    cogs,
    grossProfit,
    operatingExpenses,
    operatingProfit,
    otherIncome,
    financialExpenses,
    netProfit,
    tableRows,
  };
};

export const buildBalanceSheet = ({
  accounts,
  lines,
  asOfDate,
}: {
  accounts: FinancialAccount[];
  lines: FinancialJournalLine[];
  asOfDate: string;
}): BalanceSheetResult => {
  const accountMap = new Map(accounts.map((a) => [String(a.id), a]));
  const permanentTotals = new Map<string, { debit: number; credit: number }>();
  let unclosedProfit = 0;

  for (const line of lines) {
    const entryDate = String(line.entry_date || '').slice(0, 10);
    if (!entryDate || entryDate > asOfDate) continue;
    const entryKind = String(line.entry_kind || '').trim();
    // اگر تاریخ گزارش دقیقاً تاریخ سند اختتامیه دائمی باشد، اختتامیه را مستثنی کن تا مانده واقعی دیده شود.
    if (entryKind === 'closing_permanent' && entryDate === asOfDate) continue;

    const accountId = String(line.account_id || '').trim();
    const account = accountMap.get(accountId);
    if (!account) continue;

    const debit = toNum(line.debit);
    const credit = toNum(line.credit);

    if (account.account_type === 'income' || account.account_type === 'expense') {
      // اسناد بستن موقت، حساب‌های درآمد و هزینه را صفر و مانده را به سود انباشته منتقل می‌کنند؛
      // بنابراین جمع‌زدن همراه با اسناد بستن موقت از دوبارشمارش سود جلوگیری می‌کند.
      unclosedProfit += credit - debit;
      continue;
    }

    const prev = permanentTotals.get(accountId) || { debit: 0, credit: 0 };
    prev.debit += debit;
    prev.credit += credit;
    permanentTotals.set(accountId, prev);
  }

  const currentAssetRows: StatementLineRow[] = [];
  const nonCurrentAssetRows: StatementLineRow[] = [];
  const currentLiabilityRows: StatementLineRow[] = [];
  const nonCurrentLiabilityRows: StatementLineRow[] = [];
  const equityRows: StatementLineRow[] = [];

  for (const account of [...accounts].sort(sortByCode)) {
    const totals = permanentTotals.get(String(account.id));
    if (!totals) continue;
    const code = String(account.code || '').trim();

    if (account.account_type === 'asset') {
      const amount = totals.debit - totals.credit;
      if (Math.abs(amount) < 0.005) continue;
      if (code.startsWith('11') || code.startsWith('12') || code.startsWith('13')) {
        currentAssetRows.push({ key: `ca:${account.id}`, section: 'دارایی‌های جاری', account_id: account.id, account_code: code, account_name: account.name, amount });
      } else {
        nonCurrentAssetRows.push({ key: `nca:${account.id}`, section: 'دارایی‌های غیرجاری', account_id: account.id, account_code: code, account_name: account.name, amount });
      }
    } else if (account.account_type === 'liability') {
      const amount = totals.credit - totals.debit;
      if (Math.abs(amount) < 0.005) continue;
      if (code.startsWith('21')) {
        currentLiabilityRows.push({ key: `cl:${account.id}`, section: 'بدهی‌های جاری', account_id: account.id, account_code: code, account_name: account.name, amount });
      } else {
        nonCurrentLiabilityRows.push({ key: `ncl:${account.id}`, section: 'بدهی‌های غیرجاری', account_id: account.id, account_code: code, account_name: account.name, amount });
      }
    } else if (account.account_type === 'equity') {
      const amount = totals.credit - totals.debit;
      if (Math.abs(amount) < 0.005) continue;
      equityRows.push({ key: `eq:${account.id}`, section: 'حقوق مالکانه', account_id: account.id, account_code: code, account_name: account.name, amount });
    }
  }

  const sumRows = (rows: StatementLineRow[]) => rows.reduce((s, r) => s + r.amount, 0);
  const currentAssets = sumRows(currentAssetRows);
  const nonCurrentAssets = sumRows(nonCurrentAssetRows);
  const totalAssets = currentAssets + nonCurrentAssets;
  const currentLiabilities = sumRows(currentLiabilityRows);
  const nonCurrentLiabilities = sumRows(nonCurrentLiabilityRows);
  const totalLiabilities = currentLiabilities + nonCurrentLiabilities;
  const equityBeforeCurrentProfit = sumRows(equityRows);
  const currentPeriodProfit = Math.abs(unclosedProfit) < 0.005 ? 0 : unclosedProfit;
  const totalEquity = equityBeforeCurrentProfit + currentPeriodProfit;
  const totalLiabilitiesAndEquity = totalLiabilities + totalEquity;
  const difference = totalAssets - totalLiabilitiesAndEquity;
  const isBalanced = Math.abs(difference) < 0.01;

  const tableRows: StatementLineRow[] = [
    ...currentAssetRows,
    { key: 'sub_ca', section: 'جمع دارایی‌ها', account_code: '', account_name: 'جمع دارایی‌های جاری', amount: currentAssets, is_subtotal: true },
    ...nonCurrentAssetRows,
    { key: 'sub_nca', section: 'جمع دارایی‌ها', account_code: '', account_name: 'جمع دارایی‌های غیرجاری', amount: nonCurrentAssets, is_subtotal: true },
    { key: 'total_assets', section: 'دارایی‌ها', account_code: '', account_name: 'جمع کل دارایی‌ها', amount: totalAssets, is_total: true },
    ...currentLiabilityRows,
    { key: 'sub_cl', section: 'جمع بدهی‌ها', account_code: '', account_name: 'جمع بدهی‌های جاری', amount: currentLiabilities, is_subtotal: true },
    ...nonCurrentLiabilityRows,
    { key: 'sub_ncl', section: 'جمع بدهی‌ها', account_code: '', account_name: 'جمع بدهی‌های غیرجاری', amount: nonCurrentLiabilities, is_subtotal: true },
    { key: 'total_liabilities', section: 'بدهی‌ها', account_code: '', account_name: 'جمع کل بدهی‌ها', amount: totalLiabilities, is_subtotal: true },
    ...equityRows,
    ...(currentPeriodProfit !== 0
      ? [{ key: 'eq_current_profit', section: 'حقوق مالکانه', account_code: '-', account_name: 'سود (زیان) جاری دوره (بسته‌نشده)', amount: currentPeriodProfit }]
      : []),
    { key: 'total_equity', section: 'حقوق مالکانه', account_code: '', account_name: 'جمع حقوق مالکانه', amount: totalEquity, is_subtotal: true },
    { key: 'total_liab_eq', section: 'بدهی‌ها و حقوق مالکانه', account_code: '', account_name: 'جمع کل بدهی‌ها و حقوق مالکانه', amount: totalLiabilitiesAndEquity, is_total: true },
  ];

  return {
    currentAssets,
    nonCurrentAssets,
    totalAssets,
    currentLiabilities,
    nonCurrentLiabilities,
    totalLiabilities,
    equityBeforeCurrentProfit,
    currentPeriodProfit,
    totalEquity,
    totalLiabilitiesAndEquity,
    difference,
    isBalanced,
    tableRows,
  };
};

export interface ClosingJournalLine {
  account_id: string;
  account_code: string;
  account_name: string;
  debit: number;
  credit: number;
  description: string;
}

export const buildTemporaryClosingLines = ({
  accounts,
  lines,
  retainedEarningsAccountId,
  summaryAccountId,
}: {
  accounts: FinancialAccount[];
  lines: FinancialJournalLine[];
  retainedEarningsAccountId: string;
  summaryAccountId?: string | null;
}): { lines: ClosingJournalLine[]; netProfit: number } => {
  const accountMap = new Map(accounts.map((a) => [String(a.id), a]));
  const balances = new Map<string, number>();

  for (const line of lines) {
    const entryKind = String(line.entry_kind || '').trim();
    if (CLOSING_KINDS.has(entryKind)) continue;
    const accountId = String(line.account_id || '').trim();
    const account = accountMap.get(accountId);
    if (!account || (account.account_type !== 'income' && account.account_type !== 'expense')) continue;
    // net = debit - credit
    balances.set(accountId, (balances.get(accountId) || 0) + (toNum(line.debit) - toNum(line.credit)));
  }

  const closingLines: ClosingJournalLine[] = [];
  let totalCreditMinusDebit = 0;

  for (const account of [...accounts].sort(sortByCode)) {
    const net = balances.get(String(account.id)) || 0;
    if (Math.abs(net) < 0.01) continue;
    const rounded = Math.round(Math.abs(net) * 100) / 100;
    if (net < 0) {
      // مانده بستانکار (درآمد) -> برای بستن بدهکار می‌شود
      closingLines.push({
        account_id: account.id,
        account_code: account.code,
        account_name: account.name,
        debit: rounded,
        credit: 0,
        description: `بستن حساب موقت - ${account.name}`,
      });
      totalCreditMinusDebit += rounded;
    } else {
      // مانده بدهکار (هزینه) -> برای بستن بستانکار می‌شود
      closingLines.push({
        account_id: account.id,
        account_code: account.code,
        account_name: account.name,
        debit: 0,
        credit: rounded,
        description: `بستن حساب موقت - ${account.name}`,
      });
      totalCreditMinusDebit -= rounded;
    }
  }

  const netProfit = Math.round(totalCreditMinusDebit * 100) / 100;
  const retainedAcc = accountMap.get(retainedEarningsAccountId);
  const summaryAcc = summaryAccountId ? accountMap.get(summaryAccountId) : undefined;

  if (Math.abs(netProfit) >= 0.01) {
    const absProfit = Math.abs(netProfit);
    if (summaryAcc && summaryAcc.id !== retainedEarningsAccountId) {
      // بستن حساب‌های موقت به خلاصه سود و زیان و سپس انتقال به سود و زیان انباشته
      closingLines.push({
        account_id: summaryAcc.id,
        account_code: summaryAcc.code,
        account_name: summaryAcc.name,
        debit: netProfit > 0 ? 0 : absProfit,
        credit: netProfit > 0 ? absProfit : 0,
        description: netProfit > 0 ? 'انتقال سود دوره به خلاصه سود و زیان' : 'انتقال زیان دوره به خلاصه سود و زیان',
      });
      closingLines.push({
        account_id: summaryAcc.id,
        account_code: summaryAcc.code,
        account_name: summaryAcc.name,
        debit: netProfit > 0 ? absProfit : 0,
        credit: netProfit > 0 ? 0 : absProfit,
        description: 'بستن حساب خلاصه سود و زیان',
      });
    }
    closingLines.push({
      account_id: retainedEarningsAccountId,
      account_code: retainedAcc?.code || '3201',
      account_name: retainedAcc?.name || 'سود و زیان انباشته',
      debit: netProfit > 0 ? 0 : absProfit,
      credit: netProfit > 0 ? absProfit : 0,
      description: netProfit > 0 ? 'انتقال سود خالص دوره به سود و زیان انباشته' : 'انتقال زیان خالص دوره به سود و زیان انباشته',
    });
  }

  return { lines: closingLines, netProfit };
};

export const buildPermanentClosingAndOpeningLines = ({
  accounts,
  lines,
  closingAccountId,
  openingAccountId,
}: {
  accounts: FinancialAccount[];
  lines: FinancialJournalLine[];
  closingAccountId: string;
  openingAccountId: string;
}): { closingLines: ClosingJournalLine[]; openingLines: ClosingJournalLine[]; totalAmount: number } => {
  const accountMap = new Map(accounts.map((a) => [String(a.id), a]));
  const balances = new Map<string, number>();

  for (const line of lines) {
    const entryKind = String(line.entry_kind || '').trim();
    if (entryKind === 'closing_permanent') continue;
    const accountId = String(line.account_id || '').trim();
    const account = accountMap.get(accountId);
    if (!account) continue;
    if (account.account_type !== 'asset' && account.account_type !== 'liability' && account.account_type !== 'equity') {
      continue;
    }
    balances.set(accountId, (balances.get(accountId) || 0) + (toNum(line.debit) - toNum(line.credit)));
  }

  const closingAcc = accountMap.get(closingAccountId);
  const openingAcc = accountMap.get(openingAccountId);
  const closingLines: ClosingJournalLine[] = [];
  const openingLines: ClosingJournalLine[] = [];
  let closingContraDebit = 0;
  let closingContraCredit = 0;

  for (const account of [...accounts].sort(sortByCode)) {
    if (account.id === closingAccountId || account.id === openingAccountId) continue;
    const net = balances.get(String(account.id)) || 0;
    if (Math.abs(net) < 0.01) continue;
    const rounded = Math.round(Math.abs(net) * 100) / 100;

    if (net > 0) {
      // مانده بدهکار -> در اختتامیه بستانکار، در افتتاحیه بدهکار
      closingLines.push({
        account_id: account.id,
        account_code: account.code,
        account_name: account.name,
        debit: 0,
        credit: rounded,
        description: `بستن حساب دائمی - ${account.name}`,
      });
      openingLines.push({
        account_id: account.id,
        account_code: account.code,
        account_name: account.name,
        debit: rounded,
        credit: 0,
        description: `افتتاح مانده اول دوره - ${account.name}`,
      });
      closingContraDebit += rounded;
    } else {
      // مانده بستانکار -> در اختتامیه بدهکار، در افتتاحیه بستانکار
      closingLines.push({
        account_id: account.id,
        account_code: account.code,
        account_name: account.name,
        debit: rounded,
        credit: 0,
        description: `بستن حساب دائمی - ${account.name}`,
      });
      openingLines.push({
        account_id: account.id,
        account_code: account.code,
        account_name: account.name,
        debit: 0,
        credit: rounded,
        description: `افتتاح مانده اول دوره - ${account.name}`,
      });
      closingContraCredit += rounded;
    }
  }

  if (closingContraDebit > 0.01) {
    closingLines.push({
      account_id: closingAccountId,
      account_code: closingAcc?.code || '9901',
      account_name: closingAcc?.name || 'تراز اختتامیه',
      debit: Math.round(closingContraDebit * 100) / 100,
      credit: 0,
      description: 'تراز اختتامیه (جمع مانده‌های بدهکار)',
    });
    openingLines.push({
      account_id: openingAccountId,
      account_code: openingAcc?.code || '9902',
      account_name: openingAcc?.name || 'تراز افتتاحیه',
      debit: 0,
      credit: Math.round(closingContraDebit * 100) / 100,
      description: 'تراز افتتاحیه (معادل مانده‌های بدهکار)',
    });
  }

  if (closingContraCredit > 0.01) {
    closingLines.push({
      account_id: closingAccountId,
      account_code: closingAcc?.code || '9901',
      account_name: closingAcc?.name || 'تراز اختتامیه',
      debit: 0,
      credit: Math.round(closingContraCredit * 100) / 100,
      description: 'تراز اختتامیه (جمع مانده‌های بستانکار)',
    });
    openingLines.push({
      account_id: openingAccountId,
      account_code: openingAcc?.code || '9902',
      account_name: openingAcc?.name || 'تراز افتتاحیه',
      debit: Math.round(closingContraCredit * 100) / 100,
      credit: 0,
      description: 'تراز افتتاحیه (معادل مانده‌های بستانکار)',
    });
  }

  return {
    closingLines,
    openingLines,
    totalAmount: Math.max(closingContraDebit, closingContraCredit),
  };
};
