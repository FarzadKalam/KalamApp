import { sharedRestSelect, canViewModuleWithPlan, isPlanFeatureEnabled, normalizeId } from './ai-grounding.ts';
import { formatReportFieldValue, formatReportMetricValue, isReportRecordId, reportDigits } from './report-field-presentation.ts';
import { getWorkflowStaticValueLabel } from './workflow-value-labels.ts';
import type { AgentDataFilter, AgentDataModule } from './ai-agent-data.ts';

export type ReportOutputMode = 'table' | 'bar' | 'pie' | 'line';

export type AiReportCardRow = {
  key: string;
  label: string;
  value: number;
  count: number;
  increase?: number;
  decrease?: number;
  target?: number;
  total?: number;
  tone?: 'increase' | 'decrease';
};

export type AiReportCardPayload = {
  id: string;
  reportId?: string | null;
  isInstant: boolean;
  canSaveToBuilder: boolean;
  name: string;
  description?: string | null;
  moduleId: string;
  moduleLabel: string;
  mode: 'normal' | 'difference' | 'percentage';
  metricType: 'count' | 'sum' | 'avg' | 'difference';
  metricLabel: string;
  metricFieldType: string;
  defaultMode: ReportOutputMode;
  outputModes: ReportOutputMode[];
  totalRowCount: number;
  summaryStats?: Array<{ label: string; value: string }>;
  rows: AiReportCardRow[];
  draftDefinition?: {
    name: string;
    description?: string | null;
    module_id: string;
    report_type?: string | null;
    config: Record<string, any>;
  } | null;
  generatedAt: string;
};

export type PendingReportOperation = {
  operation: 'create' | 'update' | 'duplicate';
  reportId?: string | null;
  sourceReportId?: string | null;
  name: string;
  description?: string | null;
  module_id: string;
  module_label?: string | null;
  report_type?: string | null;
  is_active: boolean;
  config: Record<string, any>;
  summaryLines: string[];
  agentKey: 'lead_orchestrator';
  threadId?: string | null;
};

const SAAS_BLOCKED_MODULES = new Set([
  'saas_orgs',
  'saas_users',
  'saas_demo_requests',
  'saas_user_announcements',
  'saas_support_tickets',
  'saas_local_installations',
]);

const EXCLUDED_REPORT_MODULES = new Set([
  'fiscal_years',
  'chart_of_accounts',
  'journal_entries',
  'accounting_event_rules',
  'cost_centers',
  'cash_boxes',
  'bank_accounts',
  'petty_funds',
  'cheques',
  'cash_bank_operations',
]);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAFE_COL_REGEX = /^[a-z][a-z0-9_]*$/;

const RELATION_TARGET_TABLES: Record<string, { table: string; labelCol: string }> = {
  customers: { table: 'customers', labelCol: 'full_name,business_name,name,system_code' },
  suppliers: { table: 'suppliers', labelCol: 'business_name,full_name,name,system_code' },
  products: { table: 'products', labelCol: 'name,system_code' },
  projects: { table: 'projects', labelCol: 'name,system_code' },
  tasks: { table: 'tasks', labelCol: 'name,system_code' },
  employees: { table: 'employees', labelCol: 'full_name,name,system_code' },
  profiles: { table: 'profiles', labelCol: 'full_name,email' },
  org_roles: { table: 'org_roles', labelCol: 'title' },
  invoices: { table: 'invoices', labelCol: 'name,system_code' },
  purchase_invoices: { table: 'purchase_invoices', labelCol: 'name,system_code' },
  marketing_leads: { table: 'marketing_leads', labelCol: 'name,system_code' },
  warehouses: { table: 'warehouses', labelCol: 'name,system_code' },
  shelves: { table: 'shelves', labelCol: 'name,system_code' },
  billboards: { table: 'billboards', labelCol: 'name,system_code' },
  advertising_campaigns: { table: 'advertising_campaigns', labelCol: 'name,system_code' },
  process_templates: { table: 'process_templates', labelCol: 'name' },
  reservation_resources: { table: 'reservation_resources', labelCol: 'name' },
};

const isUuid = (value: unknown) => UUID_REGEX.test(String(value || '').trim());

export const canViewReportsPermission = (permissions: any): boolean => {
  const perm = permissions?.__reports || {};
  const fields = perm?.fields || {};
  return perm?.view !== false && fields?.hub_page !== false;
};

export const canViewAllReportsPermission = (permissions: any): boolean => {
  const perm = permissions?.__reports || {};
  const fields = perm?.fields || {};
  return canViewReportsPermission(permissions) && fields?.all_reports !== false;
};

export const canCreateReportsPermission = (permissions: any): boolean => {
  const perm = permissions?.__reports || {};
  const fields = perm?.fields || {};
  const canCreateRoot = perm?.create === undefined ? perm?.edit !== false : perm?.create !== false;
  return canViewReportsPermission(permissions) && canCreateRoot && fields?.builder_page !== false;
};

export const canEditReportsPermission = (permissions: any): boolean => {
  const perm = permissions?.__reports || {};
  const fields = perm?.fields || {};
  return canViewReportsPermission(permissions) && perm?.edit !== false && fields?.builder_page !== false;
};

export const isAllowedReportModule = (moduleId: unknown): boolean => {
  const id = String(moduleId || '').trim();
  if (!id) return false;
  if (SAAS_BLOCKED_MODULES.has(id) || id.startsWith('saas_')) return false;
  if (EXCLUDED_REPORT_MODULES.has(id)) return false;
  return true;
};

export const isReportVisibleToActor = (report: any, authContext: any): boolean => {
  if (!report || String(report.org_id || '') !== String(authContext?.orgId || '')) return false;
  if (canViewAllReportsPermission(authContext?.permissions)) return true;
  const userId = normalizeId(authContext?.userId);
  const roleId = normalizeId(authContext?.roleId);
  const cfg = report.config && typeof report.config === 'object' ? report.config : {};
  const viewerUsers = Array.isArray(cfg.viewer_user_ids) ? cfg.viewer_user_ids.map(String) : [];
  const viewerRoles = Array.isArray(cfg.viewer_role_ids) ? cfg.viewer_role_ids.map(String) : [];
  const scheduleRecipients = cfg.schedule?.enabled === true && Array.isArray(cfg.schedule?.recipient_user_ids)
    ? cfg.schedule.recipient_user_ids.map(String)
    : [];
  return (userId && viewerUsers.includes(userId))
    || (roleId && viewerRoles.includes(roleId))
    || (userId && scheduleRecipients.includes(userId))
    || (userId && String(report.created_by || '') === userId);
};

export const normalizeReportDefinitionConfigPayload = (raw: any, moduleLabel = ''): Record<string, any> => {
  const src = raw && typeof raw === 'object' ? raw : {};
  const calculationMode = ['difference', 'percentage'].includes(String(src.calculation_mode || ''))
    ? String(src.calculation_mode)
    : 'normal';
  const metricType = ['sum', 'avg'].includes(String(src.metric_type || ''))
    ? String(src.metric_type)
    : 'count';
  const legacyGroup = String(src.group_by || '').trim();
  const rawGroups = Array.isArray(src.group_bys)
    ? src.group_bys
    : legacyGroup
      ? [{ field: legacyGroup, direction: src.sort_direction === 'desc' ? 'desc' : 'asc', date_granularity: src.date_granularity || undefined }]
      : [];
  const groupBys = rawGroups
    .slice(0, 3)
    .map((g: any) => {
      const field = String(g?.field || '').trim();
      if (!field) return null;
      const entry: Record<string, any> = {
        field,
        direction: g?.direction === 'desc' ? 'desc' : 'asc',
      };
      if (['daily', 'weekly', 'monthly', 'quarterly', 'yearly'].includes(String(g?.date_granularity || ''))) {
        entry.date_granularity = String(g.date_granularity);
      }
      if (g?.source_fields && typeof g.source_fields === 'object') {
        entry.source_fields = g.source_fields;
      }
      return entry;
    })
    .filter(Boolean);

  const rawMetricFields = Array.isArray(src.metric_fields)
    ? src.metric_fields.map((f: any) => String(f || '').trim()).filter(Boolean)
    : src.metric_field
      ? [String(src.metric_field).trim()]
      : [];
  const outputModes = Array.isArray(src.output_modes)
    ? Array.from(new Set(src.output_modes.map((m: any) => String(m || '').trim()).filter((m: string) => ['table', 'bar', 'pie', 'line'].includes(m))))
    : ['table', 'bar'];
  const effectiveOutputs = outputModes.length ? outputModes : ['table'];
  const secondaryIds = Array.isArray(src.secondary_module_ids)
    ? Array.from(new Set(src.secondary_module_ids.map((m: any) => String(m || '').trim()).filter(Boolean)))
    : src.secondary_module_id
      ? [String(src.secondary_module_id).trim()].filter(Boolean)
      : [];

  const normConds = (arr: any) => (Array.isArray(arr) ? arr : [])
    .filter((c: any) => c && typeof c === 'object' && String(c.field || '').trim() && String(c.operator || '').trim())
    .slice(0, 20)
    .map((c: any, idx: number) => ({
      id: String(c.id || `cond_${Date.now()}_${idx}`),
      field: String(c.field).trim(),
      operator: String(c.operator).trim(),
      ...(c.value !== undefined ? { value: c.value } : {}),
    }));

  const rowLimitNum = Number(src.row_limit || 500);
  const rowLimit = Number.isFinite(rowLimitNum) ? Math.max(10, Math.min(50000, Math.round(rowLimitNum))) : 500;
  const rawSchedule = src.schedule && typeof src.schedule === 'object' ? src.schedule : {};
  const intervalValue = Number.parseInt(String(rawSchedule.interval_value || 1), 10);
  const intervalAt = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(rawSchedule.interval_at || '').trim())
    ? String(rawSchedule.interval_at).trim()
    : '09:00';
  const deliveryChannels = Array.isArray(rawSchedule.delivery_channels)
    ? rawSchedule.delivery_channels.map((c: any) => String(c || '').trim()).filter((c: string) => ['note', 'email', 'sms', 'bot_group'].includes(c))
    : ['note'];

  return {
    calculation_mode: calculationMode,
    viewer_user_ids: Array.isArray(src.viewer_user_ids) ? src.viewer_user_ids.map(String).filter(isUuid) : [],
    viewer_role_ids: Array.isArray(src.viewer_role_ids) ? src.viewer_role_ids.map(String).filter(isUuid) : [],
    show_in_members_dashboard: src.show_in_members_dashboard === true,
    reference_report_ids: Array.isArray(src.reference_report_ids) ? src.reference_report_ids.map(String).filter(isUuid) : [],
    increase_metrics: Array.isArray(src.increase_metrics) ? src.increase_metrics.slice(0, 24) : [],
    decrease_metrics: Array.isArray(src.decrease_metrics) ? src.decrease_metrics.slice(0, 24) : [],
    percentage_target_metric: src.percentage_target_metric || null,
    percentage_total_metric: src.percentage_total_metric || null,
    secondary_module_id: secondaryIds[0] || null,
    secondary_module_ids: secondaryIds,
    columns: Array.isArray(src.columns) ? src.columns.map((c: any) => String(c || '').trim()).filter(Boolean).slice(0, 40) : [],
    conditions_all: normConds(src.conditions_all),
    conditions_any: normConds(src.conditions_any),
    row_limit: rowLimit,
    group_bys: groupBys,
    metric_type: metricType,
    metric_fields: metricType === 'count' ? [] : rawMetricFields.slice(0, 4),
    metric_subtract_fields: [],
    show_group_summaries: src.show_group_summaries !== false,
    chart_dimension_field: String(src.chart_dimension_field || '').trim() || (groupBys[0] as any)?.field || null,
    output_modes: effectiveOutputs,
    default_view: effectiveOutputs.some((m) => m !== 'table') ? 'table_and_chart' : 'table',
    schedule: {
      enabled: rawSchedule.enabled === true,
      interval_value: Number.isFinite(intervalValue) ? Math.max(1, intervalValue) : 1,
      interval_unit: rawSchedule.interval_unit === 'hour' ? 'hour' : 'day',
      interval_at: intervalAt,
      first_run_at: rawSchedule.first_run_at || null,
      module_label: String(rawSchedule.module_label || moduleLabel || '').trim(),
      recipient_user_ids: Array.isArray(rawSchedule.recipient_user_ids) ? rawSchedule.recipient_user_ids.map(String).filter(isUuid) : [],
      bot_group_ids: Array.isArray(rawSchedule.bot_group_ids) ? rawSchedule.bot_group_ids.map(String).filter(Boolean) : [],
      delivery_channels: deliveryChannels.length ? deliveryChannels : ['note'],
    },
    print_selected_field_keys: src.print_selected_field_keys && typeof src.print_selected_field_keys === 'object' ? src.print_selected_field_keys : {},
  };
};

const jalaliBucketFromDate = (rawValue: unknown, granularity: string): { key: string; label: string } | null => {
  const text = String(rawValue || '').trim();
  if (!text) return null;
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return null;
  const fmt = new Intl.DateTimeFormat('en-US-u-ca-persian', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = Object.fromEntries(fmt.formatToParts(parsed).map((p) => [p.type, p.value]));
  const jy = Number(parts.year || 1403);
  const jm = Number(parts.month || 1);
  const jd = Number(parts.day || 1);
  const monthNames = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  const pad2 = (n: number) => String(n).padStart(2, '0');
  if (granularity === 'yearly') {
    return { key: `${jy}`, label: reportDigits(`سال ${jy}`) };
  }
  if (granularity === 'quarterly') {
    const q = Math.ceil(jm / 3);
    const qNames = ['', 'بهار', 'تابستان', 'پاییز', 'زمستان'];
    return { key: `${jy}-Q${q}`, label: reportDigits(`${qNames[q] || `فصل ${q}`} ${jy}`) };
  }
  if (granularity === 'monthly') {
    return { key: `${jy}-${pad2(jm)}`, label: reportDigits(`${monthNames[jm - 1] || jm} ${jy}`) };
  }
  if (granularity === 'weekly') {
    const w = Math.ceil(jd / 7);
    return { key: `${jy}-${pad2(jm)}-W${w}`, label: reportDigits(`هفته ${w} ${monthNames[jm - 1] || jm} ${jy}`) };
  }
  return { key: `${jy}-${pad2(jm)}-${pad2(jd)}`, label: reportDigits(`${jy}/${pad2(jm)}/${pad2(jd)}`) };
};

const tehranDateOnly = (d: Date) => {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' });
  return fmt.format(d);
};

const evaluateAdhocCondition = (row: Record<string, any>, condition: any): boolean => {
  const field = String(condition?.field || '').trim();
  const op = String(condition?.operator || '').trim();
  const expected = condition?.value;
  if (!field || !op) return true;
  const val = row?.[field];
  if (op === 'is_empty') return val === null || val === undefined || val === '' || (Array.isArray(val) && val.length === 0);
  if (op === 'is_not_empty') return !(val === null || val === undefined || val === '' || (Array.isArray(val) && val.length === 0));
  if (op === 'is_true') return val === true || val === 'true' || val === 1;
  if (op === 'is_false') return val === false || val === 'false' || val === 0 || val == null;

  const valDate = typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val) ? val.slice(0, 10) : '';
  const todayStr = tehranDateOnly(new Date());
  if (op === 'today') return valDate === todayStr;
  if (op === 'is_before_today') return Boolean(valDate && valDate < todayStr);
  if (op === 'is_after_today') return Boolean(valDate && valDate > todayStr);
  if (op === 'is_today_or_before') return Boolean(valDate && valDate <= todayStr);
  if (op === 'is_today_or_after') return Boolean(valDate && valDate >= todayStr);
  if (op === 'last_7_days' || op === 'last_30_days') {
    const days = op === 'last_7_days' ? 7 : 30;
    const cutoff = tehranDateOnly(new Date(Date.now() - days * 86400000));
    return Boolean(valDate && valDate >= cutoff && valDate <= todayStr);
  }

  if (op === 'eq' || op === 'equals') {
    if (Array.isArray(val)) return val.map(String).includes(String(expected));
    return String(val ?? '') === String(expected ?? '');
  }
  if (op === 'neq' || op === 'not_equals') {
    return String(val ?? '') !== String(expected ?? '');
  }
  if (op === 'contains') {
    return String(val ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase());
  }
  if (op === 'in' && Array.isArray(expected)) {
    return expected.map(String).includes(String(val ?? ''));
  }
  if (op === 'not_in' && Array.isArray(expected)) {
    return !expected.map(String).includes(String(val ?? ''));
  }
  const numVal = Number(val);
  const numExp = Number(expected);
  if (Number.isFinite(numVal) && Number.isFinite(numExp)) {
    if (op === 'gt') return numVal > numExp;
    if (op === 'gte') return numVal >= numExp;
    if (op === 'lt') return numVal < numExp;
    if (op === 'lte') return numVal <= numExp;
  }
  const strVal = String(val ?? '');
  const strExp = String(expected ?? '');
  if (op === 'gt') return strVal > strExp;
  if (op === 'gte') return strVal >= strExp;
  if (op === 'lt') return strVal < strExp;
  if (op === 'lte') return strVal <= strExp;
  return true;
};

const resolveFieldFieldMeta = (_moduleId: string, fieldKey: string, moduleMeta?: AgentDataModule | null) => {
  const agentField = moduleMeta?.fields?.find((f) => f.key === fieldKey) as any;
  return {
    type: agentField?.type || 'text',
    label: agentField?.label || fieldKey,
    options: Array.isArray(agentField?.options) ? agentField.options : undefined,
    dynamicOptionsCategory: agentField?.dynamicOptionsCategory,
    relationConfig: agentField?.relationTargetModule ? { targetModule: agentField.relationTargetModule } : undefined,
  };
};

const buildDbFiltersFromConditions = (
  conditionsAll: any[],
  allowedFields: Set<string>,
): AgentDataFilter[] => {
  const out: AgentDataFilter[] = [];
  const todayStr = tehranDateOnly(new Date());
  for (const cond of Array.isArray(conditionsAll) ? conditionsAll : []) {
    const field = String(cond?.field || '').trim();
    const op = String(cond?.operator || '').trim();
    if (!field || !allowedFields.has(field) || !SAFE_COL_REGEX.test(field)) continue;
    if (op === 'last_7_days' || op === 'last_30_days') {
      const days = op === 'last_7_days' ? 7 : 30;
      const cutoff = tehranDateOnly(new Date(Date.now() - days * 86400000));
      out.push({ field, operator: 'gte', value: cutoff });
      continue;
    }
    if (op === 'is_before_today') {
      out.push({ field, operator: 'lt', value: todayStr });
      continue;
    }
    if (op === 'is_after_today') {
      out.push({ field, operator: 'gt', value: todayStr });
      continue;
    }
    if (op === 'is_today_or_before') {
      out.push({ field, operator: 'lte', value: todayStr });
      continue;
    }
    if (op === 'is_today_or_after') {
      out.push({ field, operator: 'gte', value: todayStr });
      continue;
    }
    if (['eq', 'neq', 'gt', 'gte', 'lt', 'lte'].includes(op)) {
      if (!['string', 'number', 'boolean'].includes(typeof cond?.value)) continue;
      if (typeof cond.value === 'number' && !Number.isFinite(cond.value)) continue;
      if (cond.value === '') continue;
      out.push({ field, operator: op as AgentDataFilter['operator'], value: cond.value });
      continue;
    }
    if (op === 'contains' && typeof cond?.value === 'string' && cond.value.trim()) {
      out.push({ field, operator: 'contains', value: cond.value.trim() });
      continue;
    }
    if (op === 'in' && Array.isArray(cond?.value) && cond.value.length > 0 && cond.value.length <= 100
      && cond.value.every((v: any) => ['string', 'number', 'boolean'].includes(typeof v))) {
      out.push({ field, operator: 'in', value: cond.value });
    }
  }
  return out.slice(0, 12);
};

const OPERATION_LABEL_FA: Record<string, string> = {
  create: 'ایجاد گزارش جدید',
  update: 'ویرایش گزارش',
  duplicate: 'کپی و ساخت گزارش جدید',
};

const METRIC_LABEL_FA: Record<string, string> = {
  count: 'تعداد رکوردها',
  sum: 'مجموع',
  avg: 'میانگین',
  difference: 'تفاضل',
};

const OUTPUT_MODE_LABEL_FA: Record<string, string> = {
  table: 'جدول',
  bar: 'نمودار میله‌ای',
  line: 'نمودار خطی',
  pie: 'نمودار دایره‌ای',
};

export const buildReportProposalSummaryLines = (params: {
  operation: 'create' | 'update' | 'duplicate';
  name: string;
  moduleId: string;
  moduleLabel: string;
  config: Record<string, any>;
}): string[] => {
  const { operation, name, moduleId, moduleLabel, config } = params;
  const condCount = (config.conditions_all?.length || 0) + (config.conditions_any?.length || 0);
  const filterLine = condCount > 0
    ? `فیلترها: ${reportDigits(condCount)} شرط فعال برای محدودسازی رکوردها`
    : 'فیلترها: بدون شرط محدودکننده (کل رکوردهای مجاز)';

  const groups = Array.isArray(config.group_bys) ? config.group_bys : [];
  const groupText = groups.length > 0
    ? groups.map((g: any) => {
        const fKey = String(g?.field || '');
        const gran = g?.date_granularity ? ` (${g.date_granularity === 'daily' ? 'روزانه' : g.date_granularity === 'weekly' ? 'هفتگی' : g.date_granularity === 'monthly' ? 'ماهانه' : g.date_granularity === 'quarterly' ? 'فصلی' : 'سالانه'})` : '';
        return `${fKey}${gran}`;
      }).join(' ← ')
    : 'کل گزارش (بدون گروه‌بندی)';

  const metricKey = Array.isArray(config.metric_fields) && config.metric_fields[0] ? config.metric_fields[0] : '';
  const metricText = config.metric_type === 'count' || !metricKey
    ? METRIC_LABEL_FA.count
    : `${METRIC_LABEL_FA[config.metric_type] || config.metric_type} فیلد ${metricKey}`;

  const outputs = (Array.isArray(config.output_modes) ? config.output_modes : ['table'])
    .map((m: string) => OUTPUT_MODE_LABEL_FA[m] || m)
    .join('، ');
  const schedule = config.schedule?.enabled
    ? `ارسال خودکار هر ${reportDigits(config.schedule.interval_value || 1)} ${config.schedule.interval_unit === 'hour' ? 'ساعت' : 'روز'} ساعت ${reportDigits(config.schedule.interval_at || '09:00')}`
    : 'بدون زمان‌بندی خودکار';

  return [
    `${OPERATION_LABEL_FA[operation] || 'گزارش'}: «${name}»`,
    `منبع داده: ماژول «${moduleLabel || moduleId}»`,
    filterLine,
    `گروه‌بندی و معیار: ${groupText} | ${metricText}`,
    `خروجی‌ها: ${outputs} | ${schedule}`,
  ];
};

export const AI_REPORT_TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'list_reports',
      description: 'فهرست گزارش‌های ذخیره‌شدهٔ قابل مشاهدهٔ کاربر در گزارش‌ساز سازمان. قبل از اجرای یک گزارش آماده، ویرایش یا کپی آن استفاده کن.',
      parameters: {
        type: 'object',
        properties: {
          moduleId: { type: 'string', description: 'فیلتر اختیاری بر اساس شناسه ماژول' },
          search: { type: 'string', description: 'جستجو در نام یا توضیح گزارش' },
          includeInactive: { type: 'boolean', description: 'آیا گزارش‌های غیرفعال هم بیایند؟' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_report_snapshots',
      description: 'فهرست سبک و صفحه‌بندی‌شدهٔ نسخه‌های آرشیو گزارش (نتایج ذخیره‌شدهٔ دستی یا دوره‌ای) با جستجوی واقعی در دیتابیس، فیلتر تاریخ و صفحه‌بندی پایدار بدون ارسال دادهٔ سنگین.',
      parameters: {
        type: 'object',
        properties: {
          reportId: { type: 'string', description: 'شناسه گزارش در گزارش‌ساز' },
          source: { type: 'string', enum: ['manual', 'scheduled'] },
          search: { type: 'string', description: 'جستجو در نام یا توضیحات نسخه در کل تاریخچهٔ گزارش' },
          fromDate: { type: 'string', description: 'فیلتر اختیاری از تاریخ ISO' },
          toDate: { type: 'string', description: 'فیلتر اختیاری تا تاریخ ISO' },
          cursorCapturedAt: { type: 'string', description: 'مکان‌نمای زمان صفحهٔ قبل برای صفحه‌بندی پایدار' },
          cursorId: { type: 'string', description: 'شناسهٔ آخرین ردیف صفحهٔ قبل برای صفحه‌بندی پایدار' },
          limit: { type: 'integer', description: 'حداکثر تعداد (پیش‌فرض ۱۰، حداکثر ۲۰)' },
        },
        required: ['reportId'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_report_snapshot',
      description: 'دریافت یک نسخهٔ مشخص از آرشیو گزارش و نمایش کارت جدول و نمودار آن در چت.',
      parameters: {
        type: 'object',
        properties: {
          snapshotId: { type: 'string', description: 'شناسه نسخهٔ ذخیره‌شده در آرشیو گزارش' },
        },
        required: ['snapshotId'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'compare_report_snapshots',
      description: 'مقایسهٔ دقیق سمت سرور بین ۲ تا ۴ نسخه از آرشیو یک گزارش و برگرداندن خلاصهٔ اختلاف‌ها و درصد تغییر بدون مصرف توکن اضافه.',
      parameters: {
        type: 'object',
        properties: {
          snapshotIds: {
            type: 'array',
            items: { type: 'string' },
            description: 'آرایهٔ ۲ تا ۴ شناسهٔ نسخهٔ ذخیره‌شده برای مقایسه',
          },
        },
        required: ['snapshotIds'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_report_definition',
      description: 'دریافت تعریف کامل یک گزارش ذخیره‌شده از گزارش‌ساز (فیلترها، گروه‌بندی، معیارها، نمودار، دسترسی و زمان‌بندی) پیش از ویرایش یا کپی.',
      parameters: {
        type: 'object',
        properties: {
          reportId: { type: 'string', description: 'شناسه گزارش در گزارش‌ساز' },
        },
        required: ['reportId'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_report_preview',
      description: 'اجرای واقعی گزارش و نمایش کارت جدول + نمودار تعاملی داخل چت. برای گزارش آماده reportId بده؛ برای گزارش فوری/لحظه‌ای از هر ماژول، moduleId را با groupBy و metricType بفرست تا فوری جدول و نمودار رسم شود.',
      parameters: {
        type: 'object',
        properties: {
          reportId: { type: 'string', description: 'شناسه گزارش ذخیره‌شده (در صورت اجرا از گزارش‌ساز)' },
          moduleId: { type: 'string', description: 'شناسه ماژول برای گزارش لحظه‌ای بدون ذخیره قبلی (مثلاً invoices, customers, tasks, projects)' },
          title: { type: 'string', description: 'عنوان فارسی خوانا برای کارت گزارش لحظه‌ای' },
          description: { type: 'string' },
          groupBy: { type: 'string', description: 'کلید فیلد گروه‌بندی (مثلاً status, customer_id, assignee_id, created_at, invoice_date)' },
          dateGranularity: { type: 'string', enum: ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'] },
          metricType: { type: 'string', enum: ['count', 'sum', 'avg'] },
          metricField: { type: 'string', description: 'فیلد عددی/مبلغی برای sum یا avg (مثلاً total_invoice_amount)' },
          sortDirection: { type: 'string', enum: ['asc', 'desc'] },
          defaultOutput: { type: 'string', enum: ['table', 'bar', 'line', 'pie'], description: 'حالت نمایش پیش‌فرض کارت در چت' },
          conditionsAll: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                field: { type: 'string' },
                operator: { type: 'string' },
                value: {},
              },
              required: ['field', 'operator'],
            },
          },
          conditionsAny: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                field: { type: 'string' },
                operator: { type: 'string' },
                value: {},
              },
              required: ['field', 'operator'],
            },
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'prepare_report_definition',
      description: 'آماده‌سازی کارت پیش‌نمایش و تأیید برای ایجاد، ویرایش یا کپی کردن یک گزارش دائمی در گزارش‌ساز. هیچ تغییری بدون تأیید کاربر ذخیره نمی‌شود.',
      parameters: {
        type: 'object',
        properties: {
          operation: { type: 'string', enum: ['create', 'update', 'duplicate'] },
          reportId: { type: 'string', description: 'در ویرایش: شناسه گزارش فعلی' },
          sourceReportId: { type: 'string', description: 'در کپی: شناسه گزارش مبدأ' },
          name: { type: 'string', description: 'نام فارسی گزارش' },
          description: { type: 'string' },
          module_id: { type: 'string', description: 'شناسه ماژول اصلی گزارش' },
          is_active: { type: 'boolean' },
          config: {
            type: 'object',
            description: 'تنظیمات کامل گزارش‌ساز شامل calculation_mode, secondary_module_ids, columns, conditions_all, conditions_any, group_bys, metric_type, metric_fields, output_modes, row_limit, show_in_members_dashboard, viewer_user_ids, viewer_role_ids, schedule',
          },
        },
        required: ['operation', 'name', 'module_id'],
        additionalProperties: false,
      },
    },
  },
] as const;

export const executeReportDefinitionOperation = async (
  supabaseUrl: string,
  serviceRoleKey: string,
  authContext: any,
  operationInput: PendingReportOperation | Record<string, any>,
) => {
  if (!canEditReportsPermission(authContext?.permissions)) {
    throw new Error('شما مجوز ایجاد یا ویرایش گزارش در گزارش‌ساز را ندارید.');
  }
  const op = String(operationInput?.operation || 'create') as 'create' | 'update' | 'duplicate';
  if (!['create', 'update', 'duplicate'].includes(op)) {
    throw new Error('نوع عملیات گزارش معتبر نیست.');
  }
  const moduleId = String(operationInput?.module_id || '').trim();
  if (!isAllowedReportModule(moduleId)) {
    throw new Error('ماژول انتخاب‌شده برای گزارش‌ساز مجاز نیست.');
  }
  const name = String(operationInput?.name || '').trim();
  if (!name) throw new Error('عنوان گزارش نمی‌تواند خالی باشد.');

  const config = normalizeReportDefinitionConfigPayload(operationInput?.config, String(operationInput?.module_label || ''));
  const nowIso = new Date().toISOString();

  if (op === 'update') {
    const reportId = normalizeId(operationInput?.reportId);
    if (!isUuid(reportId)) throw new Error('شناسه گزارش برای ویرایش معتبر نیست.');
    const existingRows = await sharedRestSelect(supabaseUrl, serviceRoleKey, 'report_definitions', {
      id: `eq.${reportId}`,
      org_id: `eq.${authContext.orgId}`,
      select: 'id,org_id,name,module_id,config,created_by',
      limit: 1,
    });
    const existing = existingRows[0];
    if (!existing || !isReportVisibleToActor(existing, authContext)) {
      throw new Error('گزارش موردنظر پیدا نشد یا دسترسی ویرایش آن را ندارید.');
    }
    const patchRes = await fetch(
      `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/report_definitions?id=eq.${reportId}&org_id=eq.${authContext.orgId}`,
      {
        method: 'PATCH',
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({
          name,
          description: operationInput?.description ?? null,
          module_id: moduleId,
          report_type: config.calculation_mode || 'standard',
          config,
          is_active: operationInput?.is_active !== false,
          updated_by: authContext.userId,
          updated_at: nowIso,
        }),
      },
    );
    const updatedRows = await patchRes.json().catch(() => []);
    if (!patchRes.ok || !Array.isArray(updatedRows) || !updatedRows[0]?.id) {
      throw new Error('به‌روزرسانی گزارش در گزارش‌ساز ناموفق بود.');
    }
    return { operation: op, record: updatedRows[0] };
  }

  const insertRes = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/rest/v1/report_definitions`, {
    method: 'POST',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify([
      {
        org_id: authContext.orgId,
        name,
        description: operationInput?.description ?? null,
        module_id: moduleId,
        report_type: config.calculation_mode || 'standard',
        config,
        is_active: operationInput?.is_active !== false,
        created_by: authContext.userId,
        updated_by: authContext.userId,
      },
    ]),
  });
  const createdRows = await insertRes.json().catch(() => []);
  if (!insertRes.ok || !Array.isArray(createdRows) || !createdRows[0]?.id) {
    throw new Error('ثبت گزارش جدید در گزارش‌ساز ناموفق بود.');
  }
  return { operation: op, record: createdRows[0] };
};

export const createReportToolRuntime = (ctx: {
  supabaseUrl: string;
  serviceRoleKey: string;
  supabaseAnonKey?: string;
  authContext: any;
  authorizationHeader?: string;
  grounding: any;
  selectedAgents: string[];
  accessModules: AgentDataModule[];
  readPermittedModuleRows: (moduleId: string, columns: string[], limit?: number, dbFilters?: AgentDataFilter[]) => Promise<any[]>;
}) => {
  if (ctx.grounding?.freeChatMode || !Array.isArray(ctx.selectedAgents) || ctx.selectedAgents.length === 0) {
    return null;
  }
  const hasRunnableSelectedAgent = ctx.selectedAgents.some((key) => {
    const state = ctx.grounding?.agentStates?.[key];
    return !state || (state.canUse && state.canView && state.canChat);
  });
  if (!hasRunnableSelectedAgent) {
    return null;
  }

  const canViewReports = canViewReportsPermission(ctx.authContext?.permissions);
  const canEditReports = canEditReportsPermission(ctx.authContext?.permissions)
    && (ctx.grounding?.planContext ? isPlanFeatureEnabled(ctx.grounding.planContext, 'advanced_reports') !== false : true);
  const orgCurrencyLabel = String(ctx.grounding?.companySettings?.currency_label || 'تومان').trim() || 'تومان';
  const moduleById = new Map<string, AgentDataModule>(
    (ctx.accessModules || []).map((m) => [m.id, m]),
  );

  const reportCards: AiReportCardPayload[] = [];
  const pendingOperations: PendingReportOperation[] = [];

  const canUseReportModule = (moduleId: string) =>
    isAllowedReportModule(moduleId)
    && canViewModuleWithPlan(ctx.grounding?.planContext, ctx.authContext?.permissions, moduleId);

  const resolveRelationLabelMap = async (moduleId: string, fieldKey: string, ids: string[]): Promise<Map<string, string>> => {
    const map = new Map<string, string>();
    const uniqueIds = Array.from(new Set(ids.filter(isUuid))).slice(0, 60);
    if (!uniqueIds.length) return map;
    const fieldMeta = resolveFieldFieldMeta(moduleId, fieldKey, moduleById.get(moduleId));
    const dynCat = String(fieldMeta?.dynamicOptionsCategory || '').trim();
    if (dynCat) {
      const dynRows = await sharedRestSelect(ctx.supabaseUrl, ctx.serviceRoleKey, 'dynamic_options', {
        org_id: `eq.${ctx.authContext.orgId}`,
        category: `eq.${dynCat}`,
        is_active: 'eq.true',
        select: 'label,value',
        limit: 200,
      }).catch(() => []);
      dynRows.forEach((d: any) => {
        if (d?.value != null) map.set(String(d.value), String(d.label || d.value));
      });
    }
    const targetModule = String(fieldMeta?.relationConfig?.targetModule || (fieldMeta?.type === 'user' ? 'profiles' : '')).trim();
    const targetInfo = RELATION_TARGET_TABLES[targetModule];
    if (targetInfo) {
      const rows = await sharedRestSelect(ctx.supabaseUrl, ctx.serviceRoleKey, targetInfo.table, {
        ...(targetModule !== 'profiles' ? { org_id: `eq.${ctx.authContext.orgId}` } : { org_id: `eq.${ctx.authContext.orgId}` }),
        id: `in.(${uniqueIds.join(',')})`,
        select: `id,${targetInfo.labelCol}`,
        limit: uniqueIds.length,
      }).catch(() => []);
      rows.forEach((r: any) => {
        const label = String(r.full_name || r.business_name || r.name || r.title || r.system_code || r.email || '').trim();
        if (r?.id && label) map.set(String(r.id), label);
      });
    }
    return map;
  };

  const canViewArchive = canViewReports && ctx.authContext?.permissions?.__reports?.fields?.archive_view !== false;

  const runtimeTools = (AI_REPORT_TOOL_DEFS as unknown as any[]).filter((toolDef) => {
    const toolName = toolDef?.function?.name;
    if (toolName === 'prepare_report_definition') return canEditReports;
    if (toolName === 'list_reports' || toolName === 'get_report_definition') return canViewReports;
    if (toolName === 'list_report_snapshots' || toolName === 'get_report_snapshot' || toolName === 'compare_report_snapshots') {
      return canViewArchive;
    }
    return true;
  });

  return {
    tools: runtimeTools,
    reportCards,
    pendingOperations,
    execute: async (name: string, args: any) => {
      if (name === 'list_reports') {
        if (!canViewReports) {
          return { success: false, message: 'کاربر مجوز مشاهده صفحه گزارش‌ها را ندارد.' };
        }
        const rows = await sharedRestSelect(ctx.supabaseUrl, ctx.serviceRoleKey, 'report_definitions', {
          org_id: `eq.${ctx.authContext.orgId}`,
          ...(args?.includeInactive === true ? {} : { is_active: 'eq.true' }),
          ...(args?.moduleId ? { module_id: `eq.${String(args.moduleId).trim()}` } : {}),
          select: 'id,org_id,name,description,module_id,report_type,config,is_active,created_by,created_at,updated_at',
          order: 'updated_at.desc',
          limit: 60,
        });
        const searchTerm = String(args?.search || '').trim().toLowerCase();
        const visible = rows
          .filter((r: any) => isReportVisibleToActor(r, ctx.authContext))
          .filter((r: any) => !searchTerm || `${r.name || ''} ${r.description || ''}`.toLowerCase().includes(searchTerm))
          .slice(0, 30);
        return {
          success: true,
          canCreateOrEdit: canEditReports,
          total: visible.length,
          reports: visible.map((r: any) => ({
            id: r.id,
            name: r.name,
            description: r.description || null,
            module_id: r.module_id,
            module_label: moduleById.get(r.module_id)?.label || r.module_id,
            calculation_mode: r.config?.calculation_mode || 'normal',
            metric_type: r.config?.metric_type || 'count',
            output_modes: Array.isArray(r.config?.output_modes) ? r.config.output_modes : ['table'],
            has_schedule: r.config?.schedule?.enabled === true,
            has_archive_schedule: r.config?.archive_schedule?.enabled === true,
            is_active: r.is_active !== false,
            created_at: r.created_at,
            updated_at: r.updated_at,
          })),
        };
      }

      if (name === 'list_report_snapshots') {
        if (!canViewArchive) {
          return { success: false, message: 'کاربر مجوز مشاهده آرشیو گزارش‌ها را ندارد.' };
        }
        const reportId = normalizeId(args?.reportId);
        if (!isUuid(reportId)) throw new Error('شناسه گزارش معتبر نیست.');
        const reportRows = await sharedRestSelect(ctx.supabaseUrl, ctx.serviceRoleKey, 'report_definitions', {
          id: `eq.${reportId}`,
          org_id: `eq.${ctx.authContext.orgId}`,
          select: 'id,org_id,name,config,created_by',
          limit: 1,
        });
        const report = reportRows[0];
        if (!report || !isReportVisibleToActor(report, ctx.authContext)) {
          return { success: false, message: 'گزارش موردنظر پیدا نشد یا مجوز مشاهده آن را ندارید.' };
        }
        const limit = Math.max(1, Math.min(20, Number(args?.limit || 10)));
        const rawSearch = String(args?.search || '').trim();
        const safeSearch = rawSearch ? rawSearch.replace(/[%_*,()]/g, ' ').replace(/\s+/g, ' ').trim() : '';
        const cursorCapturedAt = String(args?.cursorCapturedAt || '').trim();
        const cursorId = normalizeId(args?.cursorId);
        const hasCursor = Boolean(cursorCapturedAt && isUuid(cursorId) && !Number.isNaN(new Date(cursorCapturedAt).getTime()));
        const fromDateRaw = String(args?.fromDate || '').trim();
        const toDateRaw = String(args?.toDate || '').trim();
        const validFromDate = fromDateRaw && !Number.isNaN(new Date(fromDateRaw).getTime()) ? new Date(fromDateRaw).toISOString() : null;
        const validToDate = toDateRaw && !Number.isNaN(new Date(toDateRaw).getTime()) ? new Date(toDateRaw).toISOString() : null;

        const queryParams: Record<string, string | number> = {
          org_id: `eq.${ctx.authContext.orgId}`,
          report_id: `eq.${reportId}`,
          ...(args?.source === 'manual' || args?.source === 'scheduled' ? { source: `eq.${args.source}` } : {}),
          select: 'id,name,description,source,row_count,config_fingerprint,captured_at,expires_at,created_at',
          order: 'captured_at.desc,id.desc',
          limit: limit + 1,
        };
        if (validFromDate && validToDate) {
          queryParams.and = `(captured_at.gte.${validFromDate},captured_at.lte.${validToDate})`;
        } else if (validFromDate) {
          queryParams.captured_at = `gte.${validFromDate}`;
        } else if (validToDate) {
          queryParams.captured_at = `lte.${validToDate}`;
        }

        const searchClause = safeSearch ? `or(name.ilike.*${safeSearch}*,description.ilike.*${safeSearch}*)` : '';
        const cursorClause = hasCursor
          ? `or(captured_at.lt.${new Date(cursorCapturedAt).toISOString()},and(captured_at.eq.${new Date(cursorCapturedAt).toISOString()},id.lt.${cursorId}))`
          : '';
        const extraAndParts = [searchClause, cursorClause].filter(Boolean);
        if (validFromDate && validToDate && extraAndParts.length > 0) {
          queryParams.and = `(captured_at.gte.${validFromDate},captured_at.lte.${validToDate},${extraAndParts.join(',')})`;
        } else if (extraAndParts.length === 2) {
          queryParams.and = `(${extraAndParts.join(',')})`;
        } else if (searchClause) {
          queryParams.or = `(name.ilike.*${safeSearch}*,description.ilike.*${safeSearch}*)`;
        } else if (cursorClause) {
          queryParams.or = `(captured_at.lt.${new Date(cursorCapturedAt).toISOString()},and(captured_at.eq.${new Date(cursorCapturedAt).toISOString()},id.lt.${cursorId}))`;
        }

        const snapRows = await sharedRestSelect(ctx.supabaseUrl, ctx.serviceRoleKey, 'report_result_snapshots', queryParams).catch(() => []);
        const hasMore = snapRows.length > limit;
        const pageRows = hasMore ? snapRows.slice(0, limit) : snapRows;
        const last = pageRows[pageRows.length - 1];
        return {
          success: true,
          report_name: report.name,
          total: pageRows.length,
          has_more: hasMore,
          next_cursor: hasMore && last ? { cursorCapturedAt: last.captured_at, cursorId: last.id } : null,
          snapshots: pageRows.map((s: any) => ({
            id: s.id,
            name: s.name,
            description: s.description || null,
            source: s.source,
            row_count: Number(s.row_count || 0),
            captured_at: s.captured_at,
            expires_at: s.expires_at || null,
          })),
        };
      }

      if (name === 'get_report_snapshot') {
        if (!canViewArchive) {
          return { success: false, message: 'کاربر مجوز مشاهده آرشیو گزارش‌ها را ندارد.' };
        }
        const snapshotId = normalizeId(args?.snapshotId);
        if (!isUuid(snapshotId)) throw new Error('شناسه نسخهٔ آرشیو معتبر نیست.');
        const rows = await sharedRestSelect(ctx.supabaseUrl, ctx.serviceRoleKey, 'report_result_snapshots', {
          id: `eq.${snapshotId}`,
          org_id: `eq.${ctx.authContext.orgId}`,
          select: 'id,org_id,report_id,name,description,source,config_fingerprint,row_count,summary_payload,captured_at,expires_at',
          limit: 1,
        }).catch(() => []);
        const snap = rows[0];
        if (!snap) return { success: false, message: 'نسخهٔ آرشیو پیدا نشد.' };
        const reportRows = await sharedRestSelect(ctx.supabaseUrl, ctx.serviceRoleKey, 'report_definitions', {
          id: `eq.${snap.report_id}`,
          org_id: `eq.${ctx.authContext.orgId}`,
          select: 'id,org_id,name,module_id,config,created_by',
          limit: 1,
        });
        const report = reportRows[0];
        if (!report || !isReportVisibleToActor(report, ctx.authContext)) {
          return { success: false, message: 'مجوز مشاهده این گزارش را ندارید.' };
        }
        const p = snap.summary_payload && typeof snap.summary_payload === 'object' ? snap.summary_payload : {};
        const groups = Array.isArray(p.groups) ? p.groups : [];
        const card: AiReportCardPayload = {
          id: `snapshot-${snap.id}`,
          reportId: snap.report_id,
          isInstant: false,
          canSaveToBuilder: false,
          name: `${snap.name} (آرشیو)`,
          description: snap.description || null,
          moduleId: String(p.module_id || report.module_id || ''),
          moduleLabel: moduleById.get(String(p.module_id || report.module_id || ''))?.label || String(report.module_id || ''),
          mode: p.calculation_mode || 'normal',
          metricType: p.metric_type || 'count',
          metricLabel: String(p.active_metric_label || 'تعداد'),
          metricFieldType: String(p.active_metric_field_type || 'number'),
          defaultMode: (Array.isArray(p.output_modes) && p.output_modes.find((m: string) => m !== 'table')) || 'table',
          outputModes: Array.isArray(p.output_modes) && p.output_modes.length > 0 ? p.output_modes : ['table', 'bar'],
          totalRowCount: Number(p.total_row_count ?? snap.row_count ?? 0),
          summaryStats: Array.isArray(p.metric_cards)
            ? p.metric_cards.slice(0, 4).map((c: any) => ({
                label: String(c.label || ''),
                value: reportDigits(formatReportMetricValue(Number(c.value || 0), String(c.fieldType || 'number'), '')),
              }))
            : undefined,
          rows: groups.slice(0, 30).map((g: any) => ({
            key: String(g.key || g.label || ''),
            label: String(g.label || '-'),
            value: Number(g.value || 0),
            count: Number(g.row_count || 0),
            tone: g.tone,
          })),
          generatedAt: String(snap.captured_at || new Date().toISOString()),
        };
        reportCards.push(card);
        return {
          success: true,
          cardId: card.id,
          snapshot: {
            name: snap.name,
            source: snap.source,
            captured_at: snap.captured_at,
            total_row_count: card.totalRowCount,
            total_metric_value: Number(p.total_metric_value || 0),
            top_groups: card.rows.slice(0, 10).map((r) => ({ label: r.label, value: r.value, count: r.count })),
          },
        };
      }

      if (name === 'compare_report_snapshots') {
        if (!canViewArchive) {
          return { success: false, message: 'کاربر مجوز مشاهده آرشیو گزارش‌ها را ندارد.' };
        }
        const ids = Array.isArray(args?.snapshotIds)
          ? Array.from(new Set(args.snapshotIds.map((id: any) => normalizeId(id)).filter(isUuid))).slice(0, 4)
          : [];
        if (ids.length < 2) {
          return { success: false, message: 'برای مقایسه حداقل ۲ شناسهٔ معتبر لازم است.' };
        }
        const rows = await sharedRestSelect(ctx.supabaseUrl, ctx.serviceRoleKey, 'report_result_snapshots', {
          org_id: `eq.${ctx.authContext.orgId}`,
          id: `in.(${ids.join(',')})`,
          select: 'id,report_id,name,source,config_fingerprint,row_count,summary_payload,captured_at',
          limit: 4,
        }).catch(() => []);
        if (rows.length < 2) {
          return { success: false, message: 'حداقل ۲ نسخهٔ معتبر برای مقایسه پیدا نشد.' };
        }
        const uniqueReportIds = Array.from(new Set(rows.map((r: any) => String(r.report_id))));
        const repRows = await sharedRestSelect(ctx.supabaseUrl, ctx.serviceRoleKey, 'report_definitions', {
          org_id: `eq.${ctx.authContext.orgId}`,
          id: `in.(${uniqueReportIds.join(',')})`,
          select: 'id,org_id,name,config,created_by',
          limit: uniqueReportIds.length,
        });
        const repMap = new Map(repRows.map((r: any) => [String(r.id), r]));
        if (rows.some((s: any) => {
          const rep = repMap.get(String(s.report_id));
          return !rep || !isReportVisibleToActor(rep, ctx.authContext);
        })) {
          return { success: false, message: 'مجوز مشاهده یک یا چند گزارش انتخاب‌شده را ندارید.' };
        }
        const ordered = ids.map((id) => rows.find((r: any) => r.id === id)).filter(Boolean);
        const fingerprints = new Set(ordered.map((r: any) => String(r.config_fingerprint || '')).filter(Boolean));
        const groupMap = new Map<string, { label: string; values: Record<string, number | null> }>();
        ordered.forEach((snap: any) => {
          const groups = Array.isArray(snap?.summary_payload?.groups) ? snap.summary_payload.groups : [];
          groups.forEach((g: any) => {
            const key = String(g?.key || g?.label || '');
            if (!key) return;
            if (!groupMap.has(key)) groupMap.set(key, { label: String(g?.label || key), values: {} });
            groupMap.get(key)!.values[snap.id] = Number(g?.value ?? 0);
          });
        });
        const first = ordered[0];
        const last = ordered[ordered.length - 1];
        const firstTotal = Number(first?.summary_payload?.total_metric_value || 0);
        const lastTotal = Number(last?.summary_payload?.total_metric_value || 0);
        const totalDelta = Number((lastTotal - firstTotal).toFixed(2));
        const totalDeltaPct = firstTotal !== 0 ? Number(((totalDelta / Math.abs(firstTotal)) * 100).toFixed(2)) : null;
        const topChanges = Array.from(groupMap.entries())
          .map(([key, g]) => {
            const v1 = g.values[first.id] ?? null;
            const v2 = g.values[last.id] ?? null;
            const delta = v1 !== null && v2 !== null ? Number((v2 - v1).toFixed(2)) : null;
            return { key, label: g.label, first_value: v1, last_value: v2, delta };
          })
          .sort((a, b) => Math.abs(Number(b.delta || 0)) - Math.abs(Number(a.delta || 0)))
          .slice(0, 12);

        return {
          success: true,
          structure_mismatch: fingerprints.size > 1,
          versions: ordered.map((s: any) => ({
            id: s.id,
            name: s.name,
            source: s.source,
            captured_at: s.captured_at,
            row_count: Number(s.row_count || 0),
            total_metric_value: Number(s?.summary_payload?.total_metric_value || 0),
          })),
          total_delta: totalDelta,
          total_delta_percent: totalDeltaPct,
          top_group_changes: topChanges,
        };
      }

      if (name === 'get_report_definition') {
        if (!canViewReports) {
          return { success: false, message: 'کاربر مجوز مشاهده گزارش‌ها را ندارد.' };
        }
        const reportId = normalizeId(args?.reportId);
        if (!isUuid(reportId)) throw new Error('شناسه گزارش معتبر نیست.');
        const rows = await sharedRestSelect(ctx.supabaseUrl, ctx.serviceRoleKey, 'report_definitions', {
          id: `eq.${reportId}`,
          org_id: `eq.${ctx.authContext.orgId}`,
          select: 'id,org_id,name,description,module_id,report_type,config,is_active,created_by,updated_at',
          limit: 1,
        });
        const report = rows[0];
        if (!report || !isReportVisibleToActor(report, ctx.authContext)) {
          return { success: false, message: 'گزارش موردنظر پیدا نشد یا مجوز مشاهده آن را ندارید.' };
        }
        return {
          success: true,
          canCreateOrEdit: canEditReports,
          report: {
            id: report.id,
            name: report.name,
            description: report.description || null,
            module_id: report.module_id,
            module_label: moduleById.get(report.module_id)?.label || report.module_id,
            report_type: report.report_type || 'standard',
            is_active: report.is_active !== false,
            config: normalizeReportDefinitionConfigPayload(report.config),
          },
        };
      }

      if (name === 'run_report_preview') {
        const reportId = normalizeId(args?.reportId);
        if (reportId) {
          if (!canViewReports) {
            return { success: false, message: 'کاربر مجوز مشاهده گزارش‌های ذخیره‌شده را ندارد.' };
          }
          if (!isUuid(reportId)) throw new Error('شناسه گزارش معتبر نیست.');
          const rows = await sharedRestSelect(ctx.supabaseUrl, ctx.serviceRoleKey, 'report_definitions', {
            id: `eq.${reportId}`,
            org_id: `eq.${ctx.authContext.orgId}`,
            select: 'id,org_id,name,description,module_id,report_type,config,is_active,created_by',
            limit: 1,
          });
          const report = rows[0];
          if (!report || !isReportVisibleToActor(report, ctx.authContext)) {
            return { success: false, message: 'گزارش پیدا نشد یا مجوز مشاهده آن را ندارید.' };
          }
          const hasUserBearer = Boolean(ctx.authorizationHeader && !ctx.authorizationHeader.includes(ctx.serviceRoleKey));
          const runtimeRes = await fetch(`${ctx.supabaseUrl.replace(/\/+$/, '')}/functions/v1/report-runtime`, {
            method: 'POST',
            headers: hasUserBearer
              ? {
                  apikey: ctx.supabaseAnonKey || ctx.serviceRoleKey,
                  authorization: ctx.authorizationHeader!,
                  'content-type': 'application/json',
                }
              : {
                  apikey: ctx.serviceRoleKey,
                  authorization: `Bearer ${ctx.serviceRoleKey}`,
                  'content-type': 'application/json',
                  'x-report-runtime-internal': '1',
                },
            body: JSON.stringify({ reportId: report.id }),
            signal: AbortSignal.timeout(25000),
          });
          const runtime = await runtimeRes.json().catch(() => null);
          if (!runtimeRes.ok || !Array.isArray(runtime?.groups)) {
            return {
              success: false,
              message: String(runtime?.message || runtime?.error || 'اجرای گزارش از موتور گزارش‌ساز ناموفق بود.'),
            };
          }
          const config = normalizeReportDefinitionConfigPayload(report.config);
          const groups = runtime.groups as any[];
          const calcMode = (runtime.mode || config.calculation_mode || 'normal') as 'normal' | 'difference' | 'percentage';
          const firstMetricKey = Array.isArray(config.metric_fields) && config.metric_fields[0] ? config.metric_fields[0] : '';
          const metricMeta = firstMetricKey ? resolveFieldFieldMeta(report.module_id, firstMetricKey, moduleById.get(report.module_id)) : null;
          const metricFieldType = calcMode === 'percentage' ? 'percentage' : (metricMeta?.type || 'number');
          const metricLabel = calcMode === 'difference'
            ? 'خالص تفاضل'
            : calcMode === 'percentage'
              ? 'نرخ درصد'
              : config.metric_type === 'count' || !firstMetricKey
                ? 'تعداد رکوردها'
                : String(metricMeta?.label || firstMetricKey);

          const mappedRows: AiReportCardRow[] = groups.slice(0, 60).map((g: any, idx: number) => {
            const rawLabel = String(g?.label || '').trim();
            const safeLabel = rawLabel && !isReportRecordId(rawLabel) ? reportDigits(rawLabel) : `گروه ${reportDigits(idx + 1)}`;
            const val = calcMode === 'difference'
              ? Number(g?.increase || 0) - Number(g?.decrease || 0)
              : calcMode === 'percentage'
                ? (Number(g?.total || 0) > 0 ? (Number(g?.target || 0) / Number(g?.total || 0)) * 100 : 0)
                : Number(Object.values(g?.metrics || {})[0] ?? g?.row_count ?? 0);
            return {
              key: String(g?.key || idx),
              label: safeLabel,
              value: Number.isFinite(val) ? val : 0,
              count: Number(g?.row_count || 0),
              ...(calcMode === 'difference' ? { increase: Number(g?.increase || 0), decrease: Number(g?.decrease || 0), tone: val < 0 ? 'decrease' as const : 'increase' as const } : {}),
              ...(calcMode === 'percentage' ? { target: Number(g?.target || 0), total: Number(g?.total || 0) } : {}),
            };
          });
          const outputModes = (config.output_modes || ['table']) as ReportOutputMode[];
          const defaultMode = (outputModes.find((m) => m !== 'table') || outputModes[0] || 'table') as ReportOutputMode;
          const totalRows = groups.reduce((acc, g) => acc + Number(g?.row_count || 0), 0);
          const totalValue = mappedRows.reduce((acc, r) => acc + Number(r.value || 0), 0);
          const card: AiReportCardPayload = {
            id: `report-card-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            reportId: report.id,
            isInstant: false,
            canSaveToBuilder: false,
            name: String(report.name || 'گزارش'),
            description: report.description || null,
            moduleId: report.module_id,
            moduleLabel: moduleById.get(report.module_id)?.label || report.module_id,
            mode: calcMode,
            metricType: (config.metric_type || 'count') as any,
            metricLabel,
            metricFieldType,
            defaultMode,
            outputModes,
            totalRowCount: totalRows,
            summaryStats: [
              { label: 'تعداد گروه‌ها', value: reportDigits(groups.length) },
              { label: 'کل رکوردها', value: reportDigits(totalRows) },
              ...(calcMode === 'normal' ? [{ label: `جمع ${metricLabel}`, value: formatReportMetricValue(totalValue, metricFieldType, orgCurrencyLabel) }] : []),
            ],
            rows: mappedRows,
            draftDefinition: null,
            generatedAt: String(runtime.generated_at || new Date().toISOString()),
          };
          reportCards.push(card);
          return {
            success: true,
            renderedInChat: true,
            reportId: report.id,
            name: card.name,
            totalGroups: groups.length,
            totalRowCount: totalRows,
            topBuckets: mappedRows.slice(0, 12).map((r) => ({ label: r.label, value: r.value, count: r.count })),
          };
        }

        // Mode B: Instant / Ad-hoc analytical report directly from permitted org records
        const moduleId = String(args?.moduleId || '').trim();
        if (!canUseReportModule(moduleId)) {
          return { success: false, message: 'ماژول انتخاب‌شده در دسترس نیست یا مجوز مشاهده آن را ندارید.' };
        }
        const moduleMeta = moduleById.get(moduleId);
        const groupBy = String(args?.groupBy || '').trim();
        const metricType = (['sum', 'avg'].includes(String(args?.metricType || '')) ? String(args.metricType) : 'count') as 'count' | 'sum' | 'avg';
        const metricField = metricType === 'count' ? '' : String(args?.metricField || '').trim();
        const condAll = Array.isArray(args?.conditionsAll) ? args.conditionsAll : [];
        const condAny = Array.isArray(args?.conditionsAny) ? args.conditionsAny : [];

        const selectCols = Array.from(new Set([
          'id',
          'created_at',
          'updated_at',
          ...(groupBy && SAFE_COL_REGEX.test(groupBy) ? [groupBy] : []),
          ...(metricField && SAFE_COL_REGEX.test(metricField) ? [metricField] : []),
          ...condAll.map((c: any) => String(c?.field || '')).filter((f: string) => SAFE_COL_REGEX.test(f)),
          ...condAny.map((c: any) => String(c?.field || '')).filter((f: string) => SAFE_COL_REGEX.test(f)),
        ]));

        const allowedFieldKeys = new Set((moduleMeta?.fields || []).map((f) => f.key));
        const dbFilters = buildDbFiltersFromConditions(condAll, allowedFieldKeys);
        const rawRows = await ctx.readPermittedModuleRows(moduleId, selectCols, 300, dbFilters);
        const filtered = rawRows.filter((row: any) =>
          condAll.every((c: any) => evaluateAdhocCondition(row, c))
          && (!condAny.length || condAny.some((c: any) => evaluateAdhocCondition(row, c))),
        );

        const groupFieldMeta = groupBy ? resolveFieldFieldMeta(moduleId, groupBy, moduleMeta) : null;
        const metricMeta = metricField ? resolveFieldFieldMeta(moduleId, metricField, moduleMeta) : null;
        const rawIdsToResolve = groupBy
          ? filtered.map((r: any) => String(r?.[groupBy] || '').trim()).filter(isUuid)
          : [];
        const resolvedLabels = groupBy ? await resolveRelationLabelMap(moduleId, groupBy, rawIdsToResolve) : new Map<string, string>();
        const isDateField = groupFieldMeta?.type === 'date' || groupFieldMeta?.type === 'datetime';
        const dateGranularity = args?.dateGranularity || (isDateField ? 'monthly' : undefined);

        const bucketMap = new Map<string, { key: string; label: string; sum: number; count: number }>();
        filtered.forEach((row: any) => {
          let bKey = '__total__';
          let bLabel = 'کل رکوردها';
          if (groupBy) {
            const rawVal = row?.[groupBy];
            if (dateGranularity && isDateField) {
              const bucket = jalaliBucketFromDate(rawVal, dateGranularity);
              bKey = bucket?.key || '__empty__';
              bLabel = bucket?.label || 'بدون تاریخ';
            } else {
              const textVal = rawVal === null || rawVal === undefined ? '' : String(rawVal).trim();
              if (!textVal) {
                bKey = '__empty__';
                bLabel = 'تعیین‌نشده';
              } else {
                bKey = textVal;
                const staticLabel = getWorkflowStaticValueLabel(groupBy, textVal, moduleId);
                const lookedUp = resolvedLabels.get(textVal);
                const formatted = formatReportFieldValue(
                  groupFieldMeta || undefined,
                  rawVal,
                  (v) => resolvedLabels.get(String(v || '')) || getWorkflowStaticValueLabel(groupBy, v, moduleId),
                  orgCurrencyLabel,
                );
                bLabel = lookedUp || staticLabel || (formatted && formatted !== '—' && !isReportRecordId(formatted) ? formatted : 'مورد ثبت‌شده');
              }
            }
          }
          const existing = bucketMap.get(bKey) || { key: bKey, label: bLabel, sum: 0, count: 0 };
          const num = metricType === 'count' || !metricField ? 1 : Number(row?.[metricField] || 0);
          existing.count += 1;
          if (Number.isFinite(num)) existing.sum += num;
          bucketMap.set(bKey, existing);
        });

        const sortDir = args?.sortDirection === 'asc' ? 1 : -1;
        const rowsList: AiReportCardRow[] = Array.from(bucketMap.values())
          .map((b) => ({
            key: b.key,
            label: b.label,
            value: metricType === 'avg' ? (b.count > 0 ? b.sum / b.count : 0) : metricType === 'count' ? b.count : b.sum,
            count: b.count,
          }))
          .sort((a, b) => (a.value - b.value) * sortDir)
          .slice(0, 60);

        const defaultOutput = (['table', 'bar', 'line', 'pie'].includes(String(args?.defaultOutput || ''))
          ? String(args.defaultOutput)
          : rowsList.length > 1
            ? (isDateField ? 'line' : 'bar')
            : 'table') as ReportOutputMode;
        const outputModes: ReportOutputMode[] = Array.from(new Set(['table', defaultOutput, 'bar', ...(rowsList.length >= 2 ? ['line', 'pie'] : [])])) as ReportOutputMode[];
        const metricLabel = metricType === 'count' || !metricField
          ? 'تعداد رکوردها'
          : `${METRIC_LABEL_FA[metricType]} ${metricMeta?.label || metricField}`;
        const metricFieldType = metricType === 'count' ? 'number' : String(metricMeta?.type || 'number');
        const reportName = String(args?.title || `گزارش فوری ${moduleMeta?.label || moduleId}`).trim();
        const totalMetricValue = rowsList.reduce((acc, r) => acc + Number(r.value || 0), 0);

        const draftConfig = normalizeReportDefinitionConfigPayload({
          calculation_mode: 'normal',
          group_bys: groupBy ? [{ field: groupBy, direction: sortDir > 0 ? 'asc' : 'desc', ...(dateGranularity ? { date_granularity: dateGranularity } : {}) }] : [],
          metric_type: metricType,
          metric_fields: metricField ? [metricField] : [],
          conditions_all: condAll,
          conditions_any: condAny,
          output_modes: outputModes,
          chart_dimension_field: groupBy || null,
        }, moduleMeta?.label || moduleId);

        const card: AiReportCardPayload = {
          id: `instant-report-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          reportId: null,
          isInstant: true,
          canSaveToBuilder: canEditReports,
          name: reportName,
          description: args?.description || null,
          moduleId,
          moduleLabel: moduleMeta?.label || moduleId,
          mode: 'normal',
          metricType,
          metricLabel,
          metricFieldType,
          defaultMode: defaultOutput,
          outputModes,
          totalRowCount: filtered.length,
          summaryStats: [
            { label: 'رکوردهای بررسی‌شده', value: reportDigits(filtered.length) },
            { label: 'تعداد گروه‌ها', value: reportDigits(rowsList.length) },
            ...(metricType !== 'avg' ? [{ label: `جمع ${metricLabel}`, value: formatReportMetricValue(totalMetricValue, metricFieldType, orgCurrencyLabel) }] : []),
          ],
          rows: rowsList,
          draftDefinition: {
            name: reportName,
            description: args?.description || null,
            module_id: moduleId,
            report_type: 'standard',
            config: draftConfig,
          },
          generatedAt: new Date().toISOString(),
        };
        reportCards.push(card);

        return {
          success: true,
          isInstant: true,
          renderedInChat: true,
          name: card.name,
          totalMatchedRows: filtered.length,
          totalGroups: rowsList.length,
          topBuckets: rowsList.slice(0, 12).map((r) => ({ label: r.label, value: r.value, count: r.count })),
        };
      }

      if (name === 'prepare_report_definition') {
        if (!canEditReports) {
          return { readyForApproval: false, message: 'کاربر مجوز ایجاد یا ویرایش گزارش در گزارش‌ساز را ندارد.' };
        }
        const op = String(args?.operation || 'create') as 'create' | 'update' | 'duplicate';
        const moduleId = String(args?.module_id || '').trim();
        if (!canUseReportModule(moduleId)) {
          return { readyForApproval: false, message: 'ماژول انتخاب‌شده برای ساخت گزارش مجاز نیست.' };
        }
        let sourceConfig: Record<string, any> = {};
        let targetReportId: string | null = null;
        let sourceReportId: string | null = null;
        if (op === 'update' || op === 'duplicate') {
          const refId = normalizeId(op === 'update' ? args?.reportId : (args?.sourceReportId || args?.reportId));
          if (!isUuid(refId)) {
            return { readyForApproval: false, message: 'شناسه گزارش مبدأ معتبر نیست.' };
          }
          const rows = await sharedRestSelect(ctx.supabaseUrl, ctx.serviceRoleKey, 'report_definitions', {
            id: `eq.${refId}`,
            org_id: `eq.${ctx.authContext.orgId}`,
            select: 'id,org_id,name,description,module_id,config,created_by',
            limit: 1,
          });
          const src = rows[0];
          if (!src || !isReportVisibleToActor(src, ctx.authContext)) {
            return { readyForApproval: false, message: 'گزارش مبدأ پیدا نشد یا دسترسی مشاهده آن را ندارید.' };
          }
          sourceConfig = src.config && typeof src.config === 'object' ? src.config : {};
          if (op === 'update') targetReportId = src.id;
          else sourceReportId = src.id;
        }
        const moduleLabel = moduleById.get(moduleId)?.label || moduleId;
        const mergedConfig = normalizeReportDefinitionConfigPayload({
          ...sourceConfig,
          ...(args?.config && typeof args.config === 'object' ? args.config : {}),
        }, moduleLabel);
        const title = String(args?.name || '').trim();
        if (!title) return { readyForApproval: false, message: 'عنوان گزارش را مشخص کنید.' };
        if (pendingOperations.length >= 4) {
          return { readyForApproval: false, message: 'حداکثر ۴ پیش‌نویس گزارش در هر نوبت قابل بررسی است.' };
        }
        const pending: PendingReportOperation = {
          operation: op,
          reportId: targetReportId,
          sourceReportId,
          name: title,
          description: args?.description ?? null,
          module_id: moduleId,
          module_label: moduleLabel,
          report_type: mergedConfig.calculation_mode || 'standard',
          is_active: args?.is_active !== false,
          config: mergedConfig,
          summaryLines: buildReportProposalSummaryLines({
            operation: op,
            name: title,
            moduleId,
            moduleLabel,
            config: mergedConfig,
          }),
          agentKey: 'lead_orchestrator',
          threadId: null,
        };
        pendingOperations.push(pending);
        return {
          readyForApproval: true,
          operation: op,
          name: title,
          summaryLines: pending.summaryLines,
          message: 'پیش‌نویس گزارش آماده شد و پس از تأیید کاربر در گزارش‌ساز ذخیره می‌شود.',
        };
      }

      throw new Error('ابزار گزارش‌ساز ناشناخته است.');
    },
  };
};
