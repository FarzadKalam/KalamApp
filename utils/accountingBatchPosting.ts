import type { SupabaseClient } from '@supabase/supabase-js';
import { MODULES } from '../moduleRegistry';
import { getRecordTitle } from './recordTitle';
import { toFaErrorMessage } from './errorMessageFa';
import { syncInvoiceAccountingEntries } from './accountingAutoPosting';
import { syncOperationalAccountingEntry } from './operationalAccounting';
import { syncTreasuryAccountingEntry } from './treasuryAccounting';

export type JournalizableModuleKind = 'invoice' | 'operational' | 'treasury';

export interface JournalizableModuleMeta {
  id: string;
  label: string;
  table: string;
  kind: JournalizableModuleKind;
  dateColumn: string;
  amountColumn: string;
  statusColumn: string | null;
  eligibleStatuses: string[];
  selectColumns: string;
}

export const JOURNALIZABLE_MODULES: JournalizableModuleMeta[] = [
  {
    id: 'invoices',
    label: 'فاکتور فروش',
    table: 'invoices',
    kind: 'invoice',
    dateColumn: 'invoice_date',
    amountColumn: 'total_invoice_amount',
    statusColumn: 'status',
    eligibleStatuses: ['final', 'settled', 'completed', 'confirmed'],
    selectColumns: 'id, system_code, name, status, invoice_date, total_invoice_amount',
  },
  {
    id: 'purchase_invoices',
    label: 'فاکتور خرید',
    table: 'purchase_invoices',
    kind: 'invoice',
    dateColumn: 'invoice_date',
    amountColumn: 'total_invoice_amount',
    statusColumn: 'status',
    eligibleStatuses: ['final', 'settled', 'completed'],
    selectColumns: 'id, system_code, name, status, invoice_date, total_invoice_amount',
  },
  {
    id: 'sales_return_invoices',
    label: 'برگشت از فروش',
    table: 'sales_return_invoices',
    kind: 'invoice',
    dateColumn: 'invoice_date',
    amountColumn: 'total_invoice_amount',
    statusColumn: 'status',
    eligibleStatuses: ['final', 'settled', 'completed', 'confirmed'],
    selectColumns: 'id, system_code, name, status, invoice_date, total_invoice_amount',
  },
  {
    id: 'purchase_return_invoices',
    label: 'برگشت از خرید',
    table: 'purchase_return_invoices',
    kind: 'invoice',
    dateColumn: 'invoice_date',
    amountColumn: 'total_invoice_amount',
    statusColumn: 'status',
    eligibleStatuses: ['final', 'settled', 'completed'],
    selectColumns: 'id, system_code, name, status, invoice_date, total_invoice_amount',
  },
  {
    id: 'expense_documents',
    label: 'اسناد هزینه',
    table: 'expense_documents',
    kind: 'operational',
    dateColumn: 'expense_date',
    amountColumn: 'total_amount',
    statusColumn: 'status',
    eligibleStatuses: ['approved', 'paid', 'posted', 'settled'],
    selectColumns: 'id, system_code, name, status, expense_date, total_amount',
  },
  {
    id: 'payroll_slips',
    label: 'فیش‌های حقوقی',
    table: 'payroll_slips',
    kind: 'operational',
    dateColumn: 'period_end',
    amountColumn: 'gross_amount',
    statusColumn: 'status',
    eligibleStatuses: ['approved', 'paid', 'posted', 'settled'],
    selectColumns: 'id, system_code, name, status, period_end, gross_amount, net_amount',
  },
  {
    id: 'employee_advances',
    label: 'مساعده‌های کارکنان',
    table: 'employee_advances',
    kind: 'operational',
    dateColumn: 'request_date',
    amountColumn: 'paid_amount',
    statusColumn: 'status',
    eligibleStatuses: ['approved', 'paid', 'posted', 'settled'],
    selectColumns: 'id, system_code, name, status, request_date, paid_amount',
  },
  {
    id: 'cash_bank_operations',
    label: 'عملیات نقد و بانک',
    table: 'cash_bank_operations',
    kind: 'treasury',
    dateColumn: 'operation_date',
    amountColumn: 'amount',
    statusColumn: 'status',
    eligibleStatuses: [],
    selectColumns: 'id, description, status, operation_date, amount, operation_type',
  },
  {
    id: 'cheques',
    label: 'چک‌ها',
    table: 'cheques',
    kind: 'treasury',
    dateColumn: 'issue_date',
    amountColumn: 'amount',
    statusColumn: 'status',
    eligibleStatuses: [],
    selectColumns: 'id, serial_no, sayad_id, status, issue_date, due_date, amount, cheque_type',
  },
  {
    id: 'barters',
    label: 'تهاترها',
    table: 'barters',
    kind: 'treasury',
    dateColumn: 'barter_date',
    amountColumn: 'initial_amount',
    statusColumn: 'status',
    eligibleStatuses: [],
    selectColumns: 'id, system_code, name, status, barter_date, initial_amount, barter_type',
  },
];

const JOURNALIZABLE_MODULE_MAP = new Map<string, JournalizableModuleMeta>(
  JOURNALIZABLE_MODULES.map((meta) => [meta.id, meta]),
);

export const JOURNALIZABLE_MODULE_IDS = JOURNALIZABLE_MODULES.map((meta) => meta.id);

export const getJournalizableModuleMeta = (moduleId: string | null | undefined): JournalizableModuleMeta | null =>
  JOURNALIZABLE_MODULE_MAP.get(String(moduleId || '').trim()) || null;

export const isJournalizableModule = (moduleId: string | null | undefined): boolean =>
  JOURNALIZABLE_MODULE_MAP.has(String(moduleId || '').trim());

export type CandidateAccountingStatus = 'unjournaled' | 'draft' | 'posted';

export interface BatchPostingCandidate {
  key: string;
  moduleId: string;
  moduleLabel: string;
  recordId: string;
  title: string;
  date: string | null;
  amount: number;
  status: string;
  accountingStatus: CandidateAccountingStatus;
  linkedEntryIds: string[];
  linkedEntryNos: string[];
}

const resolveCandidateTitle = (meta: JournalizableModuleMeta, row: Record<string, any>): string => {
  const modConfig = MODULES[meta.id];
  if (modConfig) {
    const t = getRecordTitle(row, modConfig);
    if (t && t !== '[بدون عنوان]') return t;
  }
  const fallback = String(
    row.system_code
      || row.name
      || row.serial_no
      || row.sayad_id
      || row.description
      || '',
  ).trim();
  return fallback || `${meta.label} بدون عنوان`;
};

export const fetchBatchPostingCandidates = async ({
  supabase,
  moduleIds,
  dateFrom,
  dateTo,
  onlyUnjournaled = true,
  search = '',
  limitPerModule = 150,
}: {
  supabase: SupabaseClient;
  moduleIds: string[];
  dateFrom?: string | null;
  dateTo?: string | null;
  onlyUnjournaled?: boolean;
  search?: string;
  limitPerModule?: number;
}): Promise<BatchPostingCandidate[]> => {
  const activeMetas = moduleIds
    .map((id) => getJournalizableModuleMeta(id))
    .filter((m): m is JournalizableModuleMeta => Boolean(m));
  if (!activeMetas.length) return [];

  const allCandidates: BatchPostingCandidate[] = [];

  for (const meta of activeMetas) {
    let query = supabase
      .from(meta.table)
      .select(meta.selectColumns)
      .order(meta.dateColumn, { ascending: false })
      .limit(limitPerModule);

    if (meta.statusColumn && meta.eligibleStatuses.length > 0) {
      query = query.in(meta.statusColumn, meta.eligibleStatuses);
    }
    if (dateFrom) query = query.gte(meta.dateColumn, dateFrom);
    if (dateTo) query = query.lte(meta.dateColumn, dateTo);

    const { data, error } = await query;
    if (error) {
      console.warn(`Failed to fetch candidates for ${meta.id}`, error);
      continue;
    }

    const rows = (data || []) as Array<Record<string, any>>;
    if (!rows.length) continue;

    const recordIds = rows.map((r) => String(r.id)).filter(Boolean);
    const linksMap = new Map<string, Array<{ id: string; entry_no: string; status: string }>>();

    // Chunk link lookups to keep query URLs compact.
    for (let i = 0; i < recordIds.length; i += 200) {
      const chunk = recordIds.slice(i, i + 200);
      const { data: linkRows } = await supabase
        .from('journal_entry_links')
        .select('source_record_id, journal_entries(id, entry_no, status)')
        .eq('source_table', meta.id)
        .in('source_record_id', chunk);

      (linkRows || []).forEach((link: any) => {
        const recId = String(link?.source_record_id || '').trim();
        const entry = Array.isArray(link?.journal_entries) ? link.journal_entries[0] : link?.journal_entries;
        if (!recId || !entry?.id) return;
        const list = linksMap.get(recId) || [];
        list.push({
          id: String(entry.id),
          entry_no: String(entry.entry_no || '-'),
          status: String(entry.status || 'draft'),
        });
        linksMap.set(recId, list);
      });
    }

    const needle = String(search || '').trim().toLowerCase();
    for (const row of rows) {
      const recordId = String(row.id || '').trim();
      if (!recordId) continue;
      const linked = linksMap.get(recordId) || [];
      const accountingStatus: CandidateAccountingStatus = linked.length === 0
        ? 'unjournaled'
        : linked.some((l) => l.status === 'posted')
          ? 'posted'
          : 'draft';

      if (onlyUnjournaled && accountingStatus !== 'unjournaled') continue;

      const title = resolveCandidateTitle(meta, row);
      if (needle && !`${title} ${meta.label} ${row.system_code || ''}`.toLowerCase().includes(needle)) {
        continue;
      }

      const rawAmount = Number(row[meta.amountColumn] ?? row.net_amount ?? 0);
      allCandidates.push({
        key: `${meta.id}:${recordId}`,
        moduleId: meta.id,
        moduleLabel: meta.label,
        recordId,
        title,
        date: row[meta.dateColumn] ? String(row[meta.dateColumn]).slice(0, 10) : null,
        amount: Number.isFinite(rawAmount) ? rawAmount : 0,
        status: String(row.status || ''),
        accountingStatus,
        linkedEntryIds: linked.map((l) => l.id),
        linkedEntryNos: linked.map((l) => l.entry_no),
      });
    }
  }

  return allCandidates.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
};

export interface BatchIssueItemInput {
  moduleId: string;
  recordId: string;
  title?: string;
}

export interface BatchIssueItemResult {
  moduleId: string;
  moduleLabel: string;
  recordId: string;
  title: string;
  outcome: 'created' | 'posted' | 'existing' | 'warning' | 'failed';
  journalEntryId: string | null;
  message: string;
}

export const issueAccountingEntriesBatch = async ({
  supabase,
  items,
  includePayments = true,
  autoPost = false,
  onProgress,
}: {
  supabase: SupabaseClient;
  items: BatchIssueItemInput[];
  includePayments?: boolean;
  autoPost?: boolean;
  onProgress?: (current: number, total: number) => void;
}): Promise<BatchIssueItemResult[]> => {
  const results: BatchIssueItemResult[] = [];
  const total = items.length;
  const postingMode = autoPost ? 'auto_posted' : 'manual';

  for (let i = 0; i < total; i += 1) {
    const item = items[i];
    const meta = getJournalizableModuleMeta(item.moduleId);
    const label = meta?.label || item.moduleId;
    const displayTitle = String(item.title || label).trim() || label;
    onProgress?.(i + 1, total);

    if (!meta) {
      results.push({
        moduleId: item.moduleId,
        moduleLabel: label,
        recordId: item.recordId,
        title: displayTitle,
        outcome: 'failed',
        journalEntryId: null,
        message: 'این ماژول قابلیت صدور سند ندارد.',
      });
      continue;
    }

    try {
      if (meta.kind === 'invoice') {
        const res = await syncInvoiceAccountingEntries({
          supabase,
          moduleId: meta.id as any,
          recordId: item.recordId,
          includePayments,
          autoPost,
          postingMode,
        });
        const last = res.resolvedJournalEntries[res.resolvedJournalEntries.length - 1] || null;
        if (res.createdJournalEntryIds.length > 0) {
          results.push({
            moduleId: meta.id,
            moduleLabel: label,
            recordId: item.recordId,
            title: displayTitle,
            outcome: res.errors.length > 0 ? 'warning' : (autoPost ? 'posted' : 'created'),
            journalEntryId: last?.journalEntryId || res.createdJournalEntryIds[0] || null,
            message: res.errors.length > 0
              ? `سند با هشدار ثبت شد: ${res.errors[0]}`
              : autoPost
                ? 'سند صادر و قطعی شد.'
                : 'پیش‌نویس سند صادر شد.',
          });
        } else if (last?.journalEntryId) {
          results.push({
            moduleId: meta.id,
            moduleLabel: label,
            recordId: item.recordId,
            title: displayTitle,
            outcome: 'existing',
            journalEntryId: last.journalEntryId,
            message: 'قبلاً سند حسابداری دارد.',
          });
        } else {
          results.push({
            moduleId: meta.id,
            moduleLabel: label,
            recordId: item.recordId,
            title: displayTitle,
            outcome: 'failed',
            journalEntryId: null,
            message: res.errors[0] || 'وضعیت رکورد برای صدور سند نهایی نیست یا مبلغ معتبر نیست.',
          });
        }
        continue;
      }

      if (meta.kind === 'operational') {
        const res = await syncOperationalAccountingEntry(supabase, meta.id as any, item.recordId, {
          autoPost,
          postingMode,
        });
        if (res.created && res.journalEntryId) {
          results.push({
            moduleId: meta.id,
            moduleLabel: label,
            recordId: item.recordId,
            title: displayTitle,
            outcome: res.warnings.length > 0 ? 'warning' : (autoPost ? 'posted' : 'created'),
            journalEntryId: res.journalEntryId,
            message: res.warnings.length > 0
              ? `پیش‌نویس با هشدار ثبت شد: ${res.warnings[0]}`
              : autoPost
                ? 'سند صادر و قطعی شد.'
                : 'پیش‌نویس سند صادر شد.',
          });
        } else if (res.journalEntryId) {
          results.push({
            moduleId: meta.id,
            moduleLabel: label,
            recordId: item.recordId,
            title: displayTitle,
            outcome: 'existing',
            journalEntryId: res.journalEntryId,
            message: 'قبلاً سند حسابداری دارد.',
          });
        } else {
          results.push({
            moduleId: meta.id,
            moduleLabel: label,
            recordId: item.recordId,
            title: displayTitle,
            outcome: 'failed',
            journalEntryId: null,
            message: res.warnings[0] || 'سندی ایجاد نشد.',
          });
        }
        continue;
      }

      const res = await syncTreasuryAccountingEntry(supabase, meta.id as any, item.recordId, {
        autoPost,
        postingMode,
      });
      results.push({
        moduleId: meta.id,
        moduleLabel: label,
        recordId: item.recordId,
        title: displayTitle,
        outcome: !res.created ? 'existing' : res.warnings.length > 0 ? 'warning' : (autoPost ? 'posted' : 'created'),
        journalEntryId: res.journalEntryId,
        message: !res.created
          ? 'قبلاً سند حسابداری دارد.'
          : res.warnings.length > 0
            ? `پیش‌نویس با هشدار ثبت شد: ${res.warnings[0]}`
            : autoPost
              ? 'سند صادر و قطعی شد.'
              : 'پیش‌نویس سند صادر شد.',
      });
    } catch (err) {
      results.push({
        moduleId: meta.id,
        moduleLabel: label,
        recordId: item.recordId,
        title: displayTitle,
        outcome: 'failed',
        journalEntryId: null,
        message: toFaErrorMessage(err, 'صدور سند ناموفق بود.'),
      });
    }
  }

  return results;
};

export interface BatchPostResult {
  entryId: string;
  success: boolean;
  message: string;
}

export const postDraftJournalEntriesBatch = async ({
  supabase,
  entryIds,
  onProgress,
}: {
  supabase: SupabaseClient;
  entryIds: string[];
  onProgress?: (current: number, total: number) => void;
}): Promise<BatchPostResult[]> => {
  const results: BatchPostResult[] = [];
  const total = entryIds.length;
  for (let i = 0; i < total; i += 1) {
    const entryId = String(entryIds[i] || '').trim();
    onProgress?.(i + 1, total);
    if (!entryId) continue;
    try {
      const { error } = await supabase
        .from('journal_entries')
        .update({ status: 'posted' })
        .eq('id', entryId)
        .eq('status', 'draft');
      if (error) throw error;
      results.push({ entryId, success: true, message: 'سند با موفقیت قطعی شد.' });
    } catch (err) {
      results.push({
        entryId,
        success: false,
        message: toFaErrorMessage(err, 'قطعی‌سازی سند ناموفق بود (تراز بودن و باز بودن سال مالی را بررسی کنید).'),
      });
    }
  }
  return results;
};

export interface AccountingPendingOverview {
  draftEntriesCount: number;
  postedEntriesCount: number;
  unjournaledCount: number;
}

export const fetchAccountingPendingOverview = async (
  supabase: SupabaseClient,
): Promise<AccountingPendingOverview> => {
  try {
    const [draftRes, postedRes, unjournaled] = await Promise.all([
      supabase.from('journal_entries').select('id', { count: 'exact', head: true }).eq('status', 'draft'),
      supabase.from('journal_entries').select('id', { count: 'exact', head: true }).eq('status', 'posted'),
      fetchBatchPostingCandidates({
        supabase,
        moduleIds: ['invoices', 'purchase_invoices', 'expense_documents', 'payroll_slips'],
        onlyUnjournaled: true,
        limitPerModule: 100,
      }),
    ]);

    return {
      draftEntriesCount: draftRes.count ?? 0,
      postedEntriesCount: postedRes.count ?? 0,
      unjournaledCount: unjournaled.length,
    };
  } catch {
    return { draftEntriesCount: 0, postedEntriesCount: 0, unjournaledCount: 0 };
  }
};
