import type { SupabaseClient } from '@supabase/supabase-js';
import { generateNextJournalEntryNo } from './journalEntryNumbering';
import type { ClosingJournalLine, FinancialAccount, FinancialJournalLine } from './accountingFinancialStatements';

export interface FiscalYearSummary {
  id: string;
  title: string;
  start_date: string;
  end_date: string;
  is_active: boolean;
  is_closed: boolean;
  closed_at: string | null;
}

export interface ClosingDefaultAccounts {
  retainedEarningsAccountId: string | null;
  profitLossSummaryAccountId: string | null;
  closingBalanceAccountId: string | null;
  openingBalanceAccountId: string | null;
}

export const fetchFiscalClosingContext = async (supabase: SupabaseClient) => {
  const [yearsRes, accountsRes, settingsRes] = await Promise.all([
    supabase
      .from('fiscal_years')
      .select('id, title, start_date, end_date, is_active, is_closed, closed_at')
      .order('start_date', { ascending: false }),
    supabase
      .from('chart_of_accounts')
      .select('id, code, name, account_type, account_level, nature, parent_id, is_leaf, is_active')
      .order('code', { ascending: true }),
    supabase
      .from('integration_settings')
      .select('settings')
      .eq('connection_type', 'module_settings')
      .limit(1)
      .maybeSingle(),
  ]);

  if (yearsRes.error) throw yearsRes.error;
  if (accountsRes.error) throw accountsRes.error;

  const years = (yearsRes.data || []) as FiscalYearSummary[];
  const accounts = (accountsRes.data || []) as FinancialAccount[];
  const cfg = ((settingsRes.data?.settings as any)?.modules?.accounting?.defaults || {}) as Record<string, string>;

  const findByCode = (code: string) => accounts.find((a) => String(a.code || '').trim() === code)?.id || null;
  const validIds = new Set(accounts.map((a) => String(a.id)));
  const pick = (key: string, fallbackCode: string) => {
    const val = String(cfg[key] || '').trim();
    return val && validIds.has(val) ? val : findByCode(fallbackCode);
  };

  const defaults: ClosingDefaultAccounts = {
    retainedEarningsAccountId: pick('default_retained_earnings_id', '3201'),
    profitLossSummaryAccountId: pick('default_profit_loss_summary_id', '3202'),
    closingBalanceAccountId: pick('default_closing_balance_id', '9901'),
    openingBalanceAccountId: pick('default_opening_balance_id', '9902'),
  };

  return { years, accounts, defaults };
};

export const fetchFiscalYearClosingData = async (supabase: SupabaseClient, fiscalYearId: string) => {
  const [draftRes, linksRes, linesRes] = await Promise.all([
    supabase
      .from('journal_entries')
      .select('id', { count: 'exact', head: true })
      .eq('fiscal_year_id', fiscalYearId)
      .eq('status', 'draft'),
    supabase
      .from('journal_entry_links')
      .select('event_key, journal_entry_id, journal_entries(id, entry_no, status)')
      .eq('source_table', 'fiscal_years')
      .eq('source_record_id', fiscalYearId),
    supabase
      .from('journal_lines')
      .select('account_id, debit, credit, journal_entries!inner(entry_date, status, fiscal_year_id, metadata)')
      .eq('journal_entries.fiscal_year_id', fiscalYearId)
      .eq('journal_entries.status', 'posted')
      .limit(25000),
  ]);

  if (draftRes.error) throw draftRes.error;
  if (linksRes.error) throw linksRes.error;
  if (linesRes.error) throw linesRes.error;

  const existingLinks = new Map<string, { id: string; entry_no: string; status: string }>();
  (linksRes.data || []).forEach((row: any) => {
    const entry = Array.isArray(row?.journal_entries) ? row.journal_entries[0] : row?.journal_entries;
    if (!entry?.id) return;
    existingLinks.set(String(row.event_key || ''), {
      id: String(entry.id),
      entry_no: String(entry.entry_no || '-'),
      status: String(entry.status || ''),
    });
  });

  const lines: FinancialJournalLine[] = (linesRes.data || []).map((row: any) => {
    const entry = Array.isArray(row?.journal_entries) ? row.journal_entries[0] : row?.journal_entries;
    return {
      account_id: String(row.account_id || ''),
      debit: Number(row.debit || 0),
      credit: Number(row.credit || 0),
      entry_date: String(entry?.entry_date || ''),
      entry_kind: entry?.metadata?.entry_kind || null,
      status: entry?.status || 'posted',
    };
  });

  return {
    draftCount: draftRes.count ?? 0,
    existingLinks,
    lines,
  };
};

export const issueAndPostFiscalEntry = async ({
  supabase,
  fiscalYearId,
  sourceYearId,
  entryDate,
  eventKey,
  entryKind,
  description,
  lines,
}: {
  supabase: SupabaseClient;
  fiscalYearId: string;
  sourceYearId: string;
  entryDate: string;
  eventKey: 'fiscal_year_close_temporary' | 'fiscal_year_close_permanent' | 'fiscal_year_open_entry';
  entryKind: 'closing_temporary' | 'closing_permanent' | 'opening_entry';
  description: string;
  lines: ClosingJournalLine[];
}): Promise<{ entryId: string; entryNo: string }> => {
  if (!lines.length) throw new Error('هیچ ردیف غیرصفری برای صدور سند وجود ندارد.');
  const debit = lines.reduce((sum, l) => sum + Number(l.debit || 0), 0);
  const credit = lines.reduce((sum, l) => sum + Number(l.credit || 0), 0);
  if (Math.abs(debit - credit) > 0.01) {
    throw new Error('سند تولیدشده تراز نیست و امکان ثبت ندارد.');
  }

  const { data: existing } = await supabase
    .from('journal_entry_links')
    .select('journal_entry_id, journal_entries(id, entry_no)')
    .eq('source_table', 'fiscal_years')
    .eq('source_record_id', sourceYearId)
    .eq('event_key', eventKey)
    .maybeSingle();
  if (existing?.journal_entry_id) {
    const entry = Array.isArray((existing as any).journal_entries)
      ? (existing as any).journal_entries[0]
      : (existing as any).journal_entries;
    return {
      entryId: String(existing.journal_entry_id),
      entryNo: String(entry?.entry_no || '-'),
    };
  }

  const entryNo = await generateNextJournalEntryNo({ supabase, fiscalYearId });
  const { data: created, error: createError } = await supabase
    .from('journal_entries')
    .insert({
      entry_no: entryNo,
      entry_date: entryDate,
      fiscal_year_id: fiscalYearId,
      description,
      status: 'draft',
      source_module: 'fiscal_years',
      source_table: 'fiscal_years',
      source_record_id: sourceYearId,
      source_record_title: description,
      metadata: {
        entry_kind: entryKind,
        posting_mode: 'fiscal_closing_wizard',
        source_event_key: eventKey,
      },
    })
    .select('id, entry_no')
    .single();
  if (createError) throw createError;

  const entryId = String(created.id);
  const { error: lineError } = await supabase.from('journal_lines').insert(
    lines.map((line, index) => ({
      entry_id: entryId,
      line_no: index + 1,
      account_id: line.account_id,
      debit: line.debit,
      credit: line.credit,
      description: line.description,
    })),
  );
  if (lineError) {
    await supabase.from('journal_entries').delete().eq('id', entryId);
    throw lineError;
  }

  const { error: linkError } = await supabase.from('journal_entry_links').insert({
    event_key: eventKey,
    source_table: 'fiscal_years',
    source_record_id: sourceYearId,
    journal_entry_id: entryId,
  });
  if (linkError) {
    await supabase.from('journal_lines').delete().eq('entry_id', entryId);
    await supabase.from('journal_entries').delete().eq('id', entryId);
    throw linkError;
  }

  // اسناد اختتامیه باید قبل از بستن سال مالی قطعی (posted) شوند تا تریگر دیتابیس اجازه دهد.
  const { error: postError } = await supabase
    .from('journal_entries')
    .update({ status: 'posted' })
    .eq('id', entryId)
    .eq('status', 'draft');
  if (postError) throw postError;

  return { entryId, entryNo: String(created.entry_no || entryNo) };
};

export const closeSourceAndActivateTargetYear = async ({
  supabase,
  sourceYearId,
  targetYearId,
}: {
  supabase: SupabaseClient;
  sourceYearId: string;
  targetYearId: string | null;
}) => {
  // ابتدا سال مبدأ غیرفعال و بسته می‌شود تا با ایندکس یکتای سال فعال تداخل نداشته باشد.
  const { error: closeError } = await supabase
    .from('fiscal_years')
    .update({
      is_active: false,
      is_closed: true,
      closed_at: new Date().toISOString(),
    })
    .eq('id', sourceYearId);
  if (closeError) throw closeError;

  if (targetYearId && targetYearId !== sourceYearId) {
    const { error: deactivateOthersError } = await supabase
      .from('fiscal_years')
      .update({ is_active: false })
      .eq('is_active', true)
      .neq('id', targetYearId);
    if (deactivateOthersError) throw deactivateOthersError;

    const { error: activateError } = await supabase
      .from('fiscal_years')
      .update({ is_active: true, is_closed: false })
      .eq('id', targetYearId);
    if (activateError) throw activateError;
  }
};
