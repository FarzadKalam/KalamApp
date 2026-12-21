import { instagramTemplateContext, INSTAGRAM_TEMPLATE_VARIABLES } from '../shared/instagramIdentity';
import { MODULES } from '../moduleRegistry';
import { renderTemplateText, type TemplateOptionLabelMaps } from './messageTemplateRenderer';
import { formatIranMobileForInput, normalizePhoneForStorage } from './phoneNumber';
import { getFieldLabelFa } from './fieldLabel';
import { getWorkflowConditionFields } from './workflowHelpers';

export type MessageReadyTextKind = 'field' | 'message' | 'ai' | 'workflow_automation';
export type MessageReadyTextScope = 'module' | 'ai' | 'workflow_automation';

export const GLOBAL_MESSAGE_READY_TEXT_SCOPE = '__message__';
export const MESSAGE_READY_TEXT_SCOPE_PREFIX = '__message__:';
export const AI_READY_TEXT_SCOPE = GLOBAL_MESSAGE_READY_TEXT_SCOPE;
export const GENERAL_MESSAGE_READY_TEXT_SCOPE = `${MESSAGE_READY_TEXT_SCOPE_PREFIX}general`;
export const WORKFLOW_AUTOMATION_READY_TEXT_SCOPE = '__workflow_automation__';

const DEFAULT_PHONE_KEYS = ['mobile_1', 'mobile_2', 'phone'];

export const getReadyTextScopeModuleId = (
  moduleId?: string | null,
  kind: MessageReadyTextKind = 'field'
) => {
  const normalizedModuleId = String(moduleId || '').trim();
  if (kind === 'field') return normalizedModuleId || null;
  if (kind === 'ai') return AI_READY_TEXT_SCOPE;
  if (kind === 'workflow_automation') return WORKFLOW_AUTOMATION_READY_TEXT_SCOPE;
  return normalizedModuleId
    ? `${MESSAGE_READY_TEXT_SCOPE_PREFIX}${normalizedModuleId}`
    : GENERAL_MESSAGE_READY_TEXT_SCOPE;
};

export const getMessageReadyTextScopeModuleId = (
  moduleId?: string | null,
  scope: MessageReadyTextScope = 'module'
) => getReadyTextScopeModuleId(
  moduleId,
  scope === 'module' ? 'message' : scope
);

export const renderRecordTemplate = (
  template: string,
  record?: Record<string, any> | null,
  moduleId?: string | null,
  options?: { optionLabelMaps?: TemplateOptionLabelMaps | null }
) => renderTemplateText(template, moduleId?.startsWith('instagram_') ? { ...record, ...instagramTemplateContext(record || {}) } : record, { moduleId, optionLabelMaps: options?.optionLabelMaps });

export type ModulePhoneField = {
  key: string;
  label: string;
  isPrimary: boolean;
};

const PRIMARY_PHONE_KEY_PRIORITY = ['mobile_1', 'mobile', 'cellphone', 'cell'];

const normalizeValidIranMobile = (value: unknown): string => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const formatted = formatIranMobileForInput(raw);
  return /^09\d{9}$/.test(formatted) ? formatted : '';
};

export const getModulePhoneFields = (moduleId?: string | null): ModulePhoneField[] => {
  const moduleConfig = moduleId ? MODULES[moduleId] : null;
  const seen = new Set<string>();
  const fields: ModulePhoneField[] = [];

  ((moduleConfig?.fields || []) as any[]).forEach((field) => {
    if (field?.type !== 'phone') return;
    const key = String(field?.key || '').trim();
    if (!key || seen.has(key)) return;
    seen.add(key);
    fields.push({
      key,
      label: getFieldLabelFa(field, { moduleId, fallback: key }),
      isPrimary: PRIMARY_PHONE_KEY_PRIORITY.includes(key),
    });
  });

  DEFAULT_PHONE_KEYS.forEach((key) => {
    if (seen.has(key)) return;
    seen.add(key);
    const fallbackLabel = key === 'mobile_1'
      ? 'موبایل'
      : key === 'mobile_2'
        ? 'موبایل دوم'
        : 'تلفن ثابت';
    fields.push({
      key,
      label: getFieldLabelFa({ key, labels: { fa: fallbackLabel } }, { moduleId, fallback: fallbackLabel }),
      isPrimary: PRIMARY_PHONE_KEY_PRIORITY.includes(key),
    });
  });

  return fields;
};

export const getPhoneFieldMobileRecipients = (
  records: Array<Record<string, any>>,
  fieldKeys: string[]
): string[] => {
  const recipientSet = new Set<string>();
  records.forEach((row) => {
    fieldKeys.forEach((key) => {
      const mobile = normalizeValidIranMobile(row?.[key]);
      if (mobile) recipientSet.add(mobile);
    });
  });
  return Array.from(recipientSet);
};

export const getDefaultSelectedPhoneFieldKeys = (
  moduleId?: string | null,
  records: Array<Record<string, any>> = []
): string[] => {
  const fields = getModulePhoneFields(moduleId);
  const primaryField = PRIMARY_PHONE_KEY_PRIORITY
    .map((key) => fields.find((field) => field.key === key))
    .find((field) => field && getPhoneFieldMobileRecipients(records, [field.key]).length > 0);
  if (primaryField) return [primaryField.key];

  const firstPopulated = fields.find((field) => getPhoneFieldMobileRecipients(records, [field.key]).length > 0);
  if (firstPopulated) return [firstPopulated.key];

  const declaredPrimary = PRIMARY_PHONE_KEY_PRIORITY.find((key) => fields.some((field) => field.key === key));
  if (declaredPrimary) return [declaredPrimary];
  return fields[0] ? [fields[0].key] : [];
};

export const getRecordPhoneCandidates = (
  moduleId?: string | null,
  record?: Record<string, any> | null,
  preferredPhone?: unknown
) => {
  const items: Array<{ raw: string; normalized: string }> = [];
  const pushPhone = (value: unknown) => {
    const raw = String(value || '').trim();
    if (!raw) return;
    const normalized = normalizePhoneForStorage(raw);
    const dedupeKey = normalized || raw;
    if (!dedupeKey) return;
    if (items.some((item) => item.normalized === dedupeKey)) return;
    items.push({ raw, normalized: dedupeKey });
  };

  pushPhone(preferredPhone);

  const moduleConfig = moduleId ? MODULES[moduleId] : null;
  const phoneKeys = [
    ...((moduleConfig?.fields || [])
      .filter((field: any) => field?.type === 'phone')
      .map((field: any) => String(field?.key || '').trim())
      .filter(Boolean)),
    ...DEFAULT_PHONE_KEYS,
  ];

  const visited = new Set<string>();
  phoneKeys.forEach((key) => {
    if (!key || visited.has(key)) return;
    visited.add(key);
    pushPhone(record?.[key]);
  });

  return items.map((item) => item.raw);
};

export const getPrimaryRecordPhone = (
  moduleId?: string | null,
  record?: Record<string, any> | null,
  preferredPhone?: unknown
) => {
  return getRecordPhoneCandidates(moduleId, record, preferredPhone)[0] || '';
};

export const getRecordBotTargets = (record?: Record<string, any> | null) => {
  return {
    telegram: String(record?.telegram_chat_id || '').trim(),
    bale: String(record?.bale_chat_id || '').trim(),
    rubika: String(record?.rubika_chat_id || '').trim(),
  };
};

export const hasAnyRecordBotTarget = (record?: Record<string, any> | null) => {
  const targets = getRecordBotTargets(record);
  return Boolean(targets.telegram || targets.bale || targets.rubika);
};

export const getMessageTemplateVariables = (
  moduleId?: string | null,
  record?: Record<string, any> | null
) => {
  const moduleConfig = moduleId ? MODULES[moduleId] : null;
  const seen = new Set<string>();
  const items: Array<{ key: string; label: string; token: string }> = [];
  const labelMap = new Map<string, string>();

  getWorkflowConditionFields(String(moduleId || '')).forEach((field: any) => {
    const key = String(field?.key || '').trim();
    if (!key) return;
    labelMap.set(key, getFieldLabelFa(field, { moduleId, fallback: field?.label || key }));
  });

  (moduleConfig?.blocks || []).forEach((block: any) => {
    (block?.tableColumns || []).forEach((column: any) => {
      const key = String(column?.key || '').trim();
      if (!key) return;
      if (!labelMap.has(key)) {
        labelMap.set(key, String(column?.title || key).trim() || key);
      }
      const blockScopedKey = `${String(block?.id || '').trim()}.${key}`;
      if (String(block?.id || '').trim() && !labelMap.has(blockScopedKey)) {
        labelMap.set(
          blockScopedKey,
          `${String(block?.titles?.fa || block?.title || block?.id || '').trim() || 'جدول'}: ${
            String(column?.title || key).trim() || key
          }`
        );
      }
    });
  });

  const pushVariable = (key: string, label?: string) => {
    const normalizedKey = String(key || '').trim();
    if (!normalizedKey || seen.has(normalizedKey)) return;
    seen.add(normalizedKey);
    items.push({
      key: normalizedKey,
      label: String(label || normalizedKey).trim() || normalizedKey,
      token: `{{${normalizedKey}}}`,
    });
  };

  if (moduleId?.startsWith('instagram_')) INSTAGRAM_TEMPLATE_VARIABLES.forEach(item => pushVariable(item.key, item.label));

  getWorkflowConditionFields(String(moduleId || '')).forEach((field: any) => {
    pushVariable(String(field?.key || ''), getFieldLabelFa(field, { moduleId, fallback: field?.key || '' }));
  });

  Object.keys(record || {}).forEach((key) => {
    const label = labelMap.get(key);
    if (label) pushVariable(key, label);
  });

  return items;
};
