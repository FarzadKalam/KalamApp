import { BlockType, ModuleNature, type ModuleDefinition } from '../types';
import { isAccountingMinimalModule } from './accountingModules';
import { supportsModuleAssignee } from './assigneeSupport';
import { isWorkflowVirtualField } from './moduleFieldVisibility';
import { shouldSkipModuleListField } from './moduleListFieldSelection';
import { isSaasAdminModuleId } from './permissions';
import { supportsSystemCode } from './systemCode';

const NON_WEB_FORM_TEMPLATE_MODULES = new Set([
  'journal_entries',
  'web_forms',
  'reports',
  'automation_execution_reports',
  'sms_delivery_reports',
  'email_delivery_reports',
  'operational_account_turnovers',
]);

export const supportsWebFormTemplateColumns = (moduleId?: string | null) => {
  const normalized = String(moduleId || '').trim();
  if (!normalized) return false;
  if (isAccountingMinimalModule(normalized) || isSaasAdminModuleId(normalized)) return false;
  return !NON_WEB_FORM_TEMPLATE_MODULES.has(normalized);
};

const BASE_RECORD_COLUMNS = [
  'id',
  'org_id',
  'created_at',
  'updated_at',
  'created_by',
  'updated_by',
] as const;

const ASSIGNEE_RECORD_COLUMNS = [
  'assignee_type',
  'assignee_id',
  'assignee_role_id',
] as const;

const PROCESS_DRAFT_FIELD_KEYS = new Set([
  'execution_process_draft',
  'marketing_process_draft',
  'production_stages_draft',
]);

const isSelectableColumnKey = (value: unknown) => {
  const key = String(value || '').trim();
  return Boolean(key && !key.startsWith('__') && !key.includes('.') && !key.includes('(') && !key.includes(')'));
};

const isStoredTableBlock = (block: any) => {
  if (block?.externalDataConfig) return false;
  if (block?.storedInRecord === false) return false;
  const type = String(block?.type || '').trim();
  return type === BlockType.TABLE || type === BlockType.GRID_TABLE;
};

export const isDeferredProcessDraftField = (field: any) => (
  PROCESS_DRAFT_FIELD_KEYS.has(String(field?.key || '').trim())
);

/**
 * پاسخ اولیهٔ صفحهٔ رکورد عمداً snapshotهای بزرگ فرآیند را ندارد و کمی بعد
 * جداگانه دریافت می‌شود. در فاصلهٔ این دو درخواست، پاسخ سبک نباید snapshot
 * معتبر قبلی را از state حذف کند؛ وگرنه کارت‌های فرآیند چشمک می‌زنند یا خالی
 * دیده می‌شوند.
 */
export const preserveDeferredProcessDraftColumns = <T extends Record<string, any>>(
  nextRecord: T,
  previousRecord: Record<string, any> | null | undefined,
  deferredColumns: readonly string[],
): T => {
  if (!previousRecord || deferredColumns.length === 0) return nextRecord;

  const preserved = deferredColumns.reduce<Record<string, any>>((patch, key) => {
    if (
      !Object.prototype.hasOwnProperty.call(nextRecord, key)
      && Object.prototype.hasOwnProperty.call(previousRecord, key)
    ) {
      patch[key] = previousRecord[key];
    }
    return patch;
  }, {});

  return Object.keys(preserved).length > 0
    ? { ...nextRecord, ...preserved }
    : nextRecord;
};

/**
 * پروجکشن show از روی تعریف ماژول ساخته می‌شود تا پاسخ اولیه شامل snapshotهای
 * بزرگ اجرای فرآیند نباشد. خود snapshot بلافاصله پس از رندر اولیه و فقط برای
 * همان رکورد دریافت می‌شود.
 */
export const buildModuleRecordProjection = (moduleConfig?: ModuleDefinition | null) => {
  if (!moduleConfig) {
    return { initialColumns: ['id'], deferredProcessDraftColumns: [] as string[] };
  }

  // ردیف‌های اقلام و مبالغ فاکتور یک snapshot مالی واحد هستند. دریافت انتخابی
  // آن‌ها می‌تواند در schemaهای قدیمی پاسخ ناقص بسازد؛ صفحهٔ فاکتور باید همیشه
  // همان رکورد کامل را بخواند و هرگز با fallback ستونی، اقلام را خالی نشان ندهد.
  if (moduleConfig.nature === ModuleNature.INVOICE) {
    return { initialColumns: ['*'], deferredProcessDraftColumns: [] as string[] };
  }

  const initial = new Set<string>(BASE_RECORD_COLUMNS);
  // «name» ستون مشترک همهٔ جدول‌ها نیست؛ برای نمونه کارکنان عنوان خود را
  // در full_name نگه می‌دارند. نام را فقط وقتی از config همان ماژول آمده
  // انتخاب می‌کنیم تا projection هرگز ستونی ناموجود درخواست نکند.
  if ((moduleConfig.fields || []).some((field: any) => String(field?.key || '').trim() === 'name')) {
    initial.add('name');
  }
  // `system_code` is not universal (notably, process templates do not have
  // this column). Add it only to tables that actually support it.
  if (supportsSystemCode(moduleConfig.id)) initial.add('system_code');
  if (supportsModuleAssignee(moduleConfig)) {
    ASSIGNEE_RECORD_COLUMNS.forEach((column) => initial.add(column));
  }
  if (supportsWebFormTemplateColumns(moduleConfig.id)) {
    initial.add('survey_template_id');
    initial.add('template_field_values');
    initial.add('template_schema_snapshot');
  }
  if (moduleConfig.id === 'tasks') {
    ['recurrence_info', 'metadata', 'process_run_id', 'process_run_stage_id',
      'source_template_id', 'source_stage_sort_order', 'source_module_id', 'source_record_id',
      'completed_at', 'actual_start_at', 'actual_end_at'].forEach((column) => initial.add(column));
  }
  const deferredProcessDraftColumns: string[] = [];

  (moduleConfig.fields || []).forEach((field: any) => {
    if (isWorkflowVirtualField(field) || field.__processTaskCustomField) return;
    const key = String(field?.key || '').trim();
    if (!isSelectableColumnKey(key) || shouldSkipModuleListField(moduleConfig.id, key)) return;
    if (isDeferredProcessDraftField(field)) {
      deferredProcessDraftColumns.push(key);
      return;
    }
    initial.add(key);
  });

  // بعضی ماژول‌ها مانند لیست قیمت و پکیج، دادهٔ جدول داخلی را به‌صورت JSON
  // با نام block نگه می‌دارند و برای آن field جداگانه‌ای ندارند. projection
  // باید این ستون‌ها را هم بگیرد؛ در غیر این صورت خودِ رکورد باز می‌شود اما
  // جدولش اشتباهاً خالی دیده می‌شود. blockهای external منبع مستقل دارند و
  // عمداً از این query کنار گذاشته می‌شوند.
  (moduleConfig.blocks || []).forEach((block: any) => {
    const key = String(block?.id || '').trim();
    if (isStoredTableBlock(block) && isSelectableColumnKey(key)) {
      initial.add(key);
    }
  });

  return {
    initialColumns: Array.from(initial),
    deferredProcessDraftColumns: Array.from(new Set(deferredProcessDraftColumns)),
  };
};
