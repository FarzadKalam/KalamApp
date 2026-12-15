import { usesSingleEmployeeField, isDuplicateHrEmployeeField } from '../utils/hrEmployeeFields';
import { showRecordCreatedFeedback } from '../utils/recordFeedback';
import {createPortal} from 'react-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Form, Button, Spin, Divider, Modal, Checkbox, App, Switch } from 'antd';
import { SaveOutlined, CloseOutlined } from '@ant-design/icons';
import { supabase } from '../supabaseClient';
import { MODULES } from '../moduleRegistry';
import SmartFieldRenderer from './SmartFieldRenderer';
import ContextualTutorialButton from './cms/ContextualTutorialButton';
import { getFormTutorialContexts } from '../utils/tutorialContexts';
import EditableTable from './EditableTable.tsx';
import GridTable from './GridTable';
import SmartTableRenderer from './SmartTableRenderer';
import WorkflowConditionsGroup from './workflows/WorkflowConditionsGroup';
import SummaryCard from './SummaryCard';
import RecordImageBox from './RecordImageBox';
import { calculateSummary } from '../utils/calculations';
import { ModuleDefinition, FieldLocation, BlockType, FieldType, SummaryCalculationType } from '../types';
import { convertArea } from '../utils/unitConversions';
import { PRODUCTION_MESSAGES } from '../utils/productionMessages';
import { applyInvoiceFinalizationInventory } from '../utils/invoiceInventoryWorkflow';
import { syncCustomerLevelsByInvoiceCustomers } from '../utils/customerLeveling';
import { attachTaskCompletionIfNeeded } from '../utils/taskCompletion';
import { mergeSelectOptions } from '../utils/selectOptions';
import { ACTIVE_NOTIFICATION_BOTS_CATEGORY, listActiveNotificationBotOptions } from '../utils/channelSettings';
import { getAssigneeLabel } from '../utils/assigneeLabel';
import { buildResolvedAssigneeCombo, parseAssigneeValue } from '../utils/assigneeValue';
import AdaptiveIdentityPicker from './AdaptiveIdentityPicker';
import { getFieldLabelFa } from '../utils/fieldLabel';
import { fetchCurrentUserRoleContext, type ModulePermissionConfig } from '../utils/permissions';
import { canModuleAction, canFieldAction, canWriteFieldValue } from '../utils/fieldAccess';
import { fetchDynamicOptionsMap, fetchFormulaOptions } from '../utils/referenceData';
import { fetchRelationOptionsForField } from '../utils/relationOptions';
import { getCachedAuthUser } from '../utils/sessionCache';
import { shouldHideManagedAssigneeField, supportsGlobalAssignee, supportsGlobalAssigneeType, supportsGlobalRoleAssignee } from '../utils/assigneeSupport';
import { toFaErrorMessage } from '../utils/errorMessageFa';
import { buildClientFallbackSystemCode, supportsSystemCode } from '../utils/systemCode';
import { syncRecordTags } from '../utils/recordTags';
import { getImplicitCreateDefaultValue } from '../utils/defaultValues';
import { isAutoNameEnabled, normalizeAutoNameEnabled } from '../utils/autoName';
import { getProcessTemplateModuleOptions } from '../utils/workflowHelpers';
import {
  buildProcessLinkMapFromRecord,
  createProcessLinkedFieldKey,
  extractProcessLinkMapFromStages,
  normalizeProcessTargetModuleIds,
  syncProcessTemplateTargetModules,
} from '../utils/processTargets';
import { fetchTaskSourceRecordOptions, getTaskModuleOptions, isTaskLegacySourceField, normalizeTaskSourceValues } from '../utils/taskMeta';
import { mergeOptionLists, mergeOptionMaps, readModuleOptionSnapshot, writeModuleOptionSnapshot } from '../utils/moduleOptionSnapshot';
import { getTaskStatusOptions } from '../utils/processTaskStatusOptions';
import { loadProcessTaskModalContext, processTaskModalContextNeedsStage } from '../utils/processTaskModalContext';
import { assertTaskStatusChangeAllowed, reconcileTaskStatusUpdate } from '../utils/taskUpdateRuntime';
import TaskStatusActionStrip from './tasks/TaskStatusActionStrip';
import { getPrimaryStatusField, getStatusOptionIconKey, getStatusOptionSwatchColor } from '../utils/moduleStatusStrip';
import { shouldRenderInGeneralModuleUi } from '../utils/moduleFieldVisibility';
import { syncProcessTemplateStages as syncProcessTemplateStagesShared } from '../utils/processTemplateStages';
import { mapProcessTemplateStagesToDraft } from '../utils/processRunRuntime';
import { insertRecordActivity } from '../utils/recordActivity';
import { syncDefaultPriceListItemsToProducts } from '../utils/priceListDefaults';
import { useConditionalFieldRuntime } from '../hooks/useConditionalFieldRuntime';
import { evaluateLegacyVisibilityRule, isConditionalFieldValueEmpty } from '../utils/conditionalFieldRules';
import { buildModuleOnChangePatch, normalizeModuleFormValues, transformModulePayloadForSave, validateModuleFormValues } from '../utils/moduleFormRuntime';
import {
  buildSurveyRuntimeModule,
  getSurveyTemplateFieldDefaultValues,
  getSurveyTemplateValueKeys,
  loadSurveyTemplateDefinition,
  mergeSurveyTemplateValuesIntoRecord,
  normalizeSurveyTemplateSnapshot,
  supportsWebFormTemplateRuntime,
} from '../utils/surveyTemplates';
import InvoicePaymentAllocationModal from './invoices/InvoicePaymentAllocationModal';
import {
  buildInvoicePaymentOverflowPlan,
  InvoiceAllocationAmount,
  InvoicePaymentOverflowPlan,
} from '../utils/invoicePaymentAllocation';
import { applyInvoicePaymentAllocation } from '../utils/invoicePaymentAllocationRuntime';
import { isCustomerPurchaseStatus, resolveCustomerClubAmount } from '../utils/customerClub';
import { fetchInvoiceClubCheckout, type InvoiceClubCalculation } from './customerClub/InvoiceClubBenefits';
import { evaluateWorkflowConditions } from '../utils/workflowRuntime';
import { useCurrencyConfig } from '../utils/currency';
import { resolveInvoiceStorageTable } from '../utils/invoiceModuleRouting';
import { persistStagedMainRecordFiles, stageMainRecordFiles, trackMainFileUpload, waitForMainFileUploads } from '../utils/mainRecordFiles';
import { fileStorageClient, FILE_STORAGE_BUCKET } from '../utils/storageClient';
import { joinStoragePath, sanitizeStorageFileName } from '../utils/storagePath';
import { isUploadCanceledError, uploadFileWithProgress } from '../utils/uploadFileWithProgress';
import { createFileManagerOriginForUpload, detectFileManagerTables } from '../utils/fileManagerService';
import { resolveRelationPopulatePatch } from '../utils/relationPopulate';

const ProductionStagesField = React.lazy(() => import('./ProductionStagesField'));
const SAAS_ANNOUNCEMENT_CONDITION_FIELD_KEYS = new Set(['conditions_all', 'conditions_any']);
const SAAS_ANNOUNCEMENT_CONDITION_FIELDS: ModuleDefinition['fields'] = [
  {
    key: 'surface',
    type: FieldType.SELECT,
    labels: { fa: 'سطح نمایش', en: 'Surface' },
    options: [
      { value: 'public_site', label: 'سایت عمومی' },
      { value: 'user_panel', label: 'پنل کاربران' },
      { value: 'login_page', label: 'صفحه لاگین' },
    ],
  } as any,
  { key: 'path', type: FieldType.TEXT, labels: { fa: 'مسیر', en: 'Path' } } as any,
  { key: 'host', type: FieldType.TEXT, labels: { fa: 'هاست', en: 'Host' } } as any,
  { key: 'org_id', type: FieldType.TEXT, labels: { fa: 'شناسه سازمان', en: 'Org ID' } } as any,
  { key: 'user_id', type: FieldType.TEXT, labels: { fa: 'شناسه کاربر', en: 'User ID' } } as any,
  { key: 'role_id', type: FieldType.TEXT, labels: { fa: 'شناسه نقش', en: 'Role ID' } } as any,
  { key: 'is_demo_user', type: FieldType.CHECKBOX, labels: { fa: 'کاربر دمو باشد', en: 'Is Demo User' } } as any,
  { key: 'is_authenticated', type: FieldType.CHECKBOX, labels: { fa: 'کاربر لاگین باشد', en: 'Is Authenticated' } } as any,
  { key: 'trial_days_remaining', type: FieldType.NUMBER, labels: { fa: 'روزهای باقی‌مانده دوره', en: 'Trial Days Remaining' } } as any,
  { key: 'ai_wallet_remaining_irt', type: FieldType.NUMBER, labels: { fa: 'اعتبار باقی‌مانده هوش مصنوعی', en: 'AI Wallet Remaining' } } as any,
  { key: 'sms_wallet_remaining_irt', type: FieldType.NUMBER, labels: { fa: 'اعتبار باقی‌مانده پیامک', en: 'SMS Wallet Remaining' } } as any,
  { key: 'can_view_account_settings', type: FieldType.CHECKBOX, labels: { fa: 'دسترسی تنظیمات حساب داشته باشد', en: 'Can View Account Settings' } } as any,
  { key: 'is_saas_admin_org', type: FieldType.CHECKBOX, labels: { fa: 'سازمان ادمین تازه سیستم باشد', en: 'Is SaaS Admin Organization' } } as any,
];

export interface SmartFormSaveMeta {
  productInventory?: any[];
  templateStagesPreview?: any[];
  selectedTags?: any[];
  invoicePaymentAllocation?: {
    plan: InvoicePaymentOverflowPlan;
    allocations: InvoiceAllocationAmount[];
    allocationGroupKey: string;
  };
}

interface SmartFormProps {
  module: ModuleDefinition;
  visible: boolean;
  onCancel: () => void;
  onSave?: (values: any, meta?: SmartFormSaveMeta) => void;
  onPersisted?: (record: { id?: string | number | null; values?: Record<string, any> }) => void;
  recordId?: string;
  title?: string;
  isBulkEdit?: boolean;
  initialValues?: Record<string, any>;
  displayMode?: 'modal' | 'embedded';
  overlayZIndex?: number;
}

type PendingSmartFormInvoiceAllocation = {
  values: Record<string, any>;
  plan: InvoicePaymentOverflowPlan;
  allocationGroupKey: string;
  partyId: string;
};

type CustomerClubCreditCandidate = {
  moduleId: 'customers' | 'suppliers' | 'employees';
  recordId: string;
  roleLabel: string;
  amount: number;
};

const formatCustomerClubCredit = (value: number) => new Intl.NumberFormat('fa-IR', {
  maximumFractionDigits: 2,
}).format(Number(value || 0));

const CustomerClubCreditConflictOptions: React.FC<{
  candidates: CustomerClubCreditCandidate[];
  onAmountChange: (amount: number) => void;
}> = ({ candidates, onAmountChange }) => {
  const { label: currencyLabel } = useCurrencyConfig();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [finalAmount, setFinalAmount] = useState<number>(candidates[0]?.amount || 0);
  const setAmount = (amount: number) => {
    setFinalAmount(amount);
    onAmountChange(amount);
  };
  const toggleCandidate = (recordId: string, checked: boolean) => {
    setSelectedIds((current) => checked
      ? [...new Set([...current, recordId])]
      : current.filter((id) => id !== recordId));
  };
  const applySum = () => {
    const total = candidates
      .filter((candidate) => selectedIds.includes(candidate.recordId))
      .reduce((sum, candidate) => sum + candidate.amount, 0);
    setAmount(total);
  };
  return (
    <div className="space-y-3">
      <div>در اعتبار باشگاه مشتریان این مخاطب، تناقض وجود دارد. ماندهٔ نهایی را انتخاب کنید:</div>
      {candidates.map((candidate) => (
        <div key={`${candidate.moduleId}:${candidate.recordId}`} className="flex items-center justify-between gap-3 rounded border border-gray-200 p-2 dark:border-gray-700">
          <Checkbox
            checked={selectedIds.includes(candidate.recordId)}
            onChange={(event) => toggleCandidate(candidate.recordId, event.target.checked)}
          >
            اعتبار بعنوان «{candidate.roleLabel}»: <span className="persian-number">{formatCustomerClubCredit(candidate.amount)} {currencyLabel}</span>
          </Checkbox>
          <Button size="small" onClick={() => setAmount(candidate.amount)}>اعمال</Button>
        </div>
      ))}
      <Button onClick={applySum} disabled={selectedIds.length === 0}>جمع انتخاب‌شده‌ها</Button>
      <div className="rounded bg-gray-50 p-2 text-sm dark:bg-gray-800">
        اعتبار نهایی باشگاه مشتریان: <strong className="persian-number">{formatCustomerClubCredit(finalAmount)} {currencyLabel}</strong>
      </div>
    </div>
  );
};

const isAbortLikeError = (error: unknown) =>
  String((error as any)?.name || '').toLowerCase() === 'aborterror'
  || String((error as any)?.message || '').toLowerCase().includes('signal is aborted');
const isMissingAuditColumnError = (error: any) => {
  const text = String(error?.message || error?.details || '').toLowerCase();
  return text.includes('created_by') || text.includes('updated_by');
};
const isMissingColumnLikeError = (error: any) => {
  const code = String(error?.code || '').toUpperCase();
  if (code === '42703' || code === 'PGRST204' || code === 'PGRST200') return true;
  const text = String(error?.message || error?.details || error?.hint || '').toLowerCase();
  return text.includes('column') || text.includes('schema cache') || text.includes('does not exist');
};
const extractMissingColumnName = (error: any): string | null => {
  const text = String(error?.message || error?.details || error?.hint || '').toLowerCase();
  if (!text) return null;
  const patterns = [
    /column\s+"([^"]+)"/i,
    /column\s+'([^']+)'/i,
    /could not find the\s+'([^']+)'\s+column/i,
    /([a-z0-9_]+)\s+does not exist/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return String(match[1]).trim();
  }
  return null;
};
const omitColumnIfPresent = (payload: Record<string, any>, column: string | null) => {
  if (!column) return payload;
  if (!Object.prototype.hasOwnProperty.call(payload, column)) return payload;
  const next = { ...payload };
  delete next[column];
  return next;
};
const buildErrorDebugText = (error: any) => {
  const code = String(error?.code || '').trim();
  const message = String(error?.message || '').trim();
  const details = String(error?.details || '').trim();
  const hint = String(error?.hint || '').trim();
  return [code, message, details, hint].filter(Boolean).join(' | ');
};
const buildMinimalSupplierPayload = (payload: Record<string, any>) => {
  const allowedKeys = new Set([
    'business_name',
    'first_name',
    'last_name',
    'mobile_1',
    'mobile_2',
    'phone',
    'prefix',
    'province',
    'city',
    'address',
    'location',
    'website',
    'supply_type',
    'rank',
    'image_url',
    'created_by',
    'updated_by',
    'system_code',
  ]);
  return Object.keys(payload || {}).reduce<Record<string, any>>((acc, key) => {
    if (!allowedKeys.has(key)) return acc;
    acc[key] = payload[key];
    return acc;
  }, {});
};
const isStatementTimeoutError = (error: any) =>
  String(error?.code || '').trim() === '57014'
  || String(error?.message || '').toLowerCase().includes('statement timeout');
const isDuplicateSystemCodeError = (error: any) => {
  const code = String(error?.code || '').toUpperCase();
  const text = String(error?.message || error?.details || error?.hint || '').toLowerCase();
  return code === '23505' && text.includes('system_code');
};
const PROJECT_PROCESS_HIDDEN_LINK_MODULE_IDS = new Set([
  'projects',
  'tasks',
  'process_templates',
  'process_runs',
  'customers',
  'invoices',
  'purchase_invoices',
]);
const MARKETING_LEAD_LOCKED_FROM_CUSTOMER_FIELD_KEYS = new Set([
  'prefix',
  'first_name',
  'last_name',
  'industry',
  'customer_interests',
  'mobile',
  'mobile_2',
  'assistant_phone',
  'email',
  'province',
  'city',
  'address',
  'location',
]);
const CUSTOMER_INTEREST_SOURCE_CATEGORIES = ['product_goods_categories', 'product_service_categories'] as const;
const EMPTY_INITIAL_VALUES: Record<string, any> = {};
const SMART_FORM_DRAFT_PREFIX = 'kalamapp:smart-form-draft:v1';

const safeJsonStringify = (value: any) => {
  try {
    return JSON.stringify(value ?? {});
  } catch {
    return '{}';
  }
};

const readSmartFormDraft = (key: string) => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.values || typeof parsed.values !== 'object') return null;
    return parsed as { values: Record<string, any>; initialValuesSignature?: string };
  } catch {
    return null;
  }
};

const writeSmartFormDraft = (key: string, values: Record<string, any>, initialValuesSignature: string) => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(key, JSON.stringify({
      values,
      initialValuesSignature,
      savedAt: Date.now(),
    }));
  } catch {
    // Draft persistence is best-effort; the form must stay usable if storage is full or blocked.
  }
};

const clearSmartFormDraft = (key: string) => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Ignore storage errors.
  }
};

const resolveSmartFormPopupContainer = (trigger?: HTMLElement | null) => {
  if (typeof document === 'undefined') return (trigger || {}) as HTMLElement;
  return document.body;
};

const SmartForm: React.FC<SmartFormProps> = ({
  module, visible, onCancel, onSave, recordId, title, isBulkEdit = false,
  initialValues: initialValuesProp,
  displayMode = 'modal',
  onPersisted,
  overlayZIndex,
}) => {
  const fieldPopupZIndexBase = typeof overlayZIndex === 'number' ? Math.max(overlayZIndex + 100, 4000) : 4000;
  const initialValues = initialValuesProp ?? EMPTY_INITIAL_VALUES;
  const initialValuesSignature = useMemo(() => safeJsonStringify(initialValuesProp ?? {}), [initialValuesProp]);
  const hasInitialValuesProp = initialValuesSignature !== '{}';
  const draftKey = useMemo(
    () => `${SMART_FORM_DRAFT_PREFIX}:${module.id}:${isBulkEdit ? 'bulk' : (recordId ? `record:${recordId}` : 'new')}`,
    [isBulkEdit, module.id, recordId]
  );
  const requireInventoryShelf = initialValuesProp?.__requireInventoryShelf === true;
  const { message: messageApi, modal: modalApi } = App.useApp();
  const [relationPopulatePending, setRelationPopulatePending] = useState(0);
  const relationPopulateSequence = useRef<Record<string, number>>({});
  const relationPopulateScope = useRef({ key: '', revision: 0 });
  const relationPopulateScopeKey = `${module.id}:${recordId || 'new'}:${visible}`;
  if (relationPopulateScope.current.key !== relationPopulateScopeKey) {
    relationPopulateScope.current = { key: relationPopulateScopeKey, revision: relationPopulateScope.current.revision + 1 };
  }
  const relationPopulateMounted = useRef(true);
  useEffect(() => {
    relationPopulateMounted.current = true;
    return () => { relationPopulateMounted.current = false; };
  }, []);
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState<any>({});
  const [initialRecord, setInitialRecord] = useState<any>(null);
  const [invoiceClubCalculation, setInvoiceClubCalculation] = useState<InvoiceClubCalculation>();
  const [pendingInvoicePaymentAllocation, setPendingInvoicePaymentAllocation] =
    useState<PendingSmartFormInvoiceAllocation | null>(null);
  const confirmedInvoicePaymentAllocationRef = useRef<{
    plan: InvoicePaymentOverflowPlan;
    allocations: InvoiceAllocationAmount[];
    allocationGroupKey: string;
  } | null>(null);
  const draftKeyInitializedRef = useRef<string | null>(null);
  const formDirtyRef = useRef(false);
  const baselineFormDataSignatureRef = useRef<string | null>(null);
  const suppressDraftPersistRef = useRef(false);
  const watchedValues = Form.useWatch([], form);
  const previousConditionalVisibilityRef = useRef<Record<string, boolean>>({});
  const getLiveFormValues = () => {
    const liveValues = form.getFieldsValue(true);
    return { ...formData, ...(watchedValues || {}), ...(liveValues || {}) };
  };
  const currentValues = useMemo(() => {
    const normalizedWatchedValues = Object.fromEntries(
      Object.entries((watchedValues as Record<string, any>) || {})
        .filter(([, value]) => value !== undefined)
    );
    return {
      ...(formData || {}),
      ...normalizedWatchedValues,
    };
  }, [formData, watchedValues]);
  const setInvoiceClubSelections = (keys: string[]) => {
    formDirtyRef.current = true;
    setFormData((prev: any) => ({ ...prev, club_discount_selections: keys, __club_selection_customer: String(currentValues.customer_id || '') }));
  };
  const invoiceTableParentValues = module.id === 'invoices' &&
    String(currentValues.customer_id || '') !== String(formData.__club_selection_customer ?? initialRecord?.customer_id ?? '')
    ? { ...currentValues, club_discount_selections: [], club_discount_snapshot: null, taxpayer_financial_snapshot: null }
    : currentValues;
  const supportsTemplateRuntime = supportsWebFormTemplateRuntime(module);
  const [surveyTemplateSnapshot, setSurveyTemplateSnapshot] = useState(() => normalizeSurveyTemplateSnapshot(
    initialValuesProp?.template_schema_snapshot || {}
  ));
  const surveyTemplateConfirmOpenRef = useRef<string | null>(null);
  const surveyTemplatePreviousIdRef = useRef<string | null>(null);
  const effectiveModule = useMemo(
    () => (
      supportsTemplateRuntime
        ? buildSurveyRuntimeModule(module, surveyTemplateSnapshot, 'form')
        : module
    ),
    [module, surveyTemplateSnapshot, supportsTemplateRuntime]
  );
  const runtimeFields = effectiveModule.fields || [];
  const runtimeFieldsSignature = useMemo(() => safeJsonStringify(runtimeFields), [runtimeFields]);
  const runtimeBlocks = effectiveModule.blocks || [];
  
  const [relationOptions, setRelationOptions] = useState<Record<string, any[]>>({});
  const [dynamicOptions, setDynamicOptions] = useState<Record<string, any[]>>({});
  const [modulePermissions, setModulePermissions] = useState<ModulePermissionConfig>({});
  const [fieldPermissions, setFieldPermissions] = useState<Record<string, boolean>>({});
  const [lastAppliedBomId, setLastAppliedBomId] = useState<string | null>(null);
  const bomConfirmOpenRef = useRef<string | null>(null);
  const [lastAppliedProcessTemplateId, setLastAppliedProcessTemplateId] = useState<string | null>(null);
  const processConfirmOpenRef = useRef<string | null>(null);
  const marketingLeadCustomerSyncRef = useRef<string | null>(null);
  const processDraftFieldKey = useMemo(() => {
    const hasProcessTemplateField = module.fields.some((f) => f.key === 'process_template_id');
    if (!hasProcessTemplateField) return null;
    const knownDraftKeys = ['execution_process_draft', 'marketing_process_draft', 'production_stages_draft'];
    return knownDraftKeys.find((key) => module.fields.some((f) => f.key === key)) || null;
  }, [module.fields]);
  const processPreviewFieldKey = module.id === 'process_templates'
    ? 'template_stages_preview'
    : (module.id === 'process_runs' ? 'run_stages_preview' : null);
  const shouldHideProcessUiInSmartForm = !!processDraftFieldKey
    && module.id !== 'process_templates'
    && module.id !== 'process_runs';
  const supportsAssignee = supportsGlobalAssignee(module.id);
  const supportsAssigneeType = supportsGlobalAssigneeType(module.id);
  const supportsRoleAssignee = supportsGlobalRoleAssignee(module.id);
  const assigneeLabel = getAssigneeLabel(module.id);
  const hasAutoNameToggle = effectiveModule.fields.some((field) => field.key === 'auto_name_enabled');
  const conditionalFieldRuntime = useConditionalFieldRuntime(effectiveModule, currentValues || {});

  const buildAssigneeCombo = (assigneeType?: string | null, assigneeId?: string | null) => {
    if (!assigneeType || !assigneeId) return null;
    return `${assigneeType}:${assigneeId}`;
  };

  const parseAssigneeCombo = (val?: string | null) => {
    const parsed = parseAssigneeValue(val);
    return { assignee_type: parsed.assigneeType, assignee_id: parsed.assigneeId };
  };

  const getRelationFieldValueSignature = useMemo(() => {
    const combinedValues = { ...(formData || {}), ...((watchedValues as Record<string, any>) || {}) };
    const projectProcessRelationFields = module.id === 'projects' && processDraftFieldKey && !shouldHideProcessUiInSmartForm
      ? normalizeProcessTargetModuleIds(
          (Array.isArray(combinedValues?.[processDraftFieldKey]) ? combinedValues[processDraftFieldKey] : []).flatMap((stage: any) => (
            Array.isArray(stage?.process_target_module_ids) ? stage.process_target_module_ids : []
          )),
          ''
        )
          .filter((targetModuleId) => !!MODULES[targetModuleId] && !PROJECT_PROCESS_HIDDEN_LINK_MODULE_IDS.has(targetModuleId))
          .map((targetModuleId) => ({
            key: createProcessLinkedFieldKey(targetModuleId, 'id'),
            type: FieldType.RELATION,
          }))
      : [];
    return [...runtimeFields, ...projectProcessRelationFields]
      .filter((field) => (
        field.type === FieldType.RELATION
        || field.type === FieldType.MULTI_RELATION
        || (field as any)?.relationConfig?.dependsOn
        || (field as any)?.multiRelationConfig?.dependsOn
      ))
      .map((field) => {
        const rawValue = combinedValues[field.key];
        const normalized = Array.isArray(rawValue)
          ? rawValue.map((item) => String(item ?? '').trim()).join(',')
          : String(rawValue ?? '').trim();
        return `${field.key}:${normalized}`;
      })
      .join('|');
  }, [formData, runtimeFields, module.id, processDraftFieldKey, shouldHideProcessUiInSmartForm, watchedValues]);

  const getRestorableDraftValues = useCallback(() => {
    const draft = readSmartFormDraft(draftKey);
    if (!draft) return null;
    if (hasInitialValuesProp && draft.initialValuesSignature !== initialValuesSignature) return null;
    return draft.values;
  }, [draftKey, hasInitialValuesProp, initialValuesSignature]);

  const applyProgrammaticValues = useCallback((values: Record<string, any>) => {
    suppressDraftPersistRef.current = true;
    baselineFormDataSignatureRef.current = safeJsonStringify(values);
    form.setFieldsValue(values);
    setFormData(values);
    window.setTimeout(() => {
      suppressDraftPersistRef.current = false;
    }, 0);
  }, [form]);
  
  useEffect(() => {
    if (visible) {
      if (draftKeyInitializedRef.current !== draftKey) {
        draftKeyInitializedRef.current = draftKey;
        formDirtyRef.current = false;
        baselineFormDataSignatureRef.current = null;
      }
      if (recordId && !isBulkEdit) {
        // --- حالت ویرایش ---
        const hasInitialProps = initialValues && Object.keys(initialValues).length > 0;
        if (hasInitialProps) {
          const normalizedInitialValues = mergeSurveyTemplateValuesIntoRecord(
            normalizeModuleFormValues(module.id, initialValues)
          ) || normalizeModuleFormValues(module.id, initialValues);
          const assigneeCombo = buildResolvedAssigneeCombo(normalizedInitialValues);
          const prefetchedValues = {
            ...normalizedInitialValues,
            assignee_combo: assigneeCombo,
            ...(hasAutoNameToggle ? { auto_name_enabled: false } : {}),
          };
          if (supportsTemplateRuntime) {
            setSurveyTemplateSnapshot(normalizeSurveyTemplateSnapshot(initialValues?.template_schema_snapshot || {}));
            surveyTemplatePreviousIdRef.current = String(initialValues?.survey_template_id || '').trim() || null;
          }
          const draftValues = getRestorableDraftValues();
          applyProgrammaticValues(draftValues ? { ...prefetchedValues, ...draftValues } : prefetchedValues);
          if (draftValues) formDirtyRef.current = true;
        }
        fetchRecord(!hasInitialProps);
            } else if (isBulkEdit) {
        suppressDraftPersistRef.current = true;
        form.resetFields();
        const bulkDefaults = hasAutoNameToggle ? { auto_name_enabled: false } : {};
        applyProgrammaticValues(bulkDefaults);
        setInitialRecord(null);
        setLastAppliedBomId(null);
        setLastAppliedProcessTemplateId(null);
      } else {
        // --- حالت ایجاد رکورد جدید ---
        suppressDraftPersistRef.current = true;
        form.resetFields();
        setFormData({});
        setLastAppliedBomId(null);
        setLastAppliedProcessTemplateId(null);

        const applyCreateDefaults = async () => {
          const defaults: Record<string, any> = {};
          runtimeFields.forEach((field) => {
            const fieldDefault = getImplicitCreateDefaultValue(field);
            if (fieldDefault !== undefined) {
              defaults[field.key] = fieldDefault;
            }
          });

          const initialProps = mergeSurveyTemplateValuesIntoRecord(
            normalizeModuleFormValues(module.id, initialValues || {})
          ) || normalizeModuleFormValues(module.id, initialValues || {});
          const assigneeCombo = buildResolvedAssigneeCombo(initialProps);
          let finalValues: Record<string, any> = { ...defaults, ...initialProps, assignee_combo: assigneeCombo };
          Object.entries(defaults).forEach(([key, value]) => {
            if (finalValues[key] === undefined || finalValues[key] === null || finalValues[key] === '') {
              finalValues[key] = value;
            }
          });

          if (supportsAssignee && !finalValues.assignee_id && !finalValues.assignee_role_id) {
            try {
              const authUser = await getCachedAuthUser(supabase);
              const creatorId = authUser?.id || null;
              if (creatorId) {
                finalValues.assignee_id = creatorId;
                if (supportsAssigneeType) finalValues.assignee_type = 'user';
                finalValues.assignee_combo = buildAssigneeCombo('user', creatorId);
              }
            } catch (err) {
              if (!isAbortLikeError(err)) {
                console.warn('Could not set default assignee for create form', err);
              }
            }
          }

          if (module.id === 'invoices' && !String(finalValues.target_account || '').trim()) {
            try {
              const { data: defaultBank } = await supabase
                .from('bank_accounts')
                .select('id')
                .eq('is_active', true)
                .eq('is_default', true)
                .limit(1)
                .maybeSingle();
              if (defaultBank?.id) {
                finalValues.target_account = String(defaultBank.id);
              }
            } catch (err) {
              if (!isAbortLikeError(err)) {
                console.warn('Could not set default settlement account for invoice create form', err);
              }
            }
          }

          if (module.id === 'purchase_invoices' && !String(finalValues.source_account || '').trim()) {
            try {
              const { data: defaultBank } = await supabase
                .from('bank_accounts')
                .select('id')
                .eq('is_active', true)
                .eq('is_default', true)
                .limit(1)
                .maybeSingle();
              if (defaultBank?.id) {
                finalValues.source_account = String(defaultBank.id);
              }
            } catch (err) {
              if (!isAbortLikeError(err)) {
                console.warn('Could not set default settlement account for purchase invoice create form', err);
              }
            }
          }

          if (module.id === 'tasks') {
            finalValues = normalizeTaskSourceValues(finalValues);
          }
          if (supportsTemplateRuntime) {
            setSurveyTemplateSnapshot(normalizeSurveyTemplateSnapshot(initialValues?.template_schema_snapshot || {}));
            surveyTemplatePreviousIdRef.current = String(initialProps?.survey_template_id || '').trim() || null;
          }
          if (Object.prototype.hasOwnProperty.call(finalValues, 'auto_name_enabled')) {
            finalValues.auto_name_enabled = normalizeAutoNameEnabled(
              finalValues.auto_name_enabled,
              false
            );
          }
          if (hasAutoNameToggle) {
            finalValues.auto_name_enabled = false;
          }

          const draftValues = getRestorableDraftValues();
          applyProgrammaticValues(draftValues ? { ...finalValues, ...draftValues } : finalValues);
          if (draftValues) formDirtyRef.current = true;
        };

        applyCreateDefaults();
      }
      
      // فراخوانی توابع کمکی
      fetchUserPermissions();
    }
  }, [visible, recordId, isBulkEdit, module.id, initialValuesSignature, supportsAssignee, supportsAssigneeType, hasAutoNameToggle, draftKey, getRestorableDraftValues, applyProgrammaticValues, runtimeFieldsSignature, supportsTemplateRuntime]);

  useEffect(() => {
    if (!visible || !supportsTemplateRuntime) return;
    const nextTemplateId = String(currentValues?.survey_template_id || '').trim() || null;
    const previousTemplateId = surveyTemplatePreviousIdRef.current;
    if (nextTemplateId === previousTemplateId) return;

    const hasMeaningfulTemplateValues = (fieldKeys: string[]) =>
      fieldKeys.some((fieldKey) => {
        const value = getLiveFormValues()?.[fieldKey];
        if (Array.isArray(value)) return value.length > 0;
        return value !== undefined && value !== null && value !== '';
      });

    const commitTemplateChange = async (resetPreviousValues: boolean) => {
      const definition = nextTemplateId
        ? await loadSurveyTemplateDefinition(supabase, nextTemplateId)
        : null;
      const nextSnapshot = normalizeSurveyTemplateSnapshot(definition?.snapshot || {});
      const previousFieldKeys = getSurveyTemplateValueKeys(surveyTemplateSnapshot);
      const nextDefaultValues = getSurveyTemplateFieldDefaultValues(nextSnapshot);

      setSurveyTemplateSnapshot(nextSnapshot);
      surveyTemplatePreviousIdRef.current = nextTemplateId;

      if (!resetPreviousValues) return;

      previousFieldKeys.forEach((fieldKey) => {
        form.setFieldValue(fieldKey, undefined);
      });
      if (Object.keys(nextDefaultValues).length > 0) {
        form.setFieldsValue(nextDefaultValues);
      }
      setFormData((prev: any) => {
        const next = { ...(prev || {}) };
        previousFieldKeys.forEach((fieldKey) => {
          delete next[fieldKey];
        });
        return { ...next, ...nextDefaultValues };
      });
    };

    const previousFieldKeys = getSurveyTemplateValueKeys(surveyTemplateSnapshot);
    const shouldConfirmReset = !!previousTemplateId
      && previousTemplateId !== nextTemplateId
      && hasMeaningfulTemplateValues(previousFieldKeys);

    if (shouldConfirmReset) {
      if (surveyTemplateConfirmOpenRef.current === nextTemplateId) return;
      surveyTemplateConfirmOpenRef.current = nextTemplateId;
      Modal.confirm({
        title: 'تغییر قالب وب‌فرم',
        content: 'فیلدهای پویای قالب قبلی پاک می‌شوند و فیلدهای قالب جدید جایگزین خواهند شد. ادامه می‌دهید؟',
        okText: 'بله، جایگزین کن',
        cancelText: 'انصراف',
        onOk: async () => {
          await commitTemplateChange(true);
          surveyTemplateConfirmOpenRef.current = null;
        },
        onCancel: () => {
          form.setFieldValue('survey_template_id', previousTemplateId);
          surveyTemplateConfirmOpenRef.current = null;
        },
      });
      return;
    }

    void commitTemplateChange(previousTemplateId !== nextTemplateId && !recordId);
  }, [currentValues?.survey_template_id, form, recordId, surveyTemplateSnapshot, visible, supportsTemplateRuntime]);

  const fetchUserPermissions = async () => {
    try {
      const context = await fetchCurrentUserRoleContext(supabase);
      const modulePerms = context.permissions?.[module.id] || {};
      setModulePermissions({
        ...modulePerms,
        view: modulePerms.view,
        edit: modulePerms.edit,
        delete: modulePerms.delete,
      });
      setFieldPermissions(modulePerms.fields || {});
    } catch (err) {
      if (isAbortLikeError(err)) return;
      console.warn('Could not fetch permissions:', err);
    }
  };
  
  // --- 2. دریافت آپشن‌های ارتباطی (Relation) ---
  const fetchRelationOptions = useCallback(async () => {
    const options: Record<string, any[]> = {};
    const currentValues = form.getFieldsValue(true);
    const cachedSnapshot = readModuleOptionSnapshot(module.id);
    const collectExactIds = (rawValue: any) => {
      if (rawValue === undefined || rawValue === null || rawValue === '') return [] as string[];
      const values = Array.isArray(rawValue) ? rawValue : [rawValue];
      return Array.from(new Set(values.map((item) => String(item ?? '').trim()).filter(Boolean)));
    };
    const fetchOptionsForField = async (field: any, key: string, exactIds: string[] = []) => {
      try {
        let nextOptions: any[] = [];
        const relationAwareField = field?.type === FieldType.MULTI_RELATION
          ? {
              ...field,
              relationConfig: field?.multiRelationConfig,
            }
          : field;
        if (module.id === 'tasks' && field.key === 'source_record_id') {
          const sourceModuleId = String(currentValues?.related_to_module || currentValues?.source_module_id || '').trim();
          nextOptions = await fetchTaskSourceRecordOptions(supabase, sourceModuleId, {
            exactId: currentValues?.source_record_id ?? null,
          });
        } else {
          nextOptions = await fetchRelationOptionsForField(supabase, relationAwareField, {
            allValues: currentValues,
          });

          const missingExactIds = exactIds.filter(
            (exactId) => !nextOptions.some((option: any) => String(option?.value || '') === exactId)
          );
          if (missingExactIds.length > 0) {
            const exactResults = await Promise.all(
              missingExactIds.map((exactId) =>
                fetchRelationOptionsForField(supabase, relationAwareField, {
                  allValues: currentValues,
                  exactId,
                  limit: 1,
                }).catch(() => [])
              )
            );
            nextOptions = mergeOptionLists(nextOptions, ...exactResults);
          }
        }

        options[key] = mergeOptionLists(cachedSnapshot?.relationOptions?.[key], nextOptions);
      } catch (error) {
        if (isAbortLikeError(error)) return;
        const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
        if (!isOffline) {
          console.error('Error fetching relation:', error);
        }
      }
    };

    for (const field of runtimeFields) {
      const relationConfig = field.type === FieldType.MULTI_RELATION
        ? field.multiRelationConfig
        : field.relationConfig;
      if (relationConfig) {
        await fetchOptionsForField(field, field.key, collectExactIds(currentValues?.[field.key]));
      }
    }

    if (module.id === 'projects' && processDraftFieldKey) {
      const draftStages = Array.isArray(currentValues?.[processDraftFieldKey])
        ? currentValues[processDraftFieldKey]
        : [];
      const targetModuleIds = normalizeProcessTargetModuleIds(
        draftStages.flatMap((stage: any) => (
          Array.isArray(stage?.process_target_module_ids) ? stage.process_target_module_ids : []
        )),
        ''
      );
      const linkedRecordMap = extractProcessLinkMapFromStages(draftStages);

      for (const targetModuleId of targetModuleIds) {
        if (!MODULES[targetModuleId] || PROJECT_PROCESS_HIDDEN_LINK_MODULE_IDS.has(targetModuleId)) continue;
        const fieldKey = createProcessLinkedFieldKey(targetModuleId, 'id');
        await fetchOptionsForField(
          {
            key: fieldKey,
            type: FieldType.RELATION,
            relationConfig: { targetModule: targetModuleId },
          } as any,
          fieldKey,
          collectExactIds(currentValues?.[fieldKey] || linkedRecordMap[targetModuleId])
        );
      }
    }

    if (runtimeBlocks.length > 0) {
      for (const block of runtimeBlocks) {
        if (block.tableColumns) {
          for (const col of block.tableColumns) {
            if (col.type === FieldType.RELATION && col.relationConfig) {
              const key = `${block.id}_${col.key}`;
              await fetchOptionsForField(col, key);
              options[col.key] = mergeOptionLists(
                cachedSnapshot?.relationOptions?.[col.key],
                options[col.key],
                options[key]
              );
            }
          }
        }
      }
    }

    setRelationOptions((prev) => {
      const mergedOptions = mergeOptionMaps(cachedSnapshot?.relationOptions, prev, options);
      writeModuleOptionSnapshot(module.id, { relationOptions: mergedOptions });
      return mergedOptions;
    });
  }, [form, module, processDraftFieldKey, runtimeBlocks]);

  // --- 3. دریافت آپشن‌های داینامیک ---
  const loadDynamicOptions = useCallback(async () => {
    const categoriesToFetch = new Set<string>();

    // جمع‌آوری دسته‌ها از فیلدها و ستون‌های جدول
    runtimeFields.forEach(f => { if (f.dynamicOptionsCategory) categoriesToFetch.add(f.dynamicOptionsCategory); });
    runtimeBlocks.forEach(b => {
      b.tableColumns?.forEach((c: any) => { if (c.dynamicOptionsCategory) categoriesToFetch.add(c.dynamicOptionsCategory); });
    });
    if (
      (module.id === 'customers' || module.id === 'marketing_leads')
      && runtimeFields.some((field) => field.key === 'customer_interests')
    ) {
      CUSTOMER_INTEREST_SOURCE_CATEGORIES.forEach((category) => categoriesToFetch.add(category));
      categoriesToFetch.add('customer_interests');
    }

    const newOptions: Record<string, any[]> = await fetchDynamicOptionsMap(supabase, Array.from(categoriesToFetch));
    try {
      const formulas = await fetchFormulaOptions(supabase);
      if (formulas.length > 0) {
        newOptions['calculation_formulas'] = formulas;
      }
    } catch (err) {
      console.warn('Could not load calculation formulas', err);
    }
    try {
      if (runtimeFields.some((field) => field.key === 'preferred_notification_channel')) {
        newOptions[ACTIVE_NOTIFICATION_BOTS_CATEGORY] = await listActiveNotificationBotOptions();
      }
    } catch (err) {
      console.warn('Could not load active notification bots', err);
    }
    setDynamicOptions((prev) => {
      const mergedDynamicOptions = mergeOptionMaps(readModuleOptionSnapshot(module.id)?.dynamicOptions, prev, newOptions);
      writeModuleOptionSnapshot(module.id, { dynamicOptions: mergedDynamicOptions });
      return mergedDynamicOptions;
    });
  }, [module.id, runtimeBlocks, runtimeFields]);

  const fetchAllRelationOptionsWrapper = useCallback(async () => {
    await Promise.all([
      fetchRelationOptions(),
      loadDynamicOptions(),
    ]);
  }, [fetchRelationOptions, loadDynamicOptions]);

  useEffect(() => {
    if (!visible) return;
    const cachedSnapshot = readModuleOptionSnapshot(module.id);
    if (cachedSnapshot) {
      setRelationOptions(cachedSnapshot.relationOptions || {});
      setDynamicOptions(cachedSnapshot.dynamicOptions || {});
    }
    void fetchAllRelationOptionsWrapper();
  }, [fetchAllRelationOptionsWrapper, module.id, visible]);

  useEffect(() => {
    if (!visible) return;
    void fetchRelationOptions();
  }, [fetchRelationOptions, getRelationFieldValueSignature, visible]);

  const getFieldValueLabel = (fieldKey: string, value: any) => {
    if (value === undefined || value === null) return '';
    const field = runtimeFields.find(f => f.key === fieldKey);
    if (!field) return String(value);

    const formatOptionLabel = (val: any) => {
      if (val === undefined || val === null) return '';
      let opt = field.options?.find((o: any) => o.value === val);
      if (opt) return opt.label;
      if (field.dynamicOptionsCategory) {
        opt = dynamicOptions[field.dynamicOptionsCategory]?.find((o: any) => o.value === val);
        if (opt) return opt.label;
      }
      if (field.key === 'preferred_notification_channel') {
        opt = dynamicOptions[ACTIVE_NOTIFICATION_BOTS_CATEGORY]?.find((o: any) => o.value === val);
        if (opt) return opt.label;
      }
      if (field.type === FieldType.RELATION || field.type === FieldType.MULTI_RELATION) {
        const rel = relationOptions[fieldKey]?.find((o: any) => o.value === val);
        if (rel) return rel.label;
      }
      return String(val);
    };

    if (Array.isArray(value)) {
      return value.map(v => formatOptionLabel(v)).filter(Boolean).join('، ');
    }
    return formatOptionLabel(value);
  };

  const applyRelationPopulateFields = useCallback(async (field: any, nextValue: any, previousValue: any) => {
    if (!(field?.relationConfig?.populateFields || field?.multiRelationConfig?.populateFields)) return;
    const scope = relationPopulateScope.current;
    const sequence = (relationPopulateSequence.current[field.key] || 0) + 1;
    relationPopulateSequence.current[field.key] = sequence;
    const isCurrent = () => relationPopulateMounted.current && relationPopulateScope.current === scope
      && relationPopulateSequence.current[field.key] === sequence
      && String(form.getFieldValue(field.key) || '') === String(nextValue || '');
    setRelationPopulatePending((count) => count + 1);
    try {
      const patch = await resolveRelationPopulatePatch({
        supabaseClient: supabase,
        module: effectiveModule,
        field,
        value: nextValue,
        previousValue,
        isCurrent,
        confirm: (options) => new Promise<boolean>((resolve) => {
          modalApi.confirm({
            title: options.title,
            content: options.description,
            okText: options.okText || 'به‌روزرسانی',
            cancelText: options.cancelText || 'حفظ اطلاعات فعلی',
            zIndex: fieldPopupZIndexBase + 100,
            autoFocusButton: 'cancel',
            onOk: () => { resolve(true); },
            onCancel: () => { resolve(false); },
            afterClose: () => { resolve(false); },
          });
        }),
      });
      if (!isCurrent() || !Object.keys(patch).length) return;
      form.setFieldsValue(patch);
      setFormData((prev: any) => ({ ...prev, ...patch }));
      formDirtyRef.current = true;
      if (field?.relationConfig?.populateConfirmation || field?.multiRelationConfig?.populateConfirmation) {
        messageApi.success('فیلدهای مرتبط در فرم به‌روز شدند؛ برای ثبت نهایی، فرم را ذخیره کنید.');
      }
    } catch (error) {
      console.warn('Could not populate relation fields', error);
      if (isCurrent()) messageApi.warning(toFaErrorMessage(error, 'پر کردن خودکار فیلدهای مرتبط ناموفق بود.'));
    } finally {
      setRelationPopulatePending((count) => Math.max(0, count - 1));
    }
  }, [effectiveModule, fieldPopupZIndexBase, form, messageApi, modalApi]);

  const buildAutoProductName = (values: any) => {
    const parts: string[] = [];
    const addPart = (part?: string) => {
      if (!part) return;
      const trimmed = String(part).trim();
      if (trimmed) parts.push(trimmed);
    };
    const normalizeDimension = (raw: any) => {
      if (raw === null || raw === undefined) return '';
      const txt = String(raw).trim();
      if (!txt) return '';
      const numeric = parseFloat(txt);
      if (!Number.isFinite(numeric)) return txt;
      return String(numeric).replace(/\.0+$/, '');
    };

    const productType = String(values?.product_type || '').trim().toLowerCase();
    if (productType === 'goods') {
      addPart(getFieldValueLabel('category', values?.category));
      addPart(getFieldValueLabel('goods_subgroup', values?.goods_subgroup));
    } else if (productType === 'service') {
      addPart(getFieldValueLabel('product_category', values?.product_category));
      addPart(getFieldValueLabel('service_subgroup', values?.service_subgroup));
    } else {
      addPart(getFieldValueLabel('category', values?.category));
      addPart(getFieldValueLabel('product_category', values?.product_category));
    }

    addPart(getFieldValueLabel('material_type', values?.material_type));
    addPart(getFieldValueLabel('brand_name', values?.brand_name));
    addPart(getFieldValueLabel('color_name', values?.color_name));
    addPart(getFieldValueLabel('feature_name', values?.feature_name));
    addPart(getFieldValueLabel('quality_level', values?.quality_level));

    const explicitSize = getFieldValueLabel('size_value', values?.size_value);
    const lengthValue = normalizeDimension(values?.length_value);
    const widthValue = normalizeDimension(values?.width_value);
    if (lengthValue && widthValue) {
      addPart(`${lengthValue}X${widthValue}`);
    } else if (lengthValue) {
      addPart(`طول ${lengthValue}`);
    } else if (widthValue) {
      addPart(`عرض ${widthValue}`);
    } else {
      addPart(explicitSize);
    }

    return parts.join(' ').replace(/\s+/g, ' ').trim();
  };

  const buildAutoCustomerName = (values: any) => {
    const normalize = (value: any) => String(value ?? '').replace(/\s+/g, ' ').trim();
    const businessName = normalize(values?.business_name);
    const personType = normalize(values?.person_type).toLowerCase();

    if (personType === 'legal') {
      const legalName = normalize(values?.legal_name);
      if (legalName && businessName) return legalName + ' - ' + businessName;
      return legalName || businessName;
    }

    const realName = [values?.prefix, values?.first_name, values?.last_name]
      .map((part) => normalize(part))
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (realName && businessName) return realName + ' - ' + businessName;
    return realName || businessName;
  };

  const buildAutoEmployeeName = (values: any) => {
    const normalize = (value: any) => String(value ?? '').replace(/\s+/g, ' ').trim();
    return [values?.prefix, values?.first_name, values?.last_name]
      .map((part) => normalize(part))
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const buildAutoProductionOrderName = (values: any) => {
    const parts: string[] = [];
    const addPart = (part?: string) => {
      if (!part) return;
      const trimmed = String(part).trim();
      if (trimmed) parts.push(trimmed);
    };
    const bomLabelRaw = getFieldValueLabel('bom_id', values?.bom_id);
    const bomLabelClean = String(bomLabelRaw || '').replace(/\s*\([^()]*\)\s*$/, '').trim();
    addPart(bomLabelClean);
    addPart(getFieldValueLabel('color', values?.color));
    return parts.join(' ');
  };

  // --- 4. دریافت رکورد (در حالت ویرایش) ---
  const fetchRecord = async (withLoading = true) => {
    if (withLoading) setLoading(true);
    try {
      const { data: storedRecord, error } = await supabase
        .from(resolveInvoiceStorageTable(module.id, module.table))
        .select('*')
        .eq('id', recordId)
        .single();
      if (error) throw error;
      let data = storedRecord;
      if (data) {
        if (module.id === 'tasks' && processTaskModalContextNeedsStage(data)) {
          data = await loadProcessTaskModalContext(supabase, data, { useSuppliedTask: true });
        }
        let nextValues: any = normalizeModuleFormValues(module.id, data);
        if (supportsTemplateRuntime) {
          setSurveyTemplateSnapshot(normalizeSurveyTemplateSnapshot(data?.template_schema_snapshot || {}));
          surveyTemplatePreviousIdRef.current = String(data?.survey_template_id || '').trim() || null;
          nextValues = mergeSurveyTemplateValuesIntoRecord(nextValues) || nextValues;
        }
        if (module.id === 'process_templates') {
          nextValues = syncProcessTemplateTargetModules(nextValues);
          const { data: templateStages } = await supabase
            .from('process_template_stages')
            .select('id, stage_name, sort_order, wage, default_assignee_id, default_assignee_role_id, metadata')
            .eq('template_id', recordId)
            .order('sort_order', { ascending: true });
          nextValues.template_stages_preview = (templateStages || []).map((stage: any, index: number) => ({
            ...(stage?.metadata && typeof stage.metadata === 'object' ? stage.metadata : {}),
            id: stage.id || `${recordId}_${index + 1}`,
            name: stage.stage_name || `مرحله ${index + 1}`,
            sort_order: stage.sort_order || ((index + 1) * 10),
            wage: stage.wage || 0,
            weight: Number(stage?.metadata?.weight || 0),
            duration_value: Number(stage?.metadata?.duration_value || 0),
            duration_unit: stage?.metadata?.duration_unit || 'day',
            duration_from: stage?.metadata?.duration_from || 'project_start',
            default_assignee_id: stage.default_assignee_id || null,
            default_assignee_role_id: stage.default_assignee_role_id || null,
            template_stage_id: stage.id || null,
          }));
        }
        if (module.id === 'process_runs') {
          const { data: runStages } = await supabase
            .from('process_run_stages')
            .select('id, stage_name, sort_order, status, wage, assignee_user_id, assignee_role_id, task_id, metadata')
            .eq('process_run_id', recordId)
            .order('sort_order', { ascending: true });
          nextValues.run_stages_preview = (runStages || []).map((stage: any, index: number) => ({
            ...(stage?.metadata && typeof stage.metadata === 'object' ? stage.metadata : {}),
            id: stage.id || `${recordId}_${index + 1}`,
            name: stage.stage_name || `مرحله ${index + 1}`,
            sort_order: stage.sort_order || ((index + 1) * 10),
            status: stage.status || 'todo',
            wage: stage.wage || 0,
            weight: Number(stage?.metadata?.weight || 0),
            duration_value: Number(stage?.metadata?.duration_value || 0),
            duration_unit: stage?.metadata?.duration_unit || 'day',
            duration_from: stage?.metadata?.duration_from || 'project_start',
            assignee_id: stage.assignee_user_id || null,
            assignee_role_id: stage.assignee_role_id || null,
            assignee_type: stage.assignee_role_id ? 'role' : (stage.assignee_user_id ? 'user' : null),
            process_run_stage_id: stage.id || null,
            task_id: stage.task_id || null,
          }));
        }
        const assigneeCombo = buildResolvedAssigneeCombo(nextValues);
        nextValues = { ...nextValues, assignee_combo: assigneeCombo };
        if (module.id === 'tasks') {
          nextValues = normalizeTaskSourceValues(nextValues);
        }
        if (hasAutoNameToggle) {
          nextValues.auto_name_enabled = false;
        }
        const draftValues = getRestorableDraftValues();
        applyProgrammaticValues(draftValues ? { ...nextValues, ...draftValues } : nextValues);
        if (draftValues) formDirtyRef.current = true;
        setInitialRecord(data);
        setLastAppliedProcessTemplateId(data?.process_template_id || null);
      }
    } catch (err: any) {
      messageApi.error(toFaErrorMessage(err, 'خطا در دریافت اطلاعات رکورد'));
    } finally {
      if (withLoading) setLoading(false);
    }
  };

  useEffect(() => {
    if (module.id !== 'production_orders') return;
    const bomId = (watchedValues?.bom_id || formData?.bom_id) as string | undefined;
    if (!bomId || bomId === lastAppliedBomId) return;

    const applyBom = async () => {
      setLoading(true);
      try {
        const { data, error } = await supabase
          .from('production_boms')
          .select('name, grid_materials, product_category, production_stages_draft')
          .eq('id', bomId)
          .single();
        if (error) throw error;

        const payload = {
          grid_materials: data?.grid_materials || [],
          product_category: data?.product_category || null,
          production_stages_draft: data?.production_stages_draft || [],
          name: data?.name || undefined,
        };

        form.setFieldsValue(payload);
        setFormData((prev: any) => ({ ...prev, ...payload, bom_id: bomId }));
        setLastAppliedBomId(bomId);
        messageApi.success('اقلام BOM به سفارش تولید منتقل شد');
      } catch (err: any) {
        console.error(err);
        messageApi.error('دریافت اقلام BOM ناموفق بود');
      } finally {
        setLoading(false);
      }
    };

    if (initialValuesProp?.__skipBomConfirm === true && !lastAppliedBomId) {
      applyBom();
      return;
    }

    if (bomConfirmOpenRef.current === bomId) return;
    bomConfirmOpenRef.current = bomId;

    Modal.confirm({
      title: 'کپی از شناسنامه تولید',
      content: 'جداول سفارش تولید ریست شوند و مقادیر از روی BOM کپی شوند؟',
      okText: 'بله، کپی کن',
      cancelText: 'خیر',
      onOk: async () => {
        await applyBom();
        bomConfirmOpenRef.current = null;
      },
      onCancel: () => {
        setLastAppliedBomId(bomId);
        bomConfirmOpenRef.current = null;
      },
    });
  }, [module.id, watchedValues?.bom_id, lastAppliedBomId, initialValuesProp]);

  useEffect(() => {
    if (!processDraftFieldKey) return;
    const processTemplateId = (watchedValues?.process_template_id || formData?.process_template_id) as string | undefined;
    if (!processTemplateId || processTemplateId === lastAppliedProcessTemplateId) return;

    const applyProcessTemplate = async () => {
      setLoading(true);
      try {
        const currentValues = form.getFieldsValue(true);
        const [{ data: templateRow, error: templateError }, { data: stages, error }] = await Promise.all([
          supabase
            .from('process_templates')
            .select('id, module_id, module_ids')
            .eq('id', processTemplateId)
            .maybeSingle(),
          supabase
            .from('process_template_stages')
            .select('id, stage_name, sort_order, wage, default_assignee_id, default_assignee_role_id, metadata')
            .eq('template_id', processTemplateId)
            .order('sort_order', { ascending: true }),
        ]);
        if (templateError) throw templateError;
        if (error) throw error;

        const targetModuleIds = normalizeProcessTargetModuleIds(templateRow?.module_ids, templateRow?.module_id);
        const inferredProcessLinks = buildProcessLinkMapFromRecord(
          module.id,
          currentValues || {},
          targetModuleIds,
          targetModuleIds.reduce<Record<string, string>>((acc, targetModuleId) => {
            const linkedFieldKey = createProcessLinkedFieldKey(targetModuleId, 'id');
            const linkedRecordId = String(currentValues?.[linkedFieldKey] || formData?.[linkedFieldKey] || '').trim();
            if (linkedRecordId) {
              acc[targetModuleId] = linkedRecordId;
            }
            return acc;
          }, {})
        );

        const mappedDraft = mapProcessTemplateStagesToDraft(processTemplateId, stages || [], {
          targetModuleIds,
          processLinkMap: inferredProcessLinks,
        });

        const payload: Record<string, any> = {
          [processDraftFieldKey]: mappedDraft,
        };
        if (module.id === 'projects') {
          targetModuleIds
            .filter((targetModuleId) => !PROJECT_PROCESS_HIDDEN_LINK_MODULE_IDS.has(targetModuleId))
            .forEach((targetModuleId) => {
              const linkedRecordId = String(inferredProcessLinks[targetModuleId] || '').trim();
              if (linkedRecordId) {
                payload[createProcessLinkedFieldKey(targetModuleId, 'id')] = linkedRecordId;
              }
            });
        }
        form.setFieldsValue(payload);
        setFormData((prev: any) => ({ ...prev, ...payload, process_template_id: processTemplateId }));
        setLastAppliedProcessTemplateId(processTemplateId);
        messageApi.success('مراحل فرآیند از الگو بارگذاری شد');
      } catch (err: any) {
        console.error(err);
        messageApi.error('بارگذاری مراحل فرآیند ناموفق بود');
      } finally {
        setLoading(false);
      }
    };

    const currentValues = watchedValues || formData;
    const currentDraft = Array.isArray((currentValues as any)?.[processDraftFieldKey])
      ? (currentValues as any)[processDraftFieldKey]
      : [];

    if (currentDraft.length === 0) {
      applyProcessTemplate();
      return;
    }
    if (!recordId) {
      setLastAppliedProcessTemplateId(processTemplateId);
      return;
    }

    if (processConfirmOpenRef.current === processTemplateId) return;
    processConfirmOpenRef.current = processTemplateId;

    Modal.confirm({
      title: 'کپی مراحل از الگوی فرآیند',
      content: 'مراحل پیش‌نویس فعلی با مراحل الگوی جدید جایگزین شوند؟',
      okText: 'بله، جایگزین کن',
      cancelText: 'خیر',
      onOk: async () => {
        await applyProcessTemplate();
        processConfirmOpenRef.current = null;
      },
      onCancel: () => {
        setLastAppliedProcessTemplateId(processTemplateId);
        processConfirmOpenRef.current = null;
      },
    });
  }, [module.id, processDraftFieldKey, watchedValues?.process_template_id, lastAppliedProcessTemplateId, formData, recordId]);

  useEffect(() => {
    if (module.id !== 'products') return;
    const currentValues = getLiveFormValues();
    if (!getAutoNameToggleValue(normalizeAutoNameEnabled(currentValues?.auto_name_enabled, false))) return;
    const nextName = buildAutoProductName(currentValues);
    if (!nextName || nextName === currentValues?.name) return;
    form.setFieldValue('name', nextName);
    setFormData((prev: any) => ({ ...prev, name: nextName }));
  }, [module.id, watchedValues, relationOptions, dynamicOptions, formData, form]);

  useEffect(() => {
    if (module.id !== 'production_orders') return;
    const currentValues = getLiveFormValues();
    if (!getAutoNameToggleValue(normalizeAutoNameEnabled(currentValues?.auto_name_enabled, false))) return;
    const nextName = buildAutoProductionOrderName(currentValues);
    if (!nextName || nextName === currentValues?.name) return;
    form.setFieldValue('name', nextName);
    setFormData((prev: any) => ({ ...prev, name: nextName }));
  }, [module.id, watchedValues, relationOptions, dynamicOptions, formData, form]);

  useEffect(() => {
    if (module.id !== 'customers') return;
    const currentValues = getLiveFormValues();
    if (!getAutoNameToggleValue(normalizeAutoNameEnabled(currentValues?.auto_name_enabled, false))) return;
    const nextFullName = buildAutoCustomerName(currentValues);
    if (!nextFullName || nextFullName === currentValues?.full_name) return;
    form.setFieldValue('full_name', nextFullName);
    setFormData((prev: any) => ({ ...prev, full_name: nextFullName }));
  }, [module.id, watchedValues, formData, form]);

  useEffect(() => {
    if (module.id !== 'employees') return;
    const currentValues = getLiveFormValues();
    const nextFullName = buildAutoEmployeeName(currentValues);
    if (!nextFullName || nextFullName === currentValues?.full_name) return;
    form.setFieldValue('full_name', nextFullName);
    setFormData((prev: any) => ({ ...prev, full_name: nextFullName }));
  }, [module.id, watchedValues, formData, form]);

  useEffect(() => {
    if (module.id !== 'marketing_leads' || !visible) return;
    const leadType = String(form.getFieldValue('lead_type') ?? formData?.lead_type ?? '').trim();
    const customerId = String(form.getFieldValue('customer_id') ?? formData?.customer_id ?? '').trim();

    if (leadType !== 'existing_customer' || !customerId) {
      marketingLeadCustomerSyncRef.current = null;
      return;
    }

    const syncKey = `${leadType}:${customerId}`;
    if (marketingLeadCustomerSyncRef.current === syncKey) return;

    let cancelled = false;
    const syncFromCustomer = async () => {
      try {
        const { data, error } = await supabase
          .from('customers')
          .select('id,prefix,first_name,last_name,industry,customer_interests,mobile_1,mobile_2,assistant_phone,email,province,city,address,location')
          .eq('id', customerId)
          .maybeSingle();
        if (cancelled || error || !data) return;

        const patch = {
          prefix: data.prefix || null,
          first_name: data.first_name || '',
          last_name: data.last_name || '',
          industry: data.industry || null,
          customer_interests: Array.isArray(data.customer_interests)
            ? data.customer_interests.filter(Boolean)
            : (typeof data.customer_interests === 'string'
              ? data.customer_interests
                .replace(/\|\s*##\s*\|/g, ',')
                .replace(/\s+-\s+/g, ',')
                .split(/[,،;|\n\r]+/g)
                .map((item: string) => item.trim())
                .filter(Boolean)
              : []),
          mobile: data.mobile_1 || '',
          mobile_2: data.mobile_2 || '',
          assistant_phone: data.assistant_phone || '',
          email: data.email || '',
          province: data.province || null,
          city: data.city || null,
          address: data.address || '',
          location: data.location || null,
        };

        form.setFieldsValue(patch);
        setFormData((prev: any) => ({ ...prev, ...patch }));
        marketingLeadCustomerSyncRef.current = syncKey;
      } catch {
        // keep form usable when sync fails
      }
    };

    void syncFromCustomer();
    return () => {
      cancelled = true;
    };
  }, [form, formData?.customer_id, formData?.lead_type, module.id, visible, watchedValues?.customer_id, watchedValues?.lead_type]);

  useEffect(() => {
    if (module.id !== 'products') return;
    const currentValues = watchedValues || formData;
    const mainUnit = currentValues?.main_unit;
    const subUnit = currentValues?.sub_unit;
    const stock = parseFloat(currentValues?.stock) || 0;
    if (!mainUnit || !subUnit) return;
    const subStock = convertArea(stock, mainUnit, subUnit);
    const currentSubStock = parseFloat(currentValues?.sub_stock);
    if (
      Number.isFinite(subStock) &&
      (!Number.isFinite(currentSubStock) || Math.abs((currentSubStock as number) - subStock) > 0.0005)
    ) {
      form.setFieldValue('sub_stock', subStock);
      setFormData((prev: any) => ({ ...prev, sub_stock: subStock }));
    }
  }, [module.id, watchedValues, formData, form]);

  // --- تابع کمکی: دریافت دیتای خلاصه (Summary) ---
  const getSummaryData = (currentData: any) => {
      const summaryBlock = runtimeBlocks.find(b => b.summaryConfig);
      if (summaryBlock) {
          return calculateSummary(currentData, runtimeBlocks, summaryBlock.summaryConfig);
      }
      // اگر کانفیگ نبود ولی جدول داشتیم، پیش‌فرض جمع بزن (برای BOM)
      if (runtimeBlocks.some(b => b.type === BlockType.TABLE)) {
          return calculateSummary(currentData, runtimeBlocks, {});
      }
      return null;
  };

  const syncProcessTemplateStages = (templateId: string, rawStages: any[]) =>
    syncProcessTemplateStagesShared(supabase, templateId, rawStages);

  // --- ذخیره نهایی ---
  const handleFinish = async (values: any) => {
    if (!canModuleAction(modulePermissions, recordId || isBulkEdit ? 'edit' : 'create')) {
      messageApi.error('دسترسی ثبت اطلاعات در این ماژول را ندارید.');
      return;
    }
    if (relationPopulatePending > 0) {
      messageApi.info('ابتدا به‌روزرسانی فیلدهای مرتبط را تأیید یا رد کنید.');
      return;
    }
    setLoading(true);
    try {
      await waitForMainFileUploads(supabase, module.id);
      for (const field of module.fields) {
        if (field.type === FieldType.IMAGE) {
          const fieldVal = form.getFieldValue(field.key);
          if (fieldVal !== undefined) {
            values = { ...values, [field.key]: fieldVal };
          }
        }
      }
      if (isBulkEdit) {
        values = { ...formData, ...values };
      }
      if (module.id === 'production_orders' && !recordId) {
        values = { ...formData, ...values };
      }
      if (module.id === 'products') {
        const mainUnit = values?.main_unit ?? formData?.main_unit;
        const subUnit = values?.sub_unit ?? formData?.sub_unit;
        const stock = parseFloat(values?.stock ?? formData?.stock ?? 0) || 0;
        if (mainUnit && subUnit) {
          const computedSubStock = convertArea(stock, mainUnit, subUnit);
          if (Number.isFinite(computedSubStock)) {
            values.sub_stock = computedSubStock;
          }
        }
      }
      if (!isBulkEdit) {
        runtimeFields.forEach((field) => {
          const fieldDefault = getImplicitCreateDefaultValue(field);
          if (fieldDefault === undefined) return;
          const currentValue = values?.[field.key];
          if (currentValue === undefined || currentValue === null || currentValue === '') {
            values[field.key] = fieldDefault;
          }
        });
      }
      const authUser = await getCachedAuthUser(supabase);
      const authUserId = authUser?.id || null;
      const assigneeCombo = values?.assignee_combo ?? formData?.assignee_combo;
      if (supportsAssignee) {
        if (assigneeCombo) {
          const { assignee_id, assignee_type } = parseAssigneeCombo(String(assigneeCombo));
          const normalizedType = String(assignee_type || 'user');
          if (normalizedType === 'role' && !supportsRoleAssignee) {
            throw new Error('در این فرم فقط امکان انتخاب مسئول از نوع کاربر وجود دارد.');
          }
          values.assignee_id = normalizedType === 'role' ? null : assignee_id;
          if (normalizedType === 'role' && supportsRoleAssignee) {
            values.assignee_role_id = assignee_id;
          } else if (values?.assignee_role_id !== undefined) {
            values.assignee_role_id = null;
          }
          if (supportsAssigneeType) {
            values.assignee_type = normalizedType;
          }
        } else if (!isBulkEdit) {
          const fallbackAssigneeId = values?.assignee_id || formData?.assignee_id || authUserId;
          if (fallbackAssigneeId) {
            values.assignee_id = fallbackAssigneeId;
            if (supportsAssigneeType && !values?.assignee_type) {
              values.assignee_type = 'user';
            }
          }
        }
      } else {
        delete values.assignee_id;
        delete values.assignee_type;
      }
      if (values?.assignee_combo !== undefined) {
        delete values.assignee_combo;
      }
      if (!supportsAssigneeType && values?.assignee_type !== undefined) {
        delete values.assignee_type;
      }
      if (!supportsRoleAssignee && values?.assignee_role_id !== undefined) {
        delete values.assignee_role_id;
      }
      const productInventoryRows = Array.isArray(values?.product_inventory) ? values.product_inventory : [];
      if (requireInventoryShelf && module.id === 'products') {
        const missingShelf = productInventoryRows.some((row: any) => !row?.shelf_id);
        if (missingShelf) {
          messageApi.error(PRODUCTION_MESSAGES.requireInventoryShelf);
          setLoading(false);
          return;
        }
      }

      if (values?.__requireInventoryShelf !== undefined) {
        delete values.__requireInventoryShelf;
      }
      if (values?.__skipBomConfirm !== undefined) {
        delete values.__skipBomConfirm;
      }

      if (runtimeFields.some((field) => field.key === 'auto_name_enabled')) {
        values.auto_name_enabled = getAutoNameToggleValue(
          normalizeAutoNameEnabled(values.auto_name_enabled, false)
        );
      }

      if (module.id === 'products' && getAutoNameToggleValue(normalizeAutoNameEnabled(values.auto_name_enabled, false))) {
        const nextName = buildAutoProductName(values);
        if (nextName) {
          values.name = nextName;
        }
      }
      if (module.id === 'production_orders' && getAutoNameToggleValue(normalizeAutoNameEnabled(values.auto_name_enabled, false))) {
        const nextName = buildAutoProductionOrderName(values);
        if (nextName) {
          values.name = nextName;
        }
      }
      runtimeFields.forEach((field) => {
        if (!Object.prototype.hasOwnProperty.call(values, field.key)) return;
        const currentValue = values[field.key];

        if (currentValue === '' && (
          field.type === FieldType.RELATION
          || field.type === FieldType.DATE
          || field.type === FieldType.TIME
          || field.type === FieldType.DATETIME
        )) {
          values[field.key] = null;
          return;
        }

        if (field.type === FieldType.MULTI_RELATION) {
          if (!Array.isArray(currentValue) || currentValue.length === 0) {
            values[field.key] = module.id === 'saas_user_announcements' ? [] : null;
          }
          return;
        }

        if (field.type === FieldType.JSON && currentValue === '') {
          delete values[field.key];
        }
      });
      if (module.id === 'tasks') {
        values = normalizeTaskSourceValues(values);
      }
      if (module.id === 'customers') {
        if (getAutoNameToggleValue(normalizeAutoNameEnabled(values.auto_name_enabled, false))) {
          const nextFullName = buildAutoCustomerName(values);
          if (nextFullName) {
            values.full_name = nextFullName;
          }
        }
        const personType = String(values?.person_type || 'real').trim().toLowerCase();
        const referrerModule = String(values?.referrer_module || '').trim().toLowerCase();

        if (personType === 'real') {
          values.legal_name = null;
          values.national_id = null;
          values.registration_number = null;
        } else if (personType === 'legal') {
          values.prefix = null;
          values.birth_date = null;
          values.national_code = null;
        }

        if (!values?.is_employee) {
          values.related_employee_id = null;
        }
        if (referrerModule !== 'customers') {
          values.referrer_customer_id = null;
        }
        if (referrerModule !== 'employees') {
          values.referrer_employee_id = null;
        }
        if (referrerModule !== 'suppliers') {
          values.referrer_supplier_id = null;
        }
        if (!values?.portal_enabled) {
          values.portal_status = values.portal_status || 'disabled';
          if (values.portal_permissions_override === '') {
            delete values.portal_permissions_override;
          }
        }
      }
      if (module.id === 'employees') {
        const nextFullName = buildAutoEmployeeName(values);
        if (nextFullName) {
          values.full_name = nextFullName;
        }
      }
      if (module.id === 'suppliers' && Array.isArray(values?.rank)) {
        values.rank = values.rank.map((item: any) => String(item || '').trim()).filter(Boolean).join(',');
      }
      if (module.id === 'products') {
        delete values.product_inventory;
      }
      if (module.id === 'shelves') {
        delete values.shelf_inventory;
        delete values.shelf_stock_movements;
        delete values.task_shelf_inventory;
        delete values.task_shelf_stock_movements;
      }
      if (module.id === 'production_orders') {
        if (values.grid_materials === undefined) {
          values.grid_materials = formData?.grid_materials || [];
        }
        if (values.production_stages_draft === undefined) {
          values.production_stages_draft = formData?.production_stages_draft || [];
        }
      }
      if (module.id === 'production_boms') {
        if (values.production_stages_draft === undefined) {
          values.production_stages_draft = formData?.production_stages_draft || [];
        }
      }
      if (processDraftFieldKey && values[processDraftFieldKey] === undefined) {
        values[processDraftFieldKey] = formData?.[processDraftFieldKey] || [];
      }
      if (module.id === 'projects') {
        projectProcessLinkedFields.forEach(({ field }) => {
          delete values[field.key];
        });
      }
      const tagsFieldKey = runtimeFields.find((field) => field.type === FieldType.TAGS)?.key || null;
      const hasInlineTagsDraft = !!tagsFieldKey && Array.isArray(formData?.[tagsFieldKey]);
      const selectedTags = hasInlineTagsDraft ? (formData?.[tagsFieldKey] || []) : [];
      if (tagsFieldKey && values[tagsFieldKey] !== undefined) {
        delete values[tagsFieldKey];
      }
      const templateStagesPreview = module.id === 'process_templates'
        ? (Array.isArray(values.template_stages_preview)
          ? values.template_stages_preview
          : (Array.isArray(formData?.template_stages_preview) ? formData.template_stages_preview : []))
        : [];
      if (values.template_stages_preview !== undefined) {
        delete values.template_stages_preview;
      }
      if (values.run_stages_preview !== undefined) {
        delete values.run_stages_preview;
      }
      let summaryData = getSummaryData(formData);
      const summaryBlock = runtimeBlocks.find(b => b.summaryConfig);

      // تزریق مقادیر محاسباتی به دیتای ارسالی
      if (summaryData && summaryBlock?.summaryConfig?.fieldMapping) {
          const mapping = summaryBlock.summaryConfig.fieldMapping;
          if (mapping.total && summaryData.total !== undefined) values[mapping.total] = summaryData.total;
          if (mapping.received && summaryData.received !== undefined) values[mapping.received] = summaryData.received;
          if (mapping.remaining && summaryData.remaining !== undefined) values[mapping.remaining] = summaryData.remaining;
      } else if (summaryData && (module.id === 'products' || module.id === 'production_boms' || module.id === 'production_orders')) {
          values['production_cost'] = summaryData.total;
      }
      if (module.id === 'invoices' || module.id === 'purchase_invoices') {
        const discountType = String(formData?.global_discount_type || values?.global_discount_type || '').trim().toLowerCase();
        values.global_discount_type = discountType === 'percent' ? 'percent' : 'amount';
        values.global_discount_value = Math.max(0, Number(formData?.global_discount_value ?? values?.global_discount_value ?? 0) || 0);
      }
      if (module.id === 'invoices') {
        const currentCustomer = String(values.customer_id || '');
        const selectionCustomer = formData.__club_selection_customer ?? initialRecord?.customer_id;
        const selections: string[] = selectionCustomer === currentCustomer
          ? formData.club_discount_selections || [] : [];
        if (selections.length || initialRecord?.club_discount_selections?.length) {
          values.club_discount_selections = selections;
        }
        if (initialRecord?.loyalty_discount_code_id && initialRecord.customer_id !== currentCustomer) {
          values.loyalty_discount_code = null;
          values.loyalty_discount_code_id = null;
          values.loyalty_discount_amount = 0;
          if (Number(values.global_discount_value) === Number(initialRecord.loyalty_discount_amount)) values.global_discount_value = 0;
        }
        if (selections.length) {
          const { calculation } = await fetchInvoiceClubCheckout(currentCustomer, recordId || undefined, {
            ...values,
            club_discount_selections: selections,
            invoiceItems: values.invoiceItems || formData.invoiceItems || [],
            payments: values.payments || formData.payments || [],
            global_discount_type: values.global_discount_type,
            global_discount_value: values.global_discount_value,
          });
          if (!calculation || calculation.issues.length) {
            throw new Error(calculation?.issues[0]?.message || 'بررسی پاداش فاکتور انجام نشد.');
          }
          values.total_invoice_amount = calculation.total;
          if (summaryData) {
            summaryData.total = calculation.total;
            values.remaining_balance = calculation.total - Number(summaryData.received || 0);
          }
        } else if (initialRecord?.club_discount_snapshot && !initialRecord.taxpayer_financial_snapshot) {
          summaryData = getSummaryData({ ...formData, ...values, club_discount_snapshot: null });
          if (summaryData) {
            values.total_invoice_amount = summaryData.total;
            values.remaining_balance = summaryData.remaining;
          }
        }
        delete values.__club_selection_customer;
        delete values.club_discount_snapshot;
        delete values.taxpayer_financial_snapshot;
      }
      if (module.id === 'tasks') {
        const previousTask = initialRecord || initialValues;
        if (recordId && values.status && previousTask.status !== values.status && canFieldAction(modulePermissions, 'status', 'edit')) {
          await assertTaskStatusChangeAllowed(recordId, previousTask, String(values.status));
        }
        values = attachTaskCompletionIfNeeded(values, {
          previousCompletedAt: initialRecord?.completed_at ?? null,
          previousStatus: initialRecord?.status ?? null,
          previousStartDate: initialRecord?.start_date ?? null,
          previousDueDate: initialRecord?.due_date ?? null,
          previousActualStartAt: initialRecord?.actual_start_at ?? null,
          previousActualEndAt: initialRecord?.actual_end_at ?? null,
        }) as any;
      }
      if (module.id === 'process_templates') {
        values = syncProcessTemplateTargetModules(values);
      }
      const moduleValidationError = validateModuleFormValues(module.id, values, relationOptions);
      if (moduleValidationError) {
        messageApi.error(moduleValidationError);
        return;
      }
      values = transformModulePayloadForSave(module.id, values, relationOptions);

      if (module.id === 'invoices' || module.id === 'purchase_invoices') {
        const confirmedAllocation = confirmedInvoicePaymentAllocationRef.current;
        if (confirmedAllocation) {
          values.payments = confirmedAllocation.plan.sourcePayments;
        } else {
          const allocationGroupKey =
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? crypto.randomUUID()
              : `allocation_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
          const overflowPlan = buildInvoicePaymentOverflowPlan({
            totalAmount: Number(summaryData?.total ?? values?.total_invoice_amount ?? 0),
            previousPayments: Array.isArray(initialRecord?.payments) ? initialRecord.payments : [],
            nextPayments: Array.isArray(values?.payments) ? values.payments : [],
            allocationGroupKey,
          });
          if (overflowPlan) {
            const partyId = String(
              module.id === 'invoices' ? values?.customer_id : values?.supplier_id
            ).trim();
            if (!partyId) throw new Error('طرف حساب فاکتور برای تخصیص اضافه‌مبلغ مشخص نیست.');
            setPendingInvoicePaymentAllocation({
              values: { ...values },
              plan: overflowPlan,
              allocationGroupKey,
              partyId,
            });
            return;
          }
        }
      }

      const deniedClear = Object.entries(values).find(([key, value]) =>
        (recordId || isBulkEdit) && value !== undefined
        && canFieldAction(modulePermissions, key, 'edit')
        && !canWriteFieldValue(modulePermissions, key, value, false)
        && JSON.stringify(value ?? null) !== JSON.stringify(initialRecord?.[key] ?? null));
      if (deniedClear) {
        throw new Error(`اجازهٔ پاک‌کردن مقدار «${getFieldLabelFa(runtimeFields.find((field) => field.key === deniedClear[0]), { moduleId: module.id, fieldKey: deniedClear[0] })}» را ندارید.`);
      }
      values = Object.fromEntries(Object.entries(values).filter(([key, value]) =>
        canWriteFieldValue(modulePermissions, key, value, !recordId && !isBulkEdit)));
      if (onSave) {
        await onSave(values, {
          productInventory: productInventoryRows,
          templateStagesPreview,
          selectedTags,
          invoicePaymentAllocation: confirmedInvoicePaymentAllocationRef.current || undefined,
        });
        await persistStagedMainRecordFiles(supabase, module.id, resolveInvoiceStorageTable(module.id, module.table), String(values.image_url || ''), recordId);
        confirmedInvoicePaymentAllocationRef.current = null;
        clearSmartFormDraft(draftKey);
        formDirtyRef.current = false;
      } else {
        let feedbackCreatedRecord: Record<string, any> | null = null;
        let customerClubCreditResolution: number | null | undefined;
        const personModuleMap = {
          customers: { entityType: 'customer', table: 'customers', links: ['linked_supplier_id', 'linked_employee_id'] },
          suppliers: { entityType: 'supplier', table: 'suppliers', links: ['linked_customer_id', 'linked_employee_id'] },
          employees: { entityType: 'employee', table: 'employees', links: ['linked_customer_id', 'linked_supplier_id'] },
        } as const;
        const personModule = personModuleMap[module.id as keyof typeof personModuleMap];
        if (personModule) {
          const linkedRoleByField: Record<string, CustomerClubCreditCandidate['moduleId']> = {
            linked_customer_id: 'customers',
            linked_supplier_id: 'suppliers',
            linked_employee_id: 'employees',
          };
          const ownAmount = Number(values?.loyalty_credit_balance ?? initialRecord?.loyalty_credit_balance ?? 0);
          const candidates: CustomerClubCreditCandidate[] = recordId
            ? [{
              moduleId: module.id as CustomerClubCreditCandidate['moduleId'],
              recordId,
              roleLabel: module.id === 'customers' ? 'مشتری' : module.id === 'suppliers' ? 'تأمین‌کننده' : 'کارمند',
              amount: Number.isFinite(ownAmount) ? ownAmount : 0,
            }]
            : [];
          for (const linkField of personModule.links) {
            const linkedRecordId = String(values?.[linkField] ?? initialRecord?.[linkField] ?? '').trim();
            const linkedModuleId = linkedRoleByField[linkField];
            if (!linkedRecordId || !linkedModuleId) continue;
            const linkedTable = linkedModuleId === 'customers' ? 'customers' : linkedModuleId === 'suppliers' ? 'suppliers' : 'employees';
            const { data: linkedRecord, error: linkedRecordError } = await supabase
              .from(linkedTable)
              .select('id, loyalty_credit_balance')
              .eq('id', linkedRecordId)
              .maybeSingle();
            if (linkedRecordError) throw linkedRecordError;
            if (!linkedRecord?.id) continue;
            candidates.push({
              moduleId: linkedModuleId,
              recordId: String(linkedRecord.id),
              roleLabel: linkedModuleId === 'customers' ? 'مشتری' : linkedModuleId === 'suppliers' ? 'تأمین‌کننده' : 'کارمند',
              amount: Number(linkedRecord.loyalty_credit_balance || 0),
            });
          }
          const nonZeroAmounts = candidates.map((candidate) => candidate.amount).filter((amount) => amount !== 0);
          const hasConflict = nonZeroAmounts.length > 1 && new Set(nonZeroAmounts.map((amount) => String(amount))).size > 1;
          if (hasConflict) {
            let resolvedAmount = candidates[0]?.amount || 0;
            customerClubCreditResolution = await new Promise<number | null>((resolve) => {
              Modal.confirm({
                title: 'هماهنگ‌سازی اعتبار باشگاه مشتریان',
                width: 620,
                content: <CustomerClubCreditConflictOptions candidates={candidates} onAmountChange={(amount) => { resolvedAmount = amount; }} />,
                okText: 'ثبت اعتبار نهایی',
                cancelText: 'انصراف',
                onOk: () => resolve(resolvedAmount),
                onCancel: () => resolve(null),
              });
            });
            if (customerClubCreditResolution === null) return;
          }
        }
        const userId = authUserId;
        const withAuditFields = (payload: Record<string, any>, mode: 'create' | 'update') => {
          if (!userId) return { ...payload };
          return mode === 'create'
            ? { ...payload, created_by: payload.created_by ?? userId, updated_by: payload.updated_by ?? userId }
            : { ...payload, updated_by: userId };
        };
        const persistWithAuditFallback = async (mode: 'create' | 'update', payload: Record<string, any>, targetRecordId?: string) => {
          const storageTable = resolveInvoiceStorageTable(module.id, module.table);
          if (mode === 'create' && supportsSystemCode(module.id) && !payload.system_code) {
            payload.system_code = await buildClientFallbackSystemCode(supabase, module.id, storageTable);
          }
          let writablePayload = { ...payload };
          let auditedPayload = withAuditFields(writablePayload, mode);
          if (mode === 'update' && targetRecordId) {
            const write = async (patch: Record<string, any>) => {
              const query = supabase.from(storageTable).update(patch).eq('id', targetRecordId);
              if (module.id !== 'tasks') return await query;
              const result = await query.select('id').single();
              return { ...result, data: null };
            };
            let result = await write(auditedPayload);
            if (result.error && isMissingAuditColumnError(result.error)) {
              result = await write(writablePayload);
            }
            while (result.error && isMissingColumnLikeError(result.error)) {
              const missingColumn = extractMissingColumnName(result.error);
              const nextPayload = omitColumnIfPresent(writablePayload, missingColumn);
              if (nextPayload === writablePayload) break;
              writablePayload = nextPayload;
              auditedPayload = withAuditFields(writablePayload, mode);
              result = await write(auditedPayload);
              if (result.error && isMissingAuditColumnError(result.error)) {
                result = await write(writablePayload);
              }
            }
            return result;
          }

          let insertResult = await supabase
            .from(storageTable)
            .insert(auditedPayload)
            .select('id')
            .single();
          if (insertResult.error && isMissingAuditColumnError(insertResult.error)) {
            insertResult = await supabase
              .from(storageTable)
              .insert(writablePayload)
              .select('id')
              .single();
          }
          while (insertResult.error && isMissingColumnLikeError(insertResult.error)) {
            const missingColumn = extractMissingColumnName(insertResult.error);
            const nextPayload = omitColumnIfPresent(writablePayload, missingColumn);
            if (nextPayload === writablePayload) break;
            writablePayload = nextPayload;
            auditedPayload = withAuditFields(writablePayload, mode);
            insertResult = await supabase
              .from(storageTable)
              .insert(auditedPayload)
              .select('id')
              .single();
            if (insertResult.error && isMissingAuditColumnError(insertResult.error)) {
              insertResult = await supabase
                .from(storageTable)
                .insert(writablePayload)
                .select('id')
                .single();
            }
          }
          for (
            let attempt = 0;
            insertResult.error
            && supportsSystemCode(module.id)
            && (isStatementTimeoutError(insertResult.error) || isDuplicateSystemCodeError(insertResult.error))
            && attempt < 3;
            attempt += 1
          ) {
            const fallbackSystemCode = await buildClientFallbackSystemCode(supabase, module.id, storageTable);
            const payloadWithSystemCode = { ...writablePayload, system_code: fallbackSystemCode };
            const auditedPayloadWithSystemCode = withAuditFields(payloadWithSystemCode, mode);

            insertResult = await supabase
              .from(storageTable)
              .insert(auditedPayloadWithSystemCode)
              .select('id')
              .single();

            if (insertResult.error && isMissingAuditColumnError(insertResult.error)) {
              insertResult = await supabase
                .from(storageTable)
                .insert(payloadWithSystemCode)
                .select('id')
                .single();
            }
          }
          if (insertResult.error && module.id === 'suppliers') {
            let minimalPayload = buildMinimalSupplierPayload(writablePayload);
            let minimalAuditedPayload = withAuditFields(minimalPayload, mode);
            let minimalInsertResult = await supabase
              .from(module.table)
              .insert(minimalAuditedPayload)
              .select('id')
              .single();
            if (minimalInsertResult.error && isMissingAuditColumnError(minimalInsertResult.error)) {
              minimalInsertResult = await supabase
                .from(module.table)
                .insert(minimalPayload)
                .select('id')
                .single();
            }
            while (minimalInsertResult.error && isMissingColumnLikeError(minimalInsertResult.error)) {
              const missingColumn = extractMissingColumnName(minimalInsertResult.error);
              const nextPayload = omitColumnIfPresent(minimalPayload, missingColumn);
              if (nextPayload === minimalPayload) break;
              minimalPayload = nextPayload;
              minimalAuditedPayload = withAuditFields(minimalPayload, mode);
              minimalInsertResult = await supabase
                .from(module.table)
                .insert(minimalAuditedPayload)
                .select('id')
                .single();
              if (minimalInsertResult.error && isMissingAuditColumnError(minimalInsertResult.error)) {
                minimalInsertResult = await supabase
                  .from(module.table)
                  .insert(minimalPayload)
                  .select('id')
                  .single();
              }
            }
            if (!minimalInsertResult.error) {
              insertResult = minimalInsertResult as any;
            }
          }
          return insertResult;
        };
        const synchronizeCustomerClubCredit = async (persistedRecordId: string) => {
          if (!personModule) return;
          if (customerClubCreditResolution !== undefined && customerClubCreditResolution !== null) {
            const { error } = await supabase.rpc('reconcile_customer_club_credit', {
              p_entity_type: personModule.entityType,
              p_entity_id: persistedRecordId,
              p_target_amount: customerClubCreditResolution,
            });
            if (error) throw error;
            return;
          }
          const { error } = await supabase.rpc('sync_customer_club_credit_group', {
            p_entity_type: personModule.entityType,
            p_entity_id: persistedRecordId,
          });
          if (error && !isMissingColumnLikeError(error)) throw error;
        };
        const applyConditionedCustomerClubRewards = async (invoiceId?: string | null) => {
          if (module.id !== 'invoices' || !invoiceId) return;
          const rewardSourceTypes = [
            'conditioned_cashback_reward',
            'conditioned_first_purchase_reward',
            'conditioned_referral_reward',
          ];
          const customerId = String(values?.customer_id || '').trim();
          const previousCustomerId = String(initialRecord?.customer_id || '').trim();
          const { data: existingRewardRows, error: existingRewardsError } = await supabase
            .from('customer_loyalty_ledger')
            .select('customer_id')
            .eq('source_table', 'invoices')
            .eq('source_record_id', invoiceId)
            .in('source_type', rewardSourceTypes);
          if (existingRewardsError) throw existingRewardsError;

          const { error: cleanupError } = await supabase
            .from('customer_loyalty_ledger')
            .delete()
            .eq('source_table', 'invoices')
            .eq('source_record_id', invoiceId)
            .in('source_type', rewardSourceTypes);
          if (cleanupError) throw cleanupError;
          // معرف می‌تواند کارمند یا تأمین‌کننده باشد. رکوردهای این دو نقش در
          // دفتر مرکزی اعتبار نگهداری می‌شوند، اما کلید منبع همان فاکتور است.
          const { error: entityCleanupError } = await supabase
            .from('customer_club_entity_credits')
            .delete()
            .eq('source_table', 'invoices')
            .eq('source_record_id', invoiceId)
            .in('source_type', rewardSourceTypes);
          if (entityCleanupError && !isMissingColumnLikeError(entityCleanupError)) throw entityCleanupError;
          if (previousCustomerId) {
            await supabase.rpc('sync_customer_loyalty_balance', { p_customer_id: previousCustomerId });
          }
          for (const row of existingRewardRows || []) {
            const ledgerCustomerId = String((row as any)?.customer_id || '').trim();
            if (ledgerCustomerId && ledgerCustomerId !== previousCustomerId) {
              await supabase.rpc('sync_customer_loyalty_balance', { p_customer_id: ledgerCustomerId });
            }
          }

          if (!customerId || !isCustomerPurchaseStatus(values?.status ?? initialRecord?.status)) return;
          const { data: customerRecord, error: customerError } = await supabase
            .from('customers')
            .select('*')
            .eq('id', customerId)
            .maybeSingle();
          if (customerError) throw customerError;
          if (!customerRecord?.org_id) return;

          const invoiceDate = String(values?.invoice_date || initialRecord?.invoice_date || new Date().toISOString().slice(0, 10)).slice(0, 10);
          const { data: ruleRows, error: rulesError } = await supabase
            .from('customer_loyalty_rules')
            .select('*')
            .eq('is_active', true)
            .in('rule_type', ['cashback', 'first_purchase', 'referral']);
          if (rulesError) throw rulesError;

          const candidateRules = (ruleRows || []).filter((rule: any) => {
            if (rule?.config?.timing != null) return false;
            if (rule?.config?.invoice_conditions != null) return false;
            const conditionsAll = Array.isArray(rule?.conditions_all) ? rule.conditions_all : [];
            const conditionsAny = Array.isArray(rule?.conditions_any) ? rule.conditions_any : [];
            if (conditionsAll.length === 0 && conditionsAny.length === 0) return false;
            if (rule?.starts_at && String(rule.starts_at) > invoiceDate) return false;
            if (rule?.ends_at && String(rule.ends_at) < invoiceDate) return false;
            return true;
          });
          if (candidateRules.length === 0) return;

          let hasPriorPurchase: boolean | null = null;
          const syncedCustomerIds = new Set<string>();
          for (const rule of candidateRules as any[]) {
            const conditionsAll = Array.isArray(rule?.conditions_all) ? rule.conditions_all : [];
            const conditionsAny = Array.isArray(rule?.conditions_any) ? rule.conditions_any : [];
            const conditionMatched = await evaluateWorkflowConditions({
              conditionsAll,
              conditionsAny,
              currentRecord: customerRecord,
              moduleId: 'customers',
            });
            if (!conditionMatched) continue;

            if (rule.rule_type === 'first_purchase') {
              if (Number(customerRecord.previous_system_purchase_count || 0) > 0) continue;
              if (hasPriorPurchase === null) {
                let priorPurchaseQuery = supabase
                  .from('invoices')
                  .select('id', { count: 'exact', head: true })
                  .eq('customer_id', customerId)
                  .or('status.is.null,status.not.in.(created,proforma,canceled,cancelled)');
                if (invoiceId) priorPurchaseQuery = priorPurchaseQuery.neq('id', invoiceId);
                const { count: priorPurchaseCount, error: priorError } = await priorPurchaseQuery;
                if (priorError) throw priorError;
                hasPriorPurchase = Number(priorPurchaseCount || 0) > 0;
              }
              if (hasPriorPurchase) continue;
            }

            const referrerModule = String(customerRecord.referrer_module || '').trim().toLowerCase();
            const targetModuleId = rule.rule_type === 'referral'
              ? referrerModule
              : 'customers';
            const targetRecordId = rule.rule_type === 'referral'
              ? referrerModule === 'customers'
                ? String(customerRecord.referrer_customer_id || '').trim()
                : referrerModule === 'employees'
                  ? String(customerRecord.referrer_employee_id || '').trim()
                  : referrerModule === 'suppliers'
                    ? String(customerRecord.referrer_supplier_id || '').trim()
                    : ''
              : customerId;
            if (!targetRecordId || !['customers', 'employees', 'suppliers'].includes(targetModuleId)) continue;

            const amount = resolveCustomerClubAmount({
              baseAmount: values?.total_invoice_amount ?? summaryData?.total ?? 0,
              type: rule.reward_type === 'percent' ? 'percent' : 'amount',
              amount: rule.reward_amount,
              percent: rule.reward_percent,
              maxAmount: rule.max_reward_amount,
            });
            if (amount <= 0) continue;

            const sourceType = `conditioned_${rule.rule_type}_reward`;
            if (targetModuleId === 'customers') {
              const { error: ledgerError } = await supabase
                .from('customer_loyalty_ledger')
                .upsert([{
                org_id: customerRecord.org_id,
                customer_id: targetRecordId,
                rule_id: rule.id,
                entry_type: 'credit',
                source_type: sourceType,
                source_table: 'invoices',
                source_record_id: invoiceId,
                amount,
                effective_date: invoiceDate,
                idempotency_key: `${sourceType}:${rule.id}:${invoiceId}`,
                description: rule.rule_type === 'referral' ? 'پاداش معرفی مشتری' : rule.rule_type === 'first_purchase' ? 'هدیه اولین خرید' : 'کش‌بک باشگاه مشتریان',
                metadata: {
                  invoice_id: invoiceId,
                  customer_id: customerId,
                  conditioned: true,
                },
                }], { onConflict: 'org_id,idempotency_key' });
              if (ledgerError) throw ledgerError;
              syncedCustomerIds.add(targetRecordId);
            } else {
              const { error: entityCreditError } = await supabase.rpc('record_customer_club_entity_credit', {
                p_recipient_module_id: targetModuleId,
                p_recipient_record_id: targetRecordId,
                p_rule_id: rule.id,
                p_entry_type: 'credit',
                p_source_type: sourceType,
                p_source_table: 'invoices',
                p_source_record_id: invoiceId,
                p_amount: amount,
                p_effective_date: invoiceDate,
                p_idempotency_key: `${sourceType}:${rule.id}:${invoiceId}`,
                p_description: 'پاداش معرفی مشتری',
                p_metadata: { invoice_id: invoiceId, customer_id: customerId, conditioned: true },
              });
              if (entityCreditError) throw entityCreditError;
            }
          }

          for (const syncCustomerId of syncedCustomerIds) {
            await supabase.rpc('sync_customer_loyalty_balance', { p_customer_id: syncCustomerId });
          }
        };

        if (recordId) {
          const { error: updateError } = await persistWithAuditFallback('update', values, recordId);
          if (updateError) throw updateError;
          const previousTask = initialRecord || initialValues;
          if (module.id === 'tasks' && values.status && values.status !== previousTask.status) {
            await reconcileTaskStatusUpdate({ ...previousTask, ...values, id: recordId }, previousTask);
          }
          await synchronizeCustomerClubCredit(recordId);
          if (hasInlineTagsDraft) {
            await syncRecordTags(supabase, module.id, recordId, selectedTags);
          }
          if (module.id === 'process_templates') {
            await syncProcessTemplateStages(recordId, templateStagesPreview);
          }
          if (module.id === 'price_lists') {
            await syncDefaultPriceListItemsToProducts(supabase, {
              status: values?.status ?? initialRecord?.status,
              active: values?.active ?? initialRecord?.active,
              items: Array.isArray(values?.items) ? values.items : initialRecord?.items,
            });
          }

          if (module.id === 'invoices' || module.id === 'purchase_invoices') {
            const confirmedAllocation = confirmedInvoicePaymentAllocationRef.current;
            if (confirmedAllocation) {
              await applyInvoicePaymentAllocation({
                supabase: supabase as any,
                moduleId: module.id,
                sourceInvoiceId: recordId,
                sourceRowKey: confirmedAllocation.plan.segments[0]?.sourceRowKey || '',
                sourcePayments: confirmedAllocation.plan.sourcePayments,
                allocationGroupKey: confirmedAllocation.allocationGroupKey,
                allocations: confirmedAllocation.allocations,
                plan: confirmedAllocation.plan,
              });
            }
            await applyInvoiceFinalizationInventory({
              supabase: supabase as any,
              moduleId: module.id,
              recordId,
              previousStatus: initialRecord?.status ?? null,
              nextStatus: values?.status ?? initialRecord?.status ?? null,
              invoiceItems: values?.invoiceItems ?? initialRecord?.invoiceItems ?? [],
              userId,
            });
            if (module.id === 'invoices') {
              await applyConditionedCustomerClubRewards(recordId);
              await syncCustomerLevelsByInvoiceCustomers({
                supabase: supabase as any,
                customerIds: [initialRecord?.customer_id, values?.customer_id],
              });
            }
          }

          const changes: any[] = [];
          const compareKeys = new Set<string>([...Object.keys(values || {}), ...Object.keys(initialRecord || {})]);
          compareKeys.forEach((key) => {
            const before = initialRecord?.[key];
            const after = values?.[key];
            const beforeStr = JSON.stringify(before ?? null);
            const afterStr = JSON.stringify(after ?? null);
            if (beforeStr !== afterStr) {
              const matchedField = runtimeFields.find(f => f.key === key);
              const fieldLabel = getFieldLabelFa(matchedField, { moduleId: module.id, fallback: key });
              changes.push({
                module_id: module.id,
                record_id: recordId,
                action: 'update',
                field_name: key,
                field_label: fieldLabel,
                old_value: before ?? null,
                new_value: after ?? null,
                user_id: userId,
                record_title: values?.name || values?.title || values?.system_code || null,
              });
            }
          });

          if (changes.length > 0) {
            try {
              for (const change of changes) {
                await insertRecordActivity({
                  supabase,
                  moduleId: change.module_id,
                  recordId: change.record_id,
                  action: change.action,
                  fieldName: change.field_name,
                  fieldLabel: change.field_label,
                  oldValue: change.old_value,
                  newValue: change.new_value,
                  userId: change.user_id,
                  recordTitle: change.record_title,
                });
              }
            } catch (err) {
              console.warn('Changelog insert failed:', err);
            }
          }
        } else {
          const { data: inserted, error } = await persistWithAuditFallback('create', values);
          if (error) throw error;

          if (inserted?.id) {
            await persistStagedMainRecordFiles(supabase, module.id, resolveInvoiceStorageTable(module.id, module.table), String(values.image_url || ''), String(inserted.id));
            await synchronizeCustomerClubCredit(String(inserted.id));
            if (hasInlineTagsDraft) {
              await syncRecordTags(supabase, module.id, String(inserted.id), selectedTags);
            }
            if (module.id === 'process_templates') {
              await syncProcessTemplateStages(inserted.id, templateStagesPreview);
            }
            if (module.id === 'price_lists') {
              await syncDefaultPriceListItemsToProducts(supabase, {
                status: values?.status ?? 'active',
                active: values?.active,
                items: values?.items,
              });
            }
            if (module.id === 'invoices' || module.id === 'purchase_invoices') {
              const confirmedAllocation = confirmedInvoicePaymentAllocationRef.current;
              if (confirmedAllocation) {
                await applyInvoicePaymentAllocation({
                  supabase: supabase as any,
                  moduleId: module.id,
                  sourceInvoiceId: String(inserted.id),
                  sourceRowKey: confirmedAllocation.plan.segments[0]?.sourceRowKey || '',
                  sourcePayments: confirmedAllocation.plan.sourcePayments,
                  allocationGroupKey: confirmedAllocation.allocationGroupKey,
                  allocations: confirmedAllocation.allocations,
                  plan: confirmedAllocation.plan,
                });
              }
              await applyInvoiceFinalizationInventory({
                supabase: supabase as any,
                moduleId: module.id,
                recordId: inserted.id,
                previousStatus: null,
                nextStatus: values?.status ?? null,
                invoiceItems: values?.invoiceItems ?? [],
                userId,
              });
            if (module.id === 'invoices') {
              await applyConditionedCustomerClubRewards(String(inserted.id));
              await syncCustomerLevelsByInvoiceCustomers({
                supabase: supabase as any,
                customerIds: [values?.customer_id],
                });
              }
            }
            if (module.id === 'production_orders') {
              const postPayload: any = {};
              if (values?.grid_materials !== undefined) postPayload.grid_materials = values.grid_materials;
              if (values?.production_stages_draft !== undefined) postPayload.production_stages_draft = values.production_stages_draft;
              if (Object.keys(postPayload).length > 0) {
                const { error: postUpdateError } = await supabase.from(module.table).update(postPayload).eq('id', inserted.id);
                if (postUpdateError) throw postUpdateError;
              }
            }
            try {
              await insertRecordActivity({
                supabase,
                moduleId: module.id,
                recordId: inserted.id,
                action: 'create',
                userId,
                recordTitle: values?.name || values?.title || values?.system_code || null,
              });
            } catch (err) {
              console.warn('Changelog insert failed:', err);
            }
          }
          feedbackCreatedRecord = inserted?.id ? { ...values, ...inserted } : null;
          onPersisted?.({ id: inserted?.id ?? null, values });
        }

        if (feedbackCreatedRecord) showRecordCreatedFeedback(module, feedbackCreatedRecord);
        else messageApi.success('تغییرات ذخیره شد');
        confirmedInvoicePaymentAllocationRef.current = null;
        clearSmartFormDraft(draftKey);
        formDirtyRef.current = false;
        onCancel();
      }
    } catch (err: any) {
      const baseMessage = toFaErrorMessage(err, 'ثبت اطلاعات ناموفق بود');
      const debugText = buildErrorDebugText(err);
      if (module.id === 'suppliers' && debugText) {
        messageApi.error(`${baseMessage}\n${debugText}`);
      } else {
        messageApi.error(baseMessage);
      }
      if (module.id === 'suppliers') {
        console.error('Supplier create/update failed:', {
          moduleId: module.id,
          error: err,
          debugText,
        });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleValuesChange = (changedValues: any, allValues: any) => {
    if (!suppressDraftPersistRef.current) {
      formDirtyRef.current = true;
    }
    if (module.id === 'invoices' && Object.prototype.hasOwnProperty.call(changedValues || {}, 'customer_id')) {
      setInvoiceClubCalculation(undefined);
      allValues = { ...allValues, club_discount_selections: [], __club_selection_customer: String(changedValues.customer_id || '') };
    }
    if (module.id === 'tasks' && Object.prototype.hasOwnProperty.call(changedValues || {}, 'related_to_module')) {
      const nextModuleId = String(changedValues?.related_to_module || '').trim();
      const resetPatch: Record<string, any> = { source_record_id: null, source_module_id: nextModuleId || null };
      form.setFieldsValue(resetPatch);
      setRelationOptions((prev) => ({ ...prev, source_record_id: [] }));
      if (nextModuleId) {
        void fetchTaskSourceRecordOptions(supabase, nextModuleId).then((nextOptions) => {
          setRelationOptions((prev) => ({ ...prev, source_record_id: nextOptions }));
        }).catch((error) => {
          if (!isAbortLikeError(error)) {
            console.warn('Could not load task source record options', error);
          }
        });
      }
      allValues = { ...allValues, ...resetPatch };
    }
    if (
      module.id === 'sales_return_invoices'
      && !recordId
      && Object.prototype.hasOwnProperty.call(changedValues || {}, 'source_invoice_id')
    ) {
      const sourceInvoiceId = String(changedValues?.source_invoice_id || '').trim();
      if (!sourceInvoiceId) {
        const resetPatch = { customer_id: null, invoiceItems: [] };
        form.setFieldsValue(resetPatch);
        allValues = { ...allValues, ...resetPatch };
      } else {
        // RLS تضمین می‌کند فقط فاکتور همان سازمان قابل خواندن است. تمام داده‌های
        // ردیف (از جمله توضیح، ابعاد و تاریخ‌ها) کپی می‌شوند تا در آیکون‌های ردیف
        // برگشت نیز بدون از دست رفتن اطلاعات دیده شوند.
        void Promise.resolve(supabase
          .from('invoices')
          .select('customer_id, invoiceItems')
          .eq('id', sourceInvoiceId)
          .neq('taxpayer_invoice_subject', '4')
          .maybeSingle())
          .then(({ data, error }) => {
            if (error) throw error;
            if (!data) {
              messageApi.error('فاکتور فروش اصلی یافت نشد یا قابل استفاده نیست.');
              return;
            }
            const copiedItems = (Array.isArray(data.invoiceItems) ? data.invoiceItems : []).map((item: any) => ({
              ...item,
              row_key: typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                ? crypto.randomUUID()
                : `return-row-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
            }));
            const sourcePatch = { customer_id: data.customer_id || null, invoiceItems: copiedItems };
            form.setFieldsValue(sourcePatch);
            setFormData((previous: any) => ({ ...previous, ...sourcePatch }));
          })
          .catch((error: unknown) => {
            console.warn('Could not load the source sales invoice for return', error);
            messageApi.error(toFaErrorMessage(error, 'بارگذاری اقلام فاکتور فروش اصلی ناموفق بود.'));
          });
      }
    }
    if (module.id === 'process_templates' && Object.prototype.hasOwnProperty.call(changedValues || {}, 'module_ids')) {
      const syncedValues = syncProcessTemplateTargetModules(allValues || {});
      form.setFieldsValue({ module_ids: syncedValues.module_ids, module_id: syncedValues.module_id });
      allValues = { ...allValues, module_ids: syncedValues.module_ids, module_id: syncedValues.module_id };
    }
    const modulePatch = buildModuleOnChangePatch(module.id, allValues || {}, relationOptions);
    if (modulePatch && Object.keys(modulePatch).length > 0) {
      form.setFieldsValue(modulePatch);
      allValues = { ...allValues, ...modulePatch };
    }
    let cleanedValues = Object.fromEntries(
      Object.entries(allValues || {}).filter(([, value]) => value !== undefined)
    );
      const autoNameField = runtimeFields.find((field) => field.key === 'auto_name_enabled');
    if (autoNameField) {
      cleanedValues[autoNameField.key] = normalizeAutoNameEnabled(
        form.getFieldValue(autoNameField.key),
        normalizeAutoNameEnabled((formData as any)?.[autoNameField.key], false)
      );
    }
    if (module.id === 'tasks') {
      cleanedValues = normalizeTaskSourceValues(cleanedValues);
    }
    if (module.id === 'process_templates') {
      cleanedValues = syncProcessTemplateTargetModules(cleanedValues);
    }
    setFormData((prev: any) => ({ ...prev, ...cleanedValues }));
  };

  const formDataSignature = useMemo(() => safeJsonStringify(formData), [formData]);

  useEffect(() => {
    if (!visible || draftKeyInitializedRef.current !== draftKey || suppressDraftPersistRef.current) return;
    if (!formDirtyRef.current && baselineFormDataSignatureRef.current === formDataSignature) return;
    formDirtyRef.current = true;
  }, [draftKey, formDataSignature, visible]);

  useEffect(() => {
    if (!visible || !formDirtyRef.current || suppressDraftPersistRef.current) return;
    const timeoutId = window.setTimeout(() => {
      const values = form.getFieldsValue(true);
      writeSmartFormDraft(draftKey, { ...formData, ...(values || {}) }, initialValuesSignature);
    }, 500);
    return () => window.clearTimeout(timeoutId);
  }, [draftKey, form, formData, initialValuesSignature, visible, watchedValues]);

  useEffect(() => {
    if (!visible) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!formDirtyRef.current) return;
      const values = form.getFieldsValue(true);
      writeSmartFormDraft(draftKey, { ...formData, ...(values || {}) }, initialValuesSignature);
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [draftKey, form, formData, initialValuesSignature, visible]);

  useEffect(() => {
    if (!visible || typeof window === 'undefined') return;
    const keyboardCapable = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (!keyboardCapable) return;
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key === 'Enter') {
        event.preventDefault();
        form.submit();
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [form, visible]);

  const canEditModule = canModuleAction(modulePermissions, recordId || isBulkEdit ? 'edit' : 'create');
  const visibleSystemFieldKeys = new Set(
    module.id === 'products'
      ? ['product_type']
      : module.id === 'tasks'
        ? ['completed_at', 'actual_start_at', 'actual_end_at', 'schedule_variance_hours']
      : []
  );
  const canViewField = (fieldKey: string) => {
    if (Object.prototype.hasOwnProperty.call(fieldPermissions, fieldKey)) {
      return fieldPermissions[fieldKey] !== false;
    }
    return true;
  };
  const formActionButtons = (module.actionButtons || [])
    .filter(b => b.placement === 'form')
    .filter((b) => b.id !== 'auto_name');
  const autoNameToggleField = runtimeFields
    .filter((f) => recordId || f.hideInCreateForm !== true)
    .filter((f) => shouldRenderInGeneralModuleUi(f))
    .filter((f) => canViewField(f.key))
    .find((f) => f.key === 'auto_name_enabled');
  const sortedBlocks = [...runtimeBlocks]
    .filter((block) => recordId || block.hideInCreateForm !== true)
    .sort((a, b) => a.order - b.order);
  const baseHeaderFields = runtimeFields
      .filter(f => f.location === FieldLocation.HEADER)
      .filter((f) => recordId || f.hideInCreateForm !== true)
      .filter((f) => shouldRenderInGeneralModuleUi(f))
      .filter(f => canViewField(f.key))
      .filter((f) => !shouldHideManagedAssigneeField(module.id, f.key))
      .filter((f) => !isDuplicateHrEmployeeField(module.id, f.key))
      .filter((f) => f.key !== 'auto_name_enabled')
      .filter(f => f.nature !== 'system' || visibleSystemFieldKeys.has(f.key)) // بعضی فیلدهای سیستمی باید در فرم قابل ویرایش باشند
      .sort((a, b) => (a.order || 0) - (b.order || 0));
  const productTypeFieldFallback =
    module.id === 'products'
      ? runtimeFields.find((f) => f.key === 'product_type')
      : undefined;
  const headerFields = productTypeFieldFallback && !baseHeaderFields.some((f) => f.key === 'product_type')
    ? [...baseHeaderFields, productTypeFieldFallback].sort((a, b) => (a.order || 0) - (b.order || 0))
    : baseHeaderFields;
  const eligibleStatusFallbackFields = runtimeFields
    .filter((f) => recordId || f.hideInCreateForm !== true)
    .filter((f) => shouldRenderInGeneralModuleUi(f))
    .filter((f) => canViewField(f.key))
    .filter((f) => f.nature !== 'system' || visibleSystemFieldKeys.has(f.key));
  const statusField = getPrimaryStatusField(headerFields, module.id)
    || getPrimaryStatusField(eligibleStatusFallbackFields, module.id);
  const runtimeStatusField = statusField ? conditionalFieldRuntime.getRuntimeField({ ...statusField, readonly: statusField.readonly || !canFieldAction(modulePermissions, statusField.key, recordId ? 'edit' : 'create') }) : null;
  const preferredMediaField = useMemo(() => {
    const visibleImageFields = runtimeFields
      .filter((field) => field.type === FieldType.IMAGE)
      .filter((field) => recordId || field.hideInCreateForm !== true)
      .filter((field) => shouldRenderInGeneralModuleUi(field))
      .filter((field) => canViewField(field.key))
      .filter((field) => field.nature !== 'system' || visibleSystemFieldKeys.has(field.key));
    if (visibleImageFields.length === 0) return null;
    if (module.id === 'cash_bank_operations') {
      return visibleImageFields.find((field) => field.key === 'image_url')
        || visibleImageFields.find((field) => field.key === 'attachment_url')
        || visibleImageFields[0];
    }
    return visibleImageFields[0];
  }, [canViewField, module.id, recordId, runtimeFields, visibleSystemFieldKeys]);
  const showTopMediaBox = !isBulkEdit
    && !!preferredMediaField
    && conditionalFieldRuntime.isFieldVisible(preferredMediaField);
  const mediaPreviewValue = useMemo(() => {
    if (!preferredMediaField) return null;
    const directValue = String((currentValues as any)?.[preferredMediaField.key] || '').trim();
    if (directValue) return directValue;
    if (module.id === 'cash_bank_operations') {
      return String((currentValues as any)?.image_url || (currentValues as any)?.attachment_url || '').trim() || null;
    }
    return null;
  }, [currentValues, module.id, preferredMediaField]);
  const handleTopMediaChange = useCallback((url: string | null) => {
    if (!preferredMediaField) return;
    const patch = module.id === 'cash_bank_operations'
      ? { image_url: url, attachment_url: url }
      : { [preferredMediaField.key]: url };
    form.setFieldsValue(patch);
    setFormData((prev: any) => ({ ...prev, ...patch }));
  }, [form, module.id, preferredMediaField]);
  const handleTopMediaUpload = useCallback(async (file: File) => {
    if (!preferredMediaField) return false;
    const uploadTask = (async () => {
      const fileName = `${Date.now()}_${Math.random().toString(36).substring(7)}_${sanitizeStorageFileName(file.name || 'image')}`;
      const modulePath = module.id || 'misc';
      const recordPath = recordId || 'draft';
      const filePath = joinStoragePath('record_files', modulePath, recordPath, fileName);

      await uploadFileWithProgress({
        client: fileStorageClient,
        bucket: FILE_STORAGE_BUCKET,
        path: filePath,
        file,
        label: file.name || 'تصویر',
        detail: getFieldLabelFa(preferredMediaField, { moduleId: module.id, fallback: 'تصویر / فایل اصلی' }),
      });

      const { data: { publicUrl } } = fileStorageClient.storage.from(FILE_STORAGE_BUCKET).getPublicUrl(filePath);
      const uploadedFileType = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : 'file';

      if (recordId && module.id) {
        const hasFileManagerTables = await detectFileManagerTables(supabase, false);
        if (hasFileManagerTables) {
          await createFileManagerOriginForUpload({
            moduleId: module.id,
            recordId,
            recordTitle: 'رکورد',
            fileUrl: publicUrl,
            fileName: file.name || null,
            mimeType: file.type || null,
            fileType: uploadedFileType,
            sortOrder: 0,
          });
        } else {
          const { error: fileInsertError } = await supabase
            .from('record_files')
            .insert([
              {
                module_id: module.id,
                record_id: recordId,
                file_url: publicUrl,
                file_type: uploadedFileType,
                file_name: file.name || null,
                mime_type: file.type || null,
              },
            ]);
          if (fileInsertError) throw fileInsertError;
        }
      } else if (module.id && preferredMediaField.key === 'image_url') {
        await stageMainRecordFiles(supabase, module.id, String(mediaPreviewValue || ''), publicUrl, [{
          file_url: publicUrl,
          file_name: file.name || null,
          mime_type: file.type || null,
          file_type: uploadedFileType,
        }]);
      }

      handleTopMediaChange(publicUrl);
      messageApi.success(uploadedFileType === 'image' ? 'تصویر با موفقیت آپلود شد' : 'فایل با موفقیت آپلود شد');
      return true;
    })();

    if (module.id) {
      trackMainFileUpload(supabase, module.id, uploadTask);
    }

    try {
      return await uploadTask;
    } catch (error: any) {
      if (isUploadCanceledError(error)) return false;
      console.error('خطا در آپلود تصویر:', error);
      messageApi.error(toFaErrorMessage(error, 'آپلود فایل ناموفق بود.'));
      return false;
    }
  }, [handleTopMediaChange, mediaPreviewValue, messageApi, module.id, preferredMediaField, recordId]);
  const showTopStatusPanel = Boolean(runtimeStatusField && conditionalFieldRuntime.isFieldVisible(runtimeStatusField));
  const hasTopMediaAndStatus = showTopMediaBox && showTopStatusPanel;
  const canEditTopMedia = Boolean(
    preferredMediaField
    && canEditModule
    && canFieldAction(modulePermissions, preferredMediaField.key, recordId ? 'edit' : 'create')
  );
  const headerFieldsWithoutStatus = headerFields.filter((f) =>
    f.key !== statusField?.key && !(showTopMediaBox && preferredMediaField && f.key === preferredMediaField.key)
  );
  const getResolvedOptions = (field: any, relationKey?: string) => {
    if (
      (module.id === 'process_templates' && (field.key === 'module_id' || field.key === 'module_ids'))
      || (module.id === 'process_runs' && field.key === 'module_id')
    ) {
      return getProcessTemplateModuleOptions();
    }
    if (module.id === 'tasks' && field.key === 'related_to_module') {
      return getTaskModuleOptions();
    }
    if (module.id === 'tasks' && field.key === 'status') {
      return getTaskStatusOptions(currentValues);
    }
    if (field.type === FieldType.RELATION || field.type === FieldType.MULTI_RELATION) {
      return relationOptions[relationKey || field.key];
    }
    if (field.key === 'preferred_notification_channel') {
      return dynamicOptions[ACTIVE_NOTIFICATION_BOTS_CATEGORY] || field.options;
    }
    if (
      field.key === 'customer_interests'
      && (module.id === 'customers' || module.id === 'marketing_leads')
    ) {
      let merged = mergeSelectOptions(field.options, dynamicOptions['customer_interests']);
      CUSTOMER_INTEREST_SOURCE_CATEGORIES.forEach((category) => {
        merged = mergeSelectOptions(merged, dynamicOptions[category]);
      });
      return merged;
    }
    if (field.dynamicOptionsCategory) {
      return mergeSelectOptions(field.options, dynamicOptions[field.dynamicOptionsCategory]);
    }
    return field.options;
  };
  const isMarketingLeadFromExistingCustomer =
    module.id === 'marketing_leads'
    && String((currentValues as any)?.lead_type || '').trim() === 'existing_customer'
    && String((currentValues as any)?.customer_id || '').trim() !== '';
  const getPreparedField = useCallback((field: any) => {
    let nextField = field;
    if (module.id === 'products' && !recordId && field?.blockId === 'sales_info') {
      nextField = { ...field, readonly: false };
    }
    if (module.id === 'tasks' && String(nextField?.key || '') === 'source_record_id') {
      const sourceModuleId = String(currentValues?.related_to_module || currentValues?.source_module_id || '').trim();
      const sourceModule = sourceModuleId ? MODULES[sourceModuleId] : null;
      const sourceLabel = sourceModule?.titles?.faSingular || sourceModule?.titles?.fa || '';
      nextField = {
        ...nextField,
        labels: {
          ...(nextField?.labels || {}),
          fa: sourceLabel ? `${sourceLabel} مرتبط` : 'رکورد مرتبط',
        },
      };
    }
    if (
      module.id === 'marketing_leads'
      && isMarketingLeadFromExistingCustomer
      && MARKETING_LEAD_LOCKED_FROM_CUSTOMER_FIELD_KEYS.has(String(nextField?.key || ''))
    ) {
      nextField = { ...nextField, readonly: true };
    }
    if (!canFieldAction(modulePermissions, String(field.key), recordId || isBulkEdit ? 'edit' : 'create')) {
      nextField = { ...nextField, readonly: true };
    }
    return nextField;
  }, [
    currentValues?.related_to_module,
    currentValues?.source_module_id,
    isMarketingLeadFromExistingCustomer,
    module.id,
    recordId,
    isBulkEdit,
    modulePermissions,
  ]);
  const projectProcessLinkedFields = useMemo(() => {
    if (module.id !== 'projects' || !processDraftFieldKey || shouldHideProcessUiInSmartForm) return [] as Array<{
      moduleId: string;
      field: any;
      value?: string;
    }>;

    const draftStages = Array.isArray((currentValues as any)?.[processDraftFieldKey])
      ? (currentValues as any)[processDraftFieldKey]
      : [];
    const targetModuleIds = normalizeProcessTargetModuleIds(
      draftStages.flatMap((stage: any) => (
        Array.isArray(stage?.process_target_module_ids) ? stage.process_target_module_ids : []
      )),
      ''
    );
    const linkedRecordMap = extractProcessLinkMapFromStages(draftStages);

    return targetModuleIds
      .filter((targetModuleId) => !!MODULES[targetModuleId] && !PROJECT_PROCESS_HIDDEN_LINK_MODULE_IDS.has(targetModuleId))
      .map((targetModuleId) => {
        const fieldKey = createProcessLinkedFieldKey(targetModuleId, 'id');
        return {
          moduleId: targetModuleId,
          field: {
            key: fieldKey,
            labels: {
              fa: `${MODULES[targetModuleId]?.titles?.faSingular || MODULES[targetModuleId]?.titles?.fa || targetModuleId} مرتبط`,
              en: `Linked ${targetModuleId}`,
            },
            type: FieldType.RELATION,
            relationConfig: { targetModule: targetModuleId },
            nature: 'standard',
          },
          value: String((currentValues as any)?.[fieldKey] || linkedRecordMap[targetModuleId] || '').trim() || undefined,
        };
      });
  }, [currentValues, module.id, processDraftFieldKey, shouldHideProcessUiInSmartForm]);
  const currentSummaryData = getSummaryData(module.id === 'invoices' ? {
    ...invoiceTableParentValues,
    club_discount_snapshot: invoiceClubCalculation ||
      (formData.__club_selection_customer == null ? invoiceTableParentValues.club_discount_snapshot : null),
    taxpayer_financial_snapshot: invoiceClubCalculation ? null : invoiceTableParentValues.taxpayer_financial_snapshot,
  } : currentValues);
  const summaryConfigObj = runtimeBlocks.find(b => b.summaryConfig)?.summaryConfig;
  useEffect(() => {
    const nextVisibilityMap = Object.fromEntries(
      runtimeFields.map((field) => [field.key, conditionalFieldRuntime.isFieldVisible(field)])
    ) as Record<string, boolean>;
    const patch: Record<string, any> = {};

    runtimeFields.forEach((field) => {
      const nextValue = conditionalFieldRuntime.getDefaultPatchForReveal(
        field,
        previousConditionalVisibilityRef.current[field.key] === true,
        !recordId,
        currentValues?.[field.key]
      );
      if (nextValue !== undefined && isConditionalFieldValueEmpty(currentValues?.[field.key])) {
        patch[field.key] = nextValue;
      }
    });

    previousConditionalVisibilityRef.current = nextVisibilityMap;
    if (!Object.keys(patch).length) return;
    form.setFieldsValue(patch);
    setFormData((prev: any) => ({ ...prev, ...patch }));
  }, [conditionalFieldRuntime, currentValues, form, recordId, runtimeFields]);

  const isFieldRequired = (field?: any) => !isBulkEdit && conditionalFieldRuntime.getFieldRequired(field);
  const renderInlineFieldLabel = (labelText: string, required?: boolean) => (
    <span className="inline-flex items-center gap-1">
      <span>{labelText}</span>
      {required ? <span className="text-red-500">*</span> : null}
    </span>
  );

  const getAutoNameToggleValue = (fallback = false) =>
    normalizeAutoNameEnabled(form.getFieldValue('auto_name_enabled'), fallback);

  const handleFormAction = (actionId: string) => {
    if (actionId === 'auto_name' && module.id === 'products') {
      let enableAuto = normalizeAutoNameEnabled(form.getFieldValue('auto_name_enabled'), false);
      Modal.confirm({
        title: 'نامگذاری خودکار محصول',
        content: (
          <div className="space-y-3">
            <div>نام محصول براساس مشخصات فعلی ساخته شود؟</div>
            <Checkbox defaultChecked={enableAuto} onChange={(e) => { enableAuto = e.target.checked; }}>
              بروزرسانی خودکار هنگام تغییر مشخصات
            </Checkbox>
          </div>
        ),
        okText: 'اعمال',
        cancelText: 'انصراف',
        onOk: () => {
          const currentValues = form.getFieldsValue();
          const nextName = buildAutoProductName({ ...currentValues, auto_name_enabled: enableAuto });
          if (!nextName) {
            messageApi.warning('اطلاعات کافی برای نامگذاری وجود ندارد');
            return;
          }
          form.setFieldValue('auto_name_enabled', enableAuto);
          form.setFieldValue('name', nextName);
          setFormData({ ...currentValues, name: nextName, auto_name_enabled: enableAuto });
          messageApi.success('نام محصول بروزرسانی شد');
        }
      });
      return;
    }
    if (actionId === 'auto_name' && module.id === 'customers') {
      Modal.confirm({
        title: 'نامگذاری خودکار مشتری',
        content: 'نام کامل مشتری از فیلدهای فعلی ساخته شود؟',
        okText: 'اعمال',
        cancelText: 'انصراف',
        onOk: () => {
          const currentValues = getLiveFormValues();
          const enableAuto = isAutoNameEnabled(currentValues?.auto_name_enabled);
          const nextFullName = buildAutoCustomerName({ ...currentValues, auto_name_enabled: enableAuto });
          if (!nextFullName) {
            messageApi.warning('اطلاعات کافی برای نامگذاری خودکار وجود ندارد.');
            return;
          }
          form.setFieldValue('full_name', nextFullName);
          setFormData({ ...currentValues, full_name: nextFullName, auto_name_enabled: enableAuto });
          messageApi.success('نام کامل مشتری بروزرسانی شد.');
        }
      });
      return;
    }
    if (actionId === 'auto_name' && module.id === 'production_orders') {
      let enableAuto = normalizeAutoNameEnabled(form.getFieldValue('auto_name_enabled'), false);
      Modal.confirm({
        title: 'نامگذاری خودکار سفارش تولید',
        content: (
          <div className="space-y-3">
            <div>نام سفارش براساس شناسنامه تولید و رنگ ساخته شود؟</div>
            <Checkbox defaultChecked={enableAuto} onChange={(e) => { enableAuto = e.target.checked; }}>
              بروزرسانی خودکار هنگام تغییر مقادیر
            </Checkbox>
          </div>
        ),
        okText: 'اعمال',
        cancelText: 'انصراف',
        onOk: () => {
          const currentValues = form.getFieldsValue();
          const nextName = buildAutoProductionOrderName({ ...currentValues, auto_name_enabled: enableAuto });
          if (!nextName) {
            messageApi.warning('اطلاعات کافی برای نامگذاری وجود ندارد');
            return;
          }
          form.setFieldValue('auto_name_enabled', enableAuto);
          form.setFieldValue('name', nextName);
          setFormData({ ...currentValues, name: nextName, auto_name_enabled: enableAuto });
          messageApi.success('نام سفارش تولید بروزرسانی شد');
        }
      });
      return;
    }
    messageApi.info('این عملیات هنوز پیاده‌سازی نشده است');
  };
  const showAutoNameToggle = !!autoNameToggleField
    && conditionalFieldRuntime.isFieldVisible(autoNameToggleField);
  const showAssigneeOrAutoNameRow = Boolean(
    (supportsAssignee && !usesSingleEmployeeField(module.id) && canViewField('assignee_id')) || showAutoNameToggle
  );

  if (!visible) return null;

  const formView = (
    <>
    <div
      className={
        displayMode === 'modal'
          ? 'fixed inset-0 bg-black/50 flex items-center justify-center p-3 md:p-4 backdrop-blur-sm animate-fadeIn'
          : 'w-full animate-fadeIn'
      }
      style={{ fontFamily: 'Peyda, Tahoma, Arial, sans-serif', ...(displayMode === 'modal' ? { zIndex: typeof overlayZIndex === 'number' ? overlayZIndex : 1300 } : {}) }}
    >
      <div
        className={
          displayMode === 'modal'
            ? `bg-white dark:bg-[#1e1e1e] w-full ${recordId ? 'max-w-5xl' : 'max-w-6xl xl:max-w-7xl'} max-h-[90vh] rounded-3xl shadow-2xl flex flex-col overflow-hidden`
            : 'bg-white dark:bg-[#1e1e1e] w-full rounded-3xl shadow-sm border border-gray-100 dark:border-gray-800 flex flex-col overflow-hidden'
        }
      >
        
        {/* Header */}
        <div className="flex justify-between items-center p-4 border-b border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-white/5">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="text-lg md:text-xl font-black text-gray-800 dark:text-white m-0 flex items-center gap-2">
              <span className="w-2 h-7 md:h-8 bg-leather-500 rounded-full inline-block"></span>
              {title || (recordId ? `ویرایش ${module.titles.faSingular || module.titles.fa}` : `افزودن ${module.titles.faSingular || module.titles.fa} جدید`)}
            </h2>
            <ContextualTutorialButton contexts={getFormTutorialContexts(module.id)} zIndex={(overlayZIndex || 1300) + 100} />
            {formActionButtons.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                {formActionButtons.map(btn => (
                  <Button
                    key={btn.id}
                    type={btn.variant === 'primary' ? 'primary' : 'default'}
                    className={btn.variant === 'primary' ? 'bg-leather-600 hover:!bg-leather-500 border-none' : ''}
                    onClick={() => handleFormAction(btn.id)}
                  >
                    {btn.label}
                  </Button>
                ))}
              </div>
            )}
          </div>
          <Button shape="circle" icon={<CloseOutlined />} onClick={onCancel} className="border-none hover:bg-red-50 hover:text-red-500" />
        </div>

        <div
          className={
            displayMode === 'modal'
              ? 'flex-1 overflow-y-auto p-4 md:p-6 custom-scrollbar scrollbar-wide'
              : 'flex-1 p-4 md:p-6'
          }
          style={{ position: 'relative', zIndex: 0 }}
        >
          {loading && !isBulkEdit ? (
            <div className="h-full flex items-center justify-center"><Spin size="large" /></div>
          ) : (
            <Form form={form} layout="vertical" preserve onFinish={handleFinish} onValuesChange={handleValuesChange}>
              {showTopMediaBox && preferredMediaField ? (
                <Form.Item name={preferredMediaField.key} hidden>
                  <input type="hidden" />
                </Form.Item>
              ) : null}

              {(showTopMediaBox || showTopStatusPanel || showAssigneeOrAutoNameRow || headerFieldsWithoutStatus.length > 0) && (
                <div
                  data-testid="smart-form-hero-section"
                  className={
                    hasTopMediaAndStatus
                      ? 'mb-5 grid grid-cols-2 items-start gap-x-3 gap-y-4 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-x-6 lg:gap-y-4'
                      : showTopMediaBox
                        ? 'mb-5 grid grid-cols-1 items-start gap-y-4 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-x-6 lg:gap-y-4'
                        : 'mb-5 grid grid-cols-1 gap-y-4'
                  }
                >
                  {showTopMediaBox && preferredMediaField && (
                    <div
                      data-testid="smart-form-media-box"
                      className={
                        hasTopMediaAndStatus
                          ? 'col-span-1 row-start-1 min-w-0 w-full lg:col-start-1 lg:row-start-1 lg:row-span-3'
                          : 'mx-auto w-full max-w-[200px] min-w-0 lg:mx-0 lg:max-w-none lg:col-start-1 lg:row-start-1 lg:row-span-2'
                      }
                    >
                      <RecordImageBox
                        moduleId={module.id}
                        recordId={recordId}
                        imageUrl={mediaPreviewValue}
                        canEdit={canEditTopMedia}
                        canViewFilesManager={!!recordId}
                        canEditFilesManager={!!recordId && canEditTopMedia}
                        canUploadFilesManager={!!recordId && canEditModule}
                        canDeleteFilesManager={!!recordId && canEditModule}
                        onImageUpdate={canEditTopMedia ? handleTopMediaUpload : undefined}
                        onMainImageChange={canEditTopMedia ? handleTopMediaChange : undefined}
                        filesButtonLabel="فایل ها"
                        aspectRatio="3/4"
                      />
                    </div>
                  )}

                  {showTopStatusPanel && runtimeStatusField ? (
                    <div
                      data-testid="smart-form-status-panel"
                      className={
                        hasTopMediaAndStatus
                          ? 'col-span-1 row-start-1 relative self-stretch min-w-0 lg:static lg:self-auto lg:col-start-2 lg:row-start-1'
                          : 'row-start-1 min-w-0'
                      }
                    >
                      <div
                        className={
                          hasTopMediaAndStatus
                            ? 'absolute inset-0 flex flex-col overflow-hidden rounded-2xl border border-gray-200/80 bg-gray-50/85 shadow-sm dark:border-gray-700/80 dark:bg-white/[0.04] lg:static lg:inset-auto lg:overflow-visible lg:rounded-xl lg:border-gray-200 lg:bg-gray-50/60 lg:p-2.5 lg:shadow-none dark:lg:border-gray-700 dark:lg:bg-white/5'
                            : 'flex max-h-[216px] flex-col overflow-hidden rounded-2xl border border-gray-200/80 bg-gray-50/85 shadow-sm dark:border-gray-700/80 dark:bg-white/[0.04] lg:max-h-none lg:overflow-visible lg:rounded-xl lg:border-gray-200 lg:bg-gray-50/60 lg:p-2.5 lg:shadow-none dark:lg:border-gray-700 dark:lg:bg-white/5'
                        }
                      >
                        <div className="shrink-0 flex items-center justify-between border-b border-gray-200/70 bg-white/70 px-3 py-2 dark:border-gray-700/70 dark:bg-white/[0.02] lg:border-none lg:bg-transparent lg:px-0 lg:py-0 lg:mb-1.5">
                          <span className="truncate text-[11px] font-bold text-gray-500 dark:text-gray-400 lg:text-xs">
                            {renderInlineFieldLabel(runtimeStatusField.labels.fa, isFieldRequired(runtimeStatusField))}
                          </span>
                        </div>
                        <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar p-1.5 lg:overflow-visible lg:p-0">
                          <Form.Item
                            name={runtimeStatusField.key}
                            valuePropName="currentValue"
                            className="!mb-0"
                            rules={isFieldRequired(runtimeStatusField) ? [{ required: true, message: 'وضعیت فعالیت را انتخاب کنید.' }] : []}
                          >
                            <TaskStatusActionStrip
                              id={`smart-form-${runtimeStatusField.key}`}
                              orientation="vertical-mobile"
                              options={module.id === 'tasks' ? getTaskStatusOptions(currentValues) : (getResolvedOptions(runtimeStatusField) || [])}
                              task={module.id === 'tasks' ? currentValues : undefined}
                              getColor={module.id === 'tasks' ? undefined : getStatusOptionSwatchColor}
                              getIconKey={module.id === 'tasks' ? undefined : (nextStatus, option) => getStatusOptionIconKey(nextStatus, option, module.id)}
                              isDisabled={(nextStatus, option) => !canEditModule || runtimeStatusField.readonly === true
                                || (module.id === 'customers' && option?.manual_assign_allowed === false && nextStatus !== currentValues?.rank)
                                || !canWriteFieldValue(modulePermissions, runtimeStatusField.key, nextStatus, !recordId && !isBulkEdit)}
                            />
                          </Form.Item>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {showAssigneeOrAutoNameRow && (
                    <div
                      className={
                        hasTopMediaAndStatus
                          ? 'col-span-2 min-w-0 flex flex-col lg:flex-row lg:items-center gap-3 lg:col-span-1 lg:col-start-2 lg:row-start-2'
                          : showTopMediaBox
                            ? 'min-w-0 flex flex-col lg:flex-row lg:items-center gap-3 lg:col-start-2 lg:row-start-1'
                            : 'min-w-0 flex flex-col lg:flex-row lg:items-center gap-3'
                      }
                    >
                      {showAutoNameToggle && autoNameToggleField && (
                        <div className="w-full lg:flex-1 lg:max-w-[320px]">
                          <div className="smartform-inline-status h-11 flex items-center bg-gray-50 dark:bg-white/5 border border-gray-100 dark:border-gray-700 rounded-lg sm:rounded-full px-3 py-1 gap-2">
                            <span className="text-xs text-gray-400 shrink-0">
                              {renderInlineFieldLabel(getFieldLabelFa(autoNameToggleField, { moduleId: module.id, fallback: 'نامگذاری خودکار' }), isFieldRequired(autoNameToggleField))}
                            </span>
                            <Switch
                              checked={getAutoNameToggleValue(
                                normalizeAutoNameEnabled(
                                  (currentValues as any)?.[autoNameToggleField.key],
                                  false
                                )
                              )}
                              onChange={(checked) => {
                                form.setFieldValue(autoNameToggleField.key, checked);
                                setFormData((prev: any) => ({
                                  ...prev,
                                  [autoNameToggleField.key]: checked,
                                }));
                              }}
                              disabled={autoNameToggleField.readonly === true}
                            />
                          </div>
                        </div>
                      )}
                      {supportsAssignee && !usesSingleEmployeeField(module.id) && canViewField('assignee_id') && (
                        <div className="w-full lg:flex-1 lg:max-w-[320px]">
                          <div className="h-11 flex items-center justify-between sm:justify-start bg-gray-50 dark:bg-white/5 border border-gray-100 dark:border-gray-700 rounded-lg sm:rounded-full pl-2 sm:pl-1 pr-3 py-1 gap-1 sm:gap-2">
                            <span className="text-xs text-gray-400 shrink-0">{assigneeLabel}:</span>
                            <Form.Item name="assignee_combo" noStyle>
                              <AdaptiveIdentityPicker
                                variant="borderless"
                                placeholder="جستجو یا انتخاب مسئول / نقش"
                                pickerTitle={`انتخاب ${assigneeLabel}`}
                                scopes={supportsRoleAssignee ? ['user', 'role'] : ['user']}
                                className="w-full max-w-full smartform-inline-assignee-select font-semibold text-gray-700 dark:text-gray-300"
                                overlayZIndexBase={fieldPopupZIndexBase}
                                disabled={!canEditModule || !canFieldAction(modulePermissions, 'assignee_id', recordId ? 'edit' : 'create')}
                                onChange={(val) => {
                                  const { assignee_id, assignee_type } = parseAssigneeCombo(String(val || ''));
                                  const normalizedType = String(assignee_type || 'user');
                                  form.setFieldValue('assignee_id', normalizedType === 'role' ? null : (assignee_id || null));
                                  form.setFieldValue('assignee_role_id', normalizedType === 'role' && supportsRoleAssignee ? assignee_id : null);
                                  if (supportsAssigneeType) {
                                    form.setFieldValue('assignee_type', normalizedType);
                                  }
                                  setFormData((prev: any) => ({
                                    ...prev,
                                    assignee_combo: val,
                                    assignee_id: normalizedType === 'role' ? null : (assignee_id || null),
                                    assignee_role_id: normalizedType === 'role' && supportsRoleAssignee ? assignee_id : null,
                                    assignee_type: supportsAssigneeType ? normalizedType : prev?.assignee_type,
                                  }));
                                }}
                              />
                            </Form.Item>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Header Fields */}
                  {headerFieldsWithoutStatus.length > 0 && (
                    <div
                      className={[
                        'grid grid-cols-1 md:grid-cols-2 gap-3 bg-gray-50 dark:bg-white/5 p-3 md:p-4 rounded-2xl border border-gray-100 dark:border-gray-800 min-w-0',
                        showTopMediaBox ? 'lg:grid-cols-3' : 'lg:grid-cols-4',
                        hasTopMediaAndStatus
                          ? `col-span-2 lg:col-span-1 lg:col-start-2 ${showAssigneeOrAutoNameRow ? 'lg:row-start-3' : 'lg:row-start-2'}`
                          : showTopMediaBox
                            ? `lg:col-start-2 ${showAssigneeOrAutoNameRow ? 'lg:row-start-2' : 'lg:row-start-1'}`
                            : '',
                      ].filter(Boolean).join(' ')}
                    >
                      {headerFieldsWithoutStatus.map(field => {
                        const preparedField = conditionalFieldRuntime.getRuntimeField(getPreparedField(field));
                        if (!preparedField || !conditionalFieldRuntime.isFieldVisible(preparedField)) return null;
                        const options = getResolvedOptions(preparedField);
                        return (
                          <div
                            key={preparedField.key}
                            className={
                              preparedField.type === FieldType.IMAGE
                                ? 'row-span-2'
                                : preparedField.type === FieldType.SUPER_LONG_TEXT
                                  ? (showTopMediaBox ? 'md:col-span-2 lg:col-span-3' : 'md:col-span-2 lg:col-span-4')
                                  : ''
                            }
                          >
                            <SmartFieldRenderer
                              field={preparedField}
                              value={(currentValues as any)?.[preparedField.key]}
                              onChange={(val) => {
                                form.setFieldValue(preparedField.key, val);
                                setFormData((prev: any) => ({
                                  ...prev,
                                  [preparedField.key]: val,
                                }));
                                void applyRelationPopulateFields(preparedField, val, currentValues?.[preparedField.key]);
                              }}
                              forceEditMode={true}
                              options={options}
                              disableRequired={isBulkEdit}
                              moduleId={module.id}
                              recordId={recordId}
                              allValues={currentValues}
                              overlayZIndexBase={fieldPopupZIndexBase}
                              popupContainer={resolveSmartFormPopupContainer}
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {(module.id === 'production_orders' || module.id === 'production_boms') && !(!recordId && module.id === 'production_orders') && (
                <div className="mb-6 bg-white dark:bg-[#1e1e1e] p-4 md:p-6 rounded-3xl border border-gray-100 dark:border-gray-800 shadow-sm">
                  <h3 className="text-sm md:text-lg font-bold mb-4 text-gray-700 dark:text-gray-200 flex items-center gap-2">
                    <span className="w-1 h-6 bg-leather-500 rounded-full inline-block"></span>
                    مراحل تولید
                  </h3>
                  <React.Suspense fallback={<Spin size="small" />}>
                    <ProductionStagesField
                      recordId={recordId}
                      moduleId={module.id}
                      automationContextModuleId={null}
                      readOnly={!canEditModule}
                      compact={true}
                      orderStatus={module.id === 'production_orders' ? (currentValues as any)?.status : null}
                      draftStages={(currentValues as any)?.production_stages_draft || []}
                      onDraftStagesChange={(stages) => {
                        const next = { ...form.getFieldsValue(), production_stages_draft: stages };
                        form.setFieldValue('production_stages_draft', stages);
                        setFormData(next);
                      }}
                      showWageSummary={module.id === 'production_orders'}
                    />
                  </React.Suspense>
                </div>
              )}

              {/* Blocks */}
              {sortedBlocks.map(block => {
                if (block.visibleIf && !evaluateLegacyVisibilityRule(block.visibleIf, currentValues)) return null;
                if (canViewField(String(block.id)) === false) return null;
                if (module.id === 'products' && block.id === 'product_stock_movements') return null;
                if (module.id === 'products' && block.id === 'product_inventory' && !!recordId) return null;
                if (module.id === 'shelves' && block.id === 'shelf_stock_movements') return null;
                if (module.id === 'tasks' && block.id === 'task_shelf_stock_movements') return null;

                if (module.id === 'production_orders' && !recordId && block.type === BlockType.GRID_TABLE) {
                  return null;
                }

                if (block.type === BlockType.FIELD_GROUP || block.type === BlockType.DEFAULT) {
                  const blockFields = runtimeFields
                    .filter(f => f.blockId === block.id)
                    .filter((f) => recordId || f.hideInCreateForm !== true)
                    .filter((f) => shouldRenderInGeneralModuleUi(f))
                    .filter((f) => !(!recordId && module.id === 'process_templates' && f.key === 'template_stages_preview'))
                    .filter((f) => !(
                      shouldHideProcessUiInSmartForm
                      && (f.key === 'process_template_id' || f.key === processDraftFieldKey)
                    ))
                    .filter((f) => {
                      if (f.key === processPreviewFieldKey) return true;
                      if (f.nature !== 'system') return true;
                      if (visibleSystemFieldKeys.has(f.key)) return true;
                      return module.id === 'products' && !recordId && block.id === 'sales_info';
                    })
                    .filter((f) => !(module.id === 'marketing_leads'
                      || module.id === 'customers'
                      || module.id === 'invoices'
                      || module.id === 'purchase_invoices') || f.key !== 'process_template_id')
                    .filter(f => canViewField(f.key))
                    .filter((f) => !(module.id === 'tasks' && isTaskLegacySourceField(f.key)))
                    .filter((f) => !shouldHideManagedAssigneeField(module.id, f.key))
                    .filter((f) => !isDuplicateHrEmployeeField(module.id, f.key))
                    .filter((f) => f.key !== 'auto_name_enabled' && f.key !== statusField?.key && !(showTopMediaBox && preferredMediaField && f.key === preferredMediaField.key))
                    .sort((a, b) => (a.order || 0) - (b.order || 0));

                  if (blockFields.length === 0) {
                    return null;
                  }

                  return (
                    <div key={block.id} className="mb-6 animate-slideUp">
                      <Divider orientation="right" className="!border-leather-200 !text-leather-600 !font-bold !text-sm !text-right">
                        {block.icon && <i className={`ml-2 ${block.icon}`}></i>}
                        {block.titles.fa}
                      </Divider>
                      <div
                        className={
                          module.id === 'saas_user_announcements' && block.id === 'advanced'
                            ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 gap-4'
                            : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4'
                        }
                      >
                          {blockFields.map(field => {
                            const preparedField = conditionalFieldRuntime.getRuntimeField(getPreparedField(field));
                            if (!preparedField || !conditionalFieldRuntime.isFieldVisible(preparedField)) return null;
                             let fieldValue = (currentValues as any)?.[preparedField.key];
                            let isReadOnly = preparedField.readonly === true;
                            // فیلدهای خلاصه اگر محاسبه شده باشند
                            if (currentSummaryData && summaryConfigObj?.calculationType === SummaryCalculationType.INVOICE_FINANCIALS) {
                            }
                            const options = getResolvedOptions(preparedField);
                            const isSaasAnnouncementConditionField =
                              module.id === 'saas_user_announcements' &&
                              SAAS_ANNOUNCEMENT_CONDITION_FIELD_KEYS.has(String(preparedField.key || ''));
                            return (
                              <div
                                key={preparedField.key}
                                className={((preparedField.key === 'execution_process_draft' ||
                                  preparedField.key === 'marketing_process_draft' ||
                                  preparedField.key === 'template_stages_preview' ||
                                  preparedField.key === 'run_stages_preview' ||
                                  preparedField.type === FieldType.SUPER_LONG_TEXT)
                                  ? 'md:col-span-2 lg:col-span-3'
                                  : '')}
                              >
                                {isSaasAnnouncementConditionField ? (
                                  <WorkflowConditionsGroup
                                    value={Array.isArray(fieldValue) ? fieldValue : []}
                                    onChange={(nextConditions) => {
                                      if (isReadOnly) return;
                                      form.setFieldValue(preparedField.key, nextConditions);
                                      setFormData((prev: any) => ({
                                        ...prev,
                                        [preparedField.key]: nextConditions,
                                      }));
                                    }}
                                    fields={SAAS_ANNOUNCEMENT_CONDITION_FIELDS as any}
                                    dynamicOptions={{}}
                                    relationOptions={{}}
                                    disabled={Boolean(isReadOnly)}
                                    overlayZIndexBase={fieldPopupZIndexBase + 30}
                                    popupContainer={resolveSmartFormPopupContainer}
                                  />
                                ) : (
                                  <SmartFieldRenderer
                                    field={preparedField}
                                    value={fieldValue}
                                    recordId={recordId}
                                    onChange={(val) => {
                                      if (!isReadOnly) {
                                        form.setFieldValue(preparedField.key, val);
                                        setFormData((prev: any) => ({
                                          ...prev,
                                          [preparedField.key]: val,
                                        }));
                                        void applyRelationPopulateFields(preparedField, val, fieldValue);
                                      }
                                   }}
                                    forceEditMode={true} options={options}
                                    disableRequired={isBulkEdit}
                                    onOptionsUpdate={loadDynamicOptions}
                                    moduleId={module.id}
                                    allValues={currentValues}
                                    overlayZIndexBase={fieldPopupZIndexBase}
                                    popupContainer={resolveSmartFormPopupContainer}
                                    preferLocalPopupContainer
                                  />
                                )}
                             </div>
                           );
                         })}
                      </div>
                      {!shouldHideProcessUiInSmartForm && module.id === 'projects' && block.id === 'process' && projectProcessLinkedFields.length > 0 && (
                        <div className="mt-4 rounded-2xl border border-[rgba(var(--brand-200-rgb),0.7)] bg-[rgba(var(--brand-50-rgb),0.45)] p-4">
                          <div className="mb-3 text-sm font-semibold text-[rgba(var(--brand-800-rgb),1)]">رکوردهای مرتبط فرآیند</div>
                          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {projectProcessLinkedFields.map(({ moduleId: targetModuleId, field, value }) => (
                              <div key={field.key}>
                                <SmartFieldRenderer
                                  field={field}
                                  value={value}
                                  forceEditMode={true}
                                  options={relationOptions[field.key]}
                                  onChange={(val) => {
                                    const nextValue = val ? String(val) : null;
                                    const currentDraftStages = processDraftFieldKey && Array.isArray(form.getFieldValue(processDraftFieldKey))
                                      ? form.getFieldValue(processDraftFieldKey)
                                      : [];
                                    const nextDraftStages = processDraftFieldKey
                                      ? currentDraftStages.map((stage: any) => {
                                          const nextProcessLinkMap = stage?.process_link_map && typeof stage.process_link_map === 'object'
                                            ? { ...stage.process_link_map }
                                            : {};
                                          if (nextValue) {
                                            nextProcessLinkMap[targetModuleId] = nextValue;
                                          } else {
                                            delete nextProcessLinkMap[targetModuleId];
                                          }
                                          return {
                                            ...stage,
                                            process_link_map: nextProcessLinkMap,
                                          };
                                        })
                                      : currentDraftStages;
                                    const patch: Record<string, any> = {
                                      [field.key]: nextValue,
                                    };
                                    if (processDraftFieldKey) {
                                      patch[processDraftFieldKey] = nextDraftStages;
                                    }
                                    form.setFieldsValue(patch);
                                    setFormData((prev: any) => ({ ...prev, ...patch }));
                                  }}
                                  onOptionsUpdate={loadDynamicOptions}
                                  moduleId={module.id}
                                  allValues={currentValues}
                                  popupContainer={resolveSmartFormPopupContainer}
                                  preferLocalPopupContainer
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {block.tableColumns && (
                        <div className="mt-6">
                          {module.id === 'products' && block.id === 'product_inventory' ? (
                            <SmartTableRenderer
                              moduleConfig={{
                                id: `${module.id}_${block.id}_readonly`,
                                fields: (block.tableColumns || []).map((col: any, idx: number) => ({
                                  key: col.key,
                                  labels: { fa: col.title, en: col.key },
                                  type: col.type,
                                  options: col.options,
                                  relationConfig: col.relationConfig,
                                  dynamicOptionsCategory: col.dynamicOptionsCategory,
                                  isTableColumn: true,
                                  order: idx + 1,
                                })),
                              } as any}
                              data={(Array.isArray(formData[block.id]) ? formData[block.id] : []).map((row: any, idx: number) => ({
                                id: row?.id || row?.key || `${block.id}_${idx}`,
                                ...row,
                              }))}
                              loading={false}
                              relationOptions={relationOptions}
                              dynamicOptions={dynamicOptions}
                              pagination={false}
                              disableScroll={false}
                              tableLayout="auto"
                            />
                          ) : (
                            <Form.Item name={block.id} noStyle>
                              <EditableTable
                                block={block}
                                initialData={formData[block.id] || []}
                                mode="local"
                                moduleId={module.id}
                                parentValues={invoiceTableParentValues as Record<string, any>}
                                onInvoiceClubSelectionChange={setInvoiceClubSelections}
                                onInvoiceClubCalculation={setInvoiceClubCalculation}
                                relationOptions={relationOptions}
                                dynamicOptions={dynamicOptions}
                                canEditModule={canEditModule && canFieldAction(modulePermissions, block.id, recordId || isBulkEdit ? 'edit' : 'create')}
                                canEditField={(key, value) =>
                                  canFieldAction(modulePermissions, `${block.id}.${key}`, recordId || isBulkEdit ? 'edit' : 'create')
                                  && canFieldAction(modulePermissions, key, recordId || isBulkEdit ? 'edit' : 'create')
                                  && (value === undefined || (canWriteFieldValue(modulePermissions, `${block.id}.${key}`, value, !recordId && !isBulkEdit)
                                    && canWriteFieldValue(modulePermissions, key, value, !recordId && !isBulkEdit)))
                                }
                                canViewField={(fieldKey) =>
                                  canViewField(`${block.id}.${fieldKey}`) && canViewField(fieldKey)
                                }
                                invoiceGlobalDiscountType={String((currentValues as any)?.global_discount_type || '') || null}
                                invoiceGlobalDiscountValue={(currentValues as any)?.global_discount_value}
                                onInvoiceGlobalDiscountChange={({ type, amount }) => {
                                  const patch = {
                                    global_discount_type: type,
                                    global_discount_value: amount,
                                  };
                                  form.setFieldsValue(patch);
                                  setFormData((prev: any) => ({ ...prev, ...patch }));
                                }}
                                readOnly={module.id === 'products' && block.id === 'product_inventory' && !!recordId}
                                onChange={(newData: any[]) => {
                                  const newFormData = { ...formData, [block.id]: newData };
                                  setFormData(newFormData);
                                  form.setFieldValue(block.id, newData);
                                }}
                              />
                            </Form.Item>
                          )}
                        </div>
                      )}
                    </div>
                  );
                }

                if (block.type === BlockType.GRID_TABLE) {
                  return (
                    <div key={block.id} className="mb-6 p-1 border border-dashed border-gray-300 rounded-3xl">
                      <Form.Item name={block.id} noStyle>
                        <GridTable
                          block={block}
                          initialData={formData[block.id] || []}
                          mode="local"
                          moduleId={module.id}
                          relationOptions={relationOptions}
                          dynamicOptions={dynamicOptions}
                          canEditModule={canEditModule && canFieldAction(modulePermissions, block.id, recordId || isBulkEdit ? 'edit' : 'create')}
                                canEditField={(key, value) =>
                                  canFieldAction(modulePermissions, `${block.id}.${key}`, recordId || isBulkEdit ? 'edit' : 'create')
                                  && canFieldAction(modulePermissions, key, recordId || isBulkEdit ? 'edit' : 'create')
                                  && (value === undefined || (canWriteFieldValue(modulePermissions, `${block.id}.${key}`, value, !recordId && !isBulkEdit)
                                    && canWriteFieldValue(modulePermissions, key, value, !recordId && !isBulkEdit)))
                                }
                          canViewField={(fieldKey) =>
                            canViewField(`${block.id}.${fieldKey}`) && canViewField(fieldKey)
                          }
                          onChange={(newData: any[]) => {
                            const newFormData = { ...formData, [block.id]: newData };
                            setFormData(newFormData);
                            form.setFieldValue(block.id, newData);
                          }}
                        />
                      </Form.Item>
                    </div>
                  );
                }

                if (block.type === BlockType.TABLE) {
                      return (
                        <div key={block.id} className="mb-6 p-1 border border-dashed border-gray-300 rounded-3xl">
                            <Form.Item name={block.id} noStyle>
                                <EditableTable
                                    block={block}
                                    initialData={formData[block.id] || []}
                                    mode="local"
                                    moduleId={module.id}
                                    parentValues={invoiceTableParentValues as Record<string, any>}
                                    onInvoiceClubSelectionChange={setInvoiceClubSelections}
                                    onInvoiceClubCalculation={setInvoiceClubCalculation}
                                    relationOptions={relationOptions}
                                    dynamicOptions={dynamicOptions}
                                  canEditModule={canEditModule && canFieldAction(modulePermissions, block.id, recordId || isBulkEdit ? 'edit' : 'create')}
                                canEditField={(key, value) =>
                                  canFieldAction(modulePermissions, `${block.id}.${key}`, recordId || isBulkEdit ? 'edit' : 'create')
                                  && canFieldAction(modulePermissions, key, recordId || isBulkEdit ? 'edit' : 'create')
                                  && (value === undefined || (canWriteFieldValue(modulePermissions, `${block.id}.${key}`, value, !recordId && !isBulkEdit)
                                    && canWriteFieldValue(modulePermissions, key, value, !recordId && !isBulkEdit)))
                                }
                                  canViewField={(fieldKey) =>
                                    canViewField(`${block.id}.${fieldKey}`) && canViewField(fieldKey)
                                  }
                                    invoiceGlobalDiscountType={String((currentValues as any)?.global_discount_type || '') || null}
                                    invoiceGlobalDiscountValue={(currentValues as any)?.global_discount_value}
                                    onInvoiceGlobalDiscountChange={({ type, amount }) => {
                                      const patch = {
                                        global_discount_type: type,
                                        global_discount_value: amount,
                                      };
                                      form.setFieldsValue(patch);
                                      setFormData((prev: any) => ({ ...prev, ...patch }));
                                    }}
                                    onChange={(newData: any[]) => {
                                        const newFormData = { ...formData, [block.id]: newData };
                                        setFormData(newFormData);
                                        form.setFieldValue(block.id, newData);
                                    }}
                                />
                            </Form.Item>
                        </div>
                      );
                  }

                return null;
              })}

              {/* --- نمایش فوتر هوشمند --- */}
              {currentSummaryData && summaryConfigObj?.calculationType === SummaryCalculationType.INVOICE_FINANCIALS && (
                  <SummaryCard 
                    type={summaryConfigObj?.calculationType || SummaryCalculationType.SUM_ALL_ROWS} 
                    data={currentSummaryData} 
                    labels={summaryConfigObj?.labels}
                    onRefresh={() => setFormData((prev: Record<string, any>) => ({ ...(prev || {}) }))}
                  />
              )}
            </Form>
          )}
        </div>

        <div className="p-3 md:p-4 border-t border-gray-100 dark:border-gray-800 bg-white dark:bg-[#1e1e1e] flex justify-end gap-2">
          <Button size="middle" onClick={onCancel} className="rounded-xl">انصراف</Button>
          <Button size="middle" type="primary" onClick={() => form.submit()} loading={loading} disabled={!canEditModule || relationPopulatePending > 0} icon={<SaveOutlined />} className="rounded-xl bg-leather-600 hover:!bg-leather-500 shadow-lg shadow-leather-500/20">
            {recordId ? 'ذخیره تغییرات' : 'ثبت نهایی'}
            <kbd className="keyboard-shortcut-hint mr-1 text-[9px] opacity-70">Ctrl+Enter</kbd>
          </Button>
        </div>

      </div>
    </div>
    {pendingInvoicePaymentAllocation && (module.id === 'invoices' || module.id === 'purchase_invoices') ? (
      <InvoicePaymentAllocationModal
        open
        moduleId={module.id}
        sourceInvoiceId={recordId}
        partyId={pendingInvoicePaymentAllocation.partyId}
        excessAmount={pendingInvoicePaymentAllocation.plan.excessAmount}
        onCancel={() => setPendingInvoicePaymentAllocation(null)}
        onConfirm={(allocations) => {
          confirmedInvoicePaymentAllocationRef.current = {
            plan: pendingInvoicePaymentAllocation.plan,
            allocations,
            allocationGroupKey: pendingInvoicePaymentAllocation.allocationGroupKey,
          };
          const nextValues = pendingInvoicePaymentAllocation.values;
          setPendingInvoicePaymentAllocation(null);
          void handleFinish(nextValues);
        }}
      />
    ) : null}
    </>
  );
  // A modal form must escape transformed/isolated page containers, like Ant Modal.
  return displayMode==='modal'&&typeof document!=='undefined'?createPortal(formView,document.body):formView;
};

export default SmartForm;
