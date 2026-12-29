import type { SupabaseClient } from '@supabase/supabase-js';
import { SYSTEM_MODULE_SETTINGS_CONNECTION_TYPE } from '../pages/Settings/moduleSettingsTypes';
import { clearAppRuntimeCache, getAppRuntimeCached } from './appRuntimeCache';
import { fetchSessionBootstrap } from './sessionCache';

export type AccountingPostingMode = 'manual' | 'auto_draft' | 'auto_posted';

export interface OrgAccountingPostingPolicy {
  mode: AccountingPostingMode;
  include_payments: boolean;
  enabled_modules: Record<string, boolean>;
}

export const DEFAULT_ACCOUNTING_POSTING_POLICY: OrgAccountingPostingPolicy = {
  mode: 'manual',
  include_payments: true,
  enabled_modules: {
    invoices: true,
    purchase_invoices: true,
    sales_return_invoices: true,
    purchase_return_invoices: true,
    expense_documents: true,
    employee_advances: true,
    payroll_slips: true,
    cheques: false,
    barters: false,
    cash_bank_operations: false,
  },
};

export const normalizeAccountingPostingPolicy = (raw: any): OrgAccountingPostingPolicy => {
  const modeRaw = String(raw?.mode || '').trim();
  const mode: AccountingPostingMode =
    modeRaw === 'auto_draft' || modeRaw === 'auto_posted' ? modeRaw : 'manual';
  const include_payments = raw?.include_payments !== false;
  const rawModules = raw?.enabled_modules && typeof raw.enabled_modules === 'object' ? raw.enabled_modules : {};
  const enabled_modules: Record<string, boolean> = {
    ...DEFAULT_ACCOUNTING_POSTING_POLICY.enabled_modules,
  };
  Object.keys(rawModules).forEach((key) => {
    enabled_modules[key] = rawModules[key] === true;
  });
  return { mode, include_payments, enabled_modules };
};

export const invalidateOrgAccountingPostingPolicyCache = (orgId?: string | null) => {
  if (orgId) {
    clearAppRuntimeCache(`accounting-posting-policy:${orgId}`);
    return;
  }
  clearAppRuntimeCache('accounting-posting-policy:');
};

export const fetchOrgAccountingPostingPolicy = async (
  supabase: SupabaseClient,
  options?: { force?: boolean },
): Promise<OrgAccountingPostingPolicy> => {
  const session = await fetchSessionBootstrap(supabase);
  const orgId = String(session?.orgId || '').trim();
  if (!orgId) return DEFAULT_ACCOUNTING_POSTING_POLICY;

  return getAppRuntimeCached({
    key: `accounting-posting-policy:${orgId}`,
    ttlMs: 60_000,
    force: options?.force,
    loader: async () => {
      const { data, error } = await supabase
        .from('integration_settings')
        .select('settings')
        .eq('connection_type', SYSTEM_MODULE_SETTINGS_CONNECTION_TYPE)
        .eq('org_id', orgId)
        .limit(1)
        .maybeSingle();
      if (error && String(error.code) !== 'PGRST116') {
        console.warn('Failed to fetch org accounting posting policy', error);
        return DEFAULT_ACCOUNTING_POSTING_POLICY;
      }
      const policy = (data?.settings as any)?.modules?.accounting?.posting_policy;
      return normalizeAccountingPostingPolicy(policy);
    },
  });
};

export const resolveAutoPostingForModule = async (
  supabase: SupabaseClient,
  moduleId: string | null | undefined,
): Promise<{ shouldAutoSync: boolean; autoPost: boolean; includePayments: boolean; mode: AccountingPostingMode }> => {
  const key = String(moduleId || '').trim();
  if (!key) return { shouldAutoSync: false, autoPost: false, includePayments: false, mode: 'manual' };
  const policy = await fetchOrgAccountingPostingPolicy(supabase);
  if (policy.mode === 'manual') {
    return { shouldAutoSync: false, autoPost: false, includePayments: policy.include_payments, mode: 'manual' };
  }
  const enabled = policy.enabled_modules[key] === true;
  return {
    shouldAutoSync: enabled,
    autoPost: enabled && policy.mode === 'auto_posted',
    includePayments: policy.include_payments,
    mode: policy.mode,
  };
};

export const isManualInvoiceAccountingIssueModule = (_moduleId: string | null | undefined) => true;

// Legacy synchronous fallback kept for backward compatibility; callers should use resolveAutoPostingForModule.
export const shouldAutoSyncInvoiceAccounting = (_moduleId: string | null | undefined) => false;

export const hasIssuedInvoiceAccountingEntries = async (args: {
  supabase: any;
  moduleId: string | null | undefined;
  recordId: string | null | undefined;
}) => {
  const { supabase, moduleId, recordId } = args;
  if (!isManualInvoiceAccountingIssueModule(moduleId)) return true;
  if (!recordId) return false;

  const { data, error } = await supabase
    .from('journal_entry_links')
    .select('journal_entry_id')
    .eq('source_table', moduleId)
    .eq('source_record_id', recordId)
    .limit(1);

  if (error) {
    console.warn('Failed to resolve issued invoice accounting entries', error);
    return false;
  }

  return Array.isArray(data) && data.length > 0;
};
