import { FieldType, type ModuleField } from '../types';
import { MODULES } from '../moduleRegistry';
import { getFieldLabelFa } from './fieldLabel';
import type { PermissionMap, RecordScope, ViewConditionGroup } from './permissions';
import type { NotificationUnreadSection, NotificationUnreadSummaryMap } from './notificationUnreadSummary';

export const MESSAGING_CHANNEL_KEYS = [
  'sms',
  'voip',
  'whatsapp',
  'instagram',
  'bot_group',
  'bot_direct',
  'email',
  'internal_groups',
] as const;

export type MessagingChannelKey = typeof MESSAGING_CHANNEL_KEYS[number];
export type ChannelDirection = 'inbound' | 'outbound';
export type ChannelRuleDirection = 'all' | ChannelDirection;
export type ChannelCounterpartyEntityKey = 'customers' | 'suppliers' | 'employees';

export interface ChannelAllowedEntities {
  customers: boolean;
  suppliers: boolean;
  employees: boolean;
}

export const DEFAULT_CHANNEL_ALLOWED_ENTITIES: ChannelAllowedEntities = {
  customers: true,
  suppliers: true,
  employees: true,
};

export interface ChannelAccessRule {
  id: string;
  label?: string;
  direction: ChannelRuleDirection;
  scope: RecordScope;
  include_unmatched: boolean;
  notify: boolean;
  app_notify: boolean;
  allowed_entities: ChannelAllowedEntities;
  view_conditions: ViewConditionGroup;
}

export interface ChannelAccessPolicy {
  enabled: boolean;
  view_inbound: boolean;
  view_outbound: boolean;
  send: boolean;
  manage: boolean;
  notify: boolean;
  app_notify: boolean;
  include_unmatched: boolean;
  scope: RecordScope;
  allowed_entities: ChannelAllowedEntities;
  view_conditions: ViewConditionGroup;
  rules?: ChannelAccessRule[];
}

export interface ChannelMeta {
  key: MessagingChannelKey;
  label: string;
  description: string;
  supportsDirection: boolean;
  supportsManage: boolean;
  supportsUnmatched: boolean;
  supportsRules?: boolean;
  inboundLabel: string;
  outboundLabel: string;
  sendLabel: string;
  manageLabel?: string;
  unmatchedLabel?: string;
  scopeSectionLabel?: string;
  scopeLabels?: Record<RecordScope, string>;
}

export const MESSAGING_CHANNEL_META: readonly ChannelMeta[] = [
  {
    key: 'sms',
    label: 'پیامک',
    description: 'پیامک‌های دریافتی و ارسالی مرتبط با مشتریان، سرنخ‌ها و خطوط سازمان',
    supportsDirection: true,
    supportsManage: false,
    supportsUnmatched: true,
    supportsRules: true,
    inboundLabel: 'پیامک‌های دریافتی',
    outboundLabel: 'پیامک‌های ارسالی',
    sendLabel: 'ارسال پیامک',
    unmatchedLabel: 'پیامک‌های شماره‌های ناشناس (بدون پرونده)',
  },
  {
    key: 'voip',
    label: 'تماس تلفنی (VoIP)',
    description: 'تماس‌های ورودی و خروجی، گزارش تماس‌ها و اعلان‌های مرکز تماس',
    supportsDirection: true,
    supportsManage: false,
    supportsUnmatched: true,
    supportsRules: true,
    inboundLabel: 'تماس‌های ورودی',
    outboundLabel: 'تماس‌های خروجی',
    sendLabel: 'برقراری تماس (تلفن اینترنتی)',
    unmatchedLabel: 'تماس‌های شماره‌های ناشناس (بدون پرونده)',
    scopeSectionLabel: 'محدودهٔ تماس‌های قابل مشاهده (داخلی / نقش / مخاطبان)',
    scopeLabels: {
      all: 'همهٔ تماس‌های سازمان',
      own: 'فقط تماس‌های مرتبط با داخلی خود کاربر',
      team: 'فقط تماس‌های مرتبط با نقش کاربر',
      subtree: 'تماس‌های زیرمجموعهٔ چارت',
    },
  },
  {
    key: 'whatsapp',
    label: 'واتساپ',
    description: 'گفتگوهای دریافتی، ارسالی و اعلان‌های صندوق واتساپ',
    supportsDirection: true,
    supportsManage: true,
    supportsUnmatched: true,
    supportsRules: true,
    inboundLabel: 'پیام‌های دریافتی',
    outboundLabel: 'پیام‌های ارسالی',
    sendLabel: 'ارسال و پاسخ پیام',
    manageLabel: 'مدیریت گفتگو (مسدودسازی / اتصال مخاطب / حذف)',
  },
  {
    key: 'instagram',
    label: 'اینستاگرام',
    description: 'دایرکت‌ها، پیام‌های دریافتی و ارسالی و اعلان‌های پیج‌های متصل',
    supportsDirection: true,
    supportsManage: true,
    supportsUnmatched: true,
    supportsRules: true,
    inboundLabel: 'پیام‌های دریافتی',
    outboundLabel: 'پیام‌های ارسالی',
    sendLabel: 'ارسال و پاسخ پیام',
    manageLabel: 'مدیریت گفتگو (مسدودسازی / اتصال مخاطب / حذف)',
  },
  {
    key: 'bot_group',
    label: 'گروه‌های بات',
    description: 'پیام‌های گروه‌های متصل به بات (ایتا، بله، تلگرام، روبیکا)',
    supportsDirection: true,
    supportsManage: true,
    supportsUnmatched: true,
    supportsRules: true,
    inboundLabel: 'پیام‌های دریافتی گروه',
    outboundLabel: 'پیام‌های ارسالی گروه',
    sendLabel: 'ارسال پیام در گروه',
    manageLabel: 'مدیریت گروه و تنظیمات بات',
  },
  {
    key: 'bot_direct',
    label: 'پی‌وی بات',
    description: 'گفتگوهای خصوصی مخاطبان از طریق بات‌های سازمانی',
    supportsDirection: true,
    supportsManage: true,
    supportsUnmatched: true,
    supportsRules: true,
    inboundLabel: 'پیام‌های دریافتی',
    outboundLabel: 'پیام‌های ارسالی',
    sendLabel: 'ارسال و پاسخ پیام',
    manageLabel: 'مدیریت گفتگو (مسدودسازی / اتصال مخاطب / حذف)',
  },
  {
    key: 'email',
    label: 'ایمیل',
    description: 'ایمیل‌های دریافتی، ارسالی و اعلان‌های حساب ایمیل سازمان',
    supportsDirection: true,
    supportsManage: false,
    supportsUnmatched: true,
    supportsRules: true,
    inboundLabel: 'ایمیل‌های دریافتی',
    outboundLabel: 'ایمیل‌های ارسالی',
    sendLabel: 'ارسال و پاسخ ایمیل',
    unmatchedLabel: 'ایمیل‌های ناشناس (بدون پرونده)',
  },
  {
    key: 'internal_groups',
    label: 'گروه‌های داخلی',
    description: 'پیام‌ها، ایجاد، ویرایش و اعلان‌های گروه‌های چت داخلی سازمان',
    supportsDirection: false,
    supportsManage: true,
    supportsUnmatched: false,
    supportsRules: false,
    inboundLabel: 'پیام‌های دریافتی',
    outboundLabel: 'پیام‌های ارسالی',
    sendLabel: 'ارسال پیام در گروه‌های داخلی',
    manageLabel: 'ساخت و ویرایش گروه‌های داخلی',
  },
] as const;

const EMPTY_CONDITIONS: ViewConditionGroup = { conditions_all: [], conditions_any: [] };

const normalizeScope = (value: unknown): RecordScope => (
  value === 'own' || value === 'team' || value === 'subtree' || value === 'all' ? value : 'all'
);

const normalizeConditions = (raw: unknown): ViewConditionGroup => {
  if (!raw || typeof raw !== 'object') return { conditions_all: [], conditions_any: [] };
  const group = raw as Record<string, any>;
  return {
    conditions_all: Array.isArray(group.conditions_all) ? group.conditions_all : [],
    conditions_any: Array.isArray(group.conditions_any) ? group.conditions_any : [],
  };
};

const normalizeDirection = (dir?: string | null): ChannelDirection => {
  const clean = String(dir || '').trim().toLowerCase();
  if (clean === 'outbound' || clean === 'outgoing' || clean === 'sent') return 'outbound';
  return 'inbound';
};

const normalizeRuleDirection = (value: unknown): ChannelRuleDirection => (
  value === 'inbound' || value === 'outbound' || value === 'all' ? value : 'all'
);

const normalizeAllowedEntities = (raw: unknown): ChannelAllowedEntities => {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CHANNEL_ALLOWED_ENTITIES };
  }
  const obj = raw as Record<string, any>;
  return {
    customers: obj.customers !== false,
    suppliers: obj.suppliers !== false,
    employees: obj.employees !== false,
  };
};

export const hasEntityRestriction = (entities?: Partial<ChannelAllowedEntities> | null): boolean => (
  entities?.customers === false || entities?.suppliers === false || entities?.employees === false
);

export const stripDisabledEntityConditions = (
  group: ViewConditionGroup | null | undefined,
  allowedEntities?: Partial<ChannelAllowedEntities> | null,
): ViewConditionGroup => {
  const normalized = normalizeConditions(group);
  const entities = normalizeAllowedEntities(allowedEntities);
  const keepCondition = (cond: any): boolean => {
    const field = String(cond?.field || '').trim().toLowerCase();
    if (!entities.customers && field.startsWith('customer.')) return false;
    if (!entities.suppliers && field.startsWith('supplier.')) return false;
    if (!entities.employees && field.startsWith('employee.')) return false;
    return true;
  };
  return {
    conditions_all: (normalized.conditions_all || []).filter(keepCondition),
    conditions_any: (normalized.conditions_any || []).filter(keepCondition),
  };
};

const normalizeRules = (raw: unknown): ChannelAccessRule[] => {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, any> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const notify = item.notify !== false;
      const appNotify = item.app_notify === undefined ? notify : item.app_notify !== false;
      return {
        id: String(item.id || `rule_${idx + 1}`).trim() || `rule_${idx + 1}`,
        label: typeof item.label === 'string' ? item.label : '',
        direction: normalizeRuleDirection(item.direction),
        scope: normalizeScope(item.scope),
        include_unmatched: item.include_unmatched !== false,
        notify,
        app_notify: appNotify,
        allowed_entities: normalizeAllowedEntities(item.allowed_entities),
        view_conditions: normalizeConditions(item.view_conditions),
      };
    });
};

export const createEmptyChannelAccessRule = (
  index = 1,
  defaults?: Partial<Pick<ChannelAccessRule, 'notify' | 'app_notify' | 'allowed_entities'>>,
): ChannelAccessRule => ({
  id: `rule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  label: `حالت ${index}`,
  direction: 'inbound',
  scope: 'own',
  include_unmatched: false,
  notify: defaults?.notify !== false,
  app_notify: defaults?.app_notify !== false,
  allowed_entities: normalizeAllowedEntities(defaults?.allowed_entities),
  view_conditions: { conditions_all: [], conditions_any: [] },
});

export const countChannelConditions = (policy?: Partial<ChannelAccessPolicy> | null) => {
  const base = (policy?.view_conditions?.conditions_all?.length || 0)
    + (policy?.view_conditions?.conditions_any?.length || 0);
  const inRules = (policy?.rules || []).reduce(
    (sum, rule) => sum + (rule.view_conditions?.conditions_all?.length || 0) + (rule.view_conditions?.conditions_any?.length || 0),
    0,
  );
  return base + inRules;
};

export const countChannelRules = (policy?: Partial<ChannelAccessPolicy> | null) =>
  (policy?.rules || []).length;

/** Derives a normalized channel policy with full backward compatibility for legacy __communications keys. */
export const resolveChannelPermission = (
  permissions: PermissionMap | null | undefined,
  channel: MessagingChannelKey,
): ChannelAccessPolicy => {
  const comm = (permissions?.__communications || {}) as Record<string, any>;
  const fields = (comm.fields || {}) as Record<string, any>;
  const canViewRoot = comm.view !== false;
  const canEditRoot = canViewRoot && comm.edit !== false;

  const explicit = comm.channel_policies?.[channel];
  if (explicit && typeof explicit === 'object') {
    const enabled = canViewRoot && explicit.enabled !== false;
    const notify = enabled && explicit.notify !== false;
    const appNotify = enabled && (explicit.app_notify === undefined ? explicit.notify !== false : explicit.app_notify !== false);
    return {
      enabled,
      view_inbound: enabled && explicit.view_inbound !== false,
      view_outbound: enabled && explicit.view_outbound !== false,
      send: enabled && canEditRoot && explicit.send !== false,
      manage: enabled && canEditRoot && explicit.manage === true,
      notify,
      app_notify: appNotify,
      include_unmatched: enabled && explicit.include_unmatched !== false,
      scope: normalizeScope(explicit.scope),
      allowed_entities: normalizeAllowedEntities(explicit.allowed_entities),
      view_conditions: normalizeConditions(explicit.view_conditions),
      rules: normalizeRules(explicit.rules),
    };
  }

  // Backward-compatible derivation from legacy fields and voip_call_reports
  if (channel === 'sms') {
    const enabled = canViewRoot && fields.use_sms !== false;
    return {
      enabled,
      view_inbound: enabled,
      view_outbound: enabled,
      send: enabled && canEditRoot,
      manage: false,
      notify: enabled,
      app_notify: enabled,
      include_unmatched: enabled,
      scope: 'all',
      allowed_entities: { ...DEFAULT_CHANNEL_ALLOWED_ENTITIES },
      view_conditions: { ...EMPTY_CONDITIONS },
    };
  }

  if (channel === 'voip') {
    const voipPerm = (permissions?.voip_call_reports || {}) as Record<string, any>;
    const enabled = canViewRoot && fields.use_voip !== false && voipPerm.view !== false;
    return {
      enabled,
      view_inbound: enabled,
      view_outbound: enabled,
      send: enabled && canEditRoot,
      manage: false,
      notify: enabled,
      app_notify: enabled,
      include_unmatched: enabled,
      scope: normalizeScope(voipPerm.record_scope),
      allowed_entities: { ...DEFAULT_CHANNEL_ALLOWED_ENTITIES },
      view_conditions: normalizeConditions(voipPerm.view_conditions),
    };
  }

  if (channel === 'whatsapp' || channel === 'bot_group' || channel === 'bot_direct') {
    const enabled = canViewRoot && fields.use_bot_channels !== false;
    const manage = enabled && canEditRoot && (fields.remove_bot_direct === true || fields.block_bot_direct === true);
    return {
      enabled,
      view_inbound: enabled,
      view_outbound: enabled,
      send: enabled && canEditRoot,
      manage,
      notify: enabled,
      app_notify: enabled,
      include_unmatched: enabled,
      scope: 'all',
      allowed_entities: { ...DEFAULT_CHANNEL_ALLOWED_ENTITIES },
      view_conditions: { ...EMPTY_CONDITIONS },
    };
  }

  if (channel === 'email') {
    const enabled = canViewRoot && fields.use_email !== false;
    return {
      enabled,
      view_inbound: enabled,
      view_outbound: enabled,
      send: enabled && canEditRoot && fields.send_email !== false,
      manage: false,
      notify: enabled,
      app_notify: enabled,
      include_unmatched: enabled,
      scope: 'all',
      allowed_entities: { ...DEFAULT_CHANNEL_ALLOWED_ENTITIES },
      view_conditions: { ...EMPTY_CONDITIONS },
    };
  }

  if (channel === 'internal_groups') {
    const enabled = canViewRoot && fields.panel_access !== false;
    return {
      enabled,
      view_inbound: enabled,
      view_outbound: enabled,
      send: enabled && canEditRoot && fields.send_internal !== false,
      manage: enabled && canEditRoot && fields.manage_groups !== false,
      notify: enabled,
      app_notify: enabled,
      include_unmatched: true,
      scope: 'all',
      allowed_entities: { ...DEFAULT_CHANNEL_ALLOWED_ENTITIES },
      view_conditions: { ...EMPTY_CONDITIONS },
    };
  }

  // instagram
  return {
    enabled: canViewRoot,
    view_inbound: canViewRoot,
    view_outbound: canViewRoot,
    send: canViewRoot && canEditRoot,
    manage: false,
    notify: canViewRoot,
    app_notify: canViewRoot,
    include_unmatched: canViewRoot,
    scope: 'all',
    allowed_entities: { ...DEFAULT_CHANNEL_ALLOWED_ENTITIES },
    view_conditions: { ...EMPTY_CONDITIONS },
  };
};

export const resolveAllChannelPermissions = (
  permissions: PermissionMap | null | undefined,
): Record<MessagingChannelKey, ChannelAccessPolicy> => {
  const result = {} as Record<MessagingChannelKey, ChannelAccessPolicy>;
  for (const key of MESSAGING_CHANNEL_KEYS) {
    result[key] = resolveChannelPermission(permissions, key);
  }
  return result;
};

/** Keeps legacy boolean fields aligned when saving the unified channel matrix. */
export const syncLegacyFieldsFromChannelPolicy = (
  currentFields: Record<string, any> | undefined,
  channel: MessagingChannelKey,
  policy: ChannelAccessPolicy,
  allPolicies?: Partial<Record<MessagingChannelKey, ChannelAccessPolicy>>,
): Record<string, any> => {
  const next = { ...(currentFields || {}) };
  if (channel === 'sms') next.use_sms = policy.enabled;
  if (channel === 'voip') next.use_voip = policy.enabled;
  if (channel === 'email') {
    next.use_email = policy.enabled;
    next.send_email = policy.enabled && policy.send;
  }
  if (channel === 'internal_groups') {
    next.send_internal = policy.enabled && policy.send;
    next.manage_groups = policy.enabled && policy.manage;
  }
  if (channel === 'whatsapp' || channel === 'bot_group' || channel === 'bot_direct') {
    const wa = channel === 'whatsapp' ? policy : allPolicies?.whatsapp;
    const bg = channel === 'bot_group' ? policy : allPolicies?.bot_group;
    const bd = channel === 'bot_direct' ? policy : allPolicies?.bot_direct;
    if (wa || bg || bd) {
      next.use_bot_channels = Boolean(wa?.enabled || bg?.enabled || bd?.enabled);
    }
    if (channel === 'bot_direct' || channel === 'whatsapp') {
      next.remove_bot_direct = Boolean((bd?.enabled && bd?.manage) || (wa?.enabled && wa?.manage));
      next.block_bot_direct = Boolean((bd?.enabled && bd?.manage) || (wa?.enabled && wa?.manage));
    }
  }
  return next;
};

export interface ChannelAccessEventContext {
  direction?: string | null;
  forNotify?: boolean;
  forAppNotify?: boolean;
  moduleId?: string | null;
  recordId?: string | null;
  assigneeId?: string | null;
  assigneeRoleId?: string | null;
  createdBy?: string | null;
  tags?: string[] | null;
  extra?: Record<string, any> | null;
  viewer?: {
    userId?: string | null;
    roleId?: string | null;
    voipExtension?: string | null;
    voipOperatorCode?: string | null;
    allowedUserIds?: string[] | null;
    allowedRoleIds?: string[] | null;
  } | null;
}

const normalizeTagList = (raw: unknown): string[] => {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item || '').trim().toLowerCase()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    return raw.split(/[،,]/g).map((item) => item.trim().toLowerCase()).filter(Boolean);
  }
  return [];
};

const RELATED_ENTITY_PREFIX_TO_MODULE: Record<string, string> = {
  customer: 'customers',
  supplier: 'suppliers',
  employee: 'employees',
};

const resolveConditionActualValue = (
  rawField: string,
  ctx: ChannelAccessEventContext,
  direction: ChannelDirection,
): unknown => {
  if (rawField === 'direction') return direction;
  if (rawField === 'module_id') return ctx.moduleId ?? '';

  const extra = (ctx.extra && typeof ctx.extra === 'object') ? ctx.extra : null;
  if (extra && rawField in extra && extra[rawField] !== undefined) {
    return extra[rawField];
  }

  const dotIdx = rawField.indexOf('.');
  if (dotIdx > 0) {
    const prefix = rawField.slice(0, dotIdx);
    const subKey = rawField.slice(dotIdx + 1);
    const targetModule = RELATED_ENTITY_PREFIX_TO_MODULE[prefix];
    if (targetModule && subKey) {
      if (extra) {
        const nested = extra[prefix] ?? extra[targetModule];
        if (nested && typeof nested === 'object' && subKey in nested && nested[subKey] !== undefined) {
          return nested[subKey];
        }
      }
      if (subKey === 'tags' && String(ctx.moduleId || '').trim().toLowerCase() === targetModule && ctx.tags) {
        return ctx.tags;
      }
      if (extra && String(ctx.moduleId || '').trim().toLowerCase() === targetModule && subKey in extra) {
        return extra[subKey];
      }
    }
  }

  return extra?.[rawField];
};

const toComparableNumber = (val: unknown): number | null => {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[,\u066C\s]/g, '').replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

const toComparableBoolean = (val: unknown): boolean => {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  const s = String(val ?? '').trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes' || s === 'بله' || s === 'فعال';
};

const evalSingleChannelCondition = (
  condition: Record<string, any>,
  ctx: ChannelAccessEventContext,
  direction: ChannelDirection,
): boolean => {
  const field = String(condition?.field || '').trim().toLowerCase();
  if (!field) return true;
  const op = String(condition?.operator || 'eq').trim().toLowerCase();
  const rawVal = condition?.value;
  const matchValues = Array.isArray(rawVal)
    ? rawVal.map((item) => String(item ?? '').trim().toLowerCase()).filter(Boolean)
    : rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== ''
      ? [String(rawVal).trim().toLowerCase()]
      : [];
  const strVal = matchValues[0] || '';

  const isTagField = field === 'tags'
    || field === 'customer_tags'
    || field === 'conversation_tags'
    || field === 'page_tags'
    || field.endsWith('.tags');

  if (isTagField) {
    const rawTags = field.includes('.')
      ? resolveConditionActualValue(field, ctx, direction)
      : (ctx.tags ?? ctx.extra?.[field]);
    const actualTags = normalizeTagList(rawTags);
    if (op === 'is_null' || op === 'empty') return actualTags.length === 0;
    if (op === 'not_null' || op === 'not_empty') return actualTags.length > 0;
    if (op === 'contains' || op === 'in' || op === 'eq') {
      return matchValues.some((mv) => actualTags.includes(mv));
    }
    if (op === 'not_contains' || op === 'not_in' || op === 'neq') {
      return !matchValues.some((mv) => actualTags.includes(mv));
    }
    if (op === 'multi_count_gt') {
      const targetNum = toComparableNumber(rawVal);
      return targetNum !== null && actualTags.length > targetNum;
    }
    if (op === 'multi_count_lt') {
      const targetNum = toComparableNumber(rawVal);
      return targetNum !== null && actualTags.length < targetNum;
    }
    return true;
  }

  const rawActual = resolveConditionActualValue(field, ctx, direction);

  if (op === 'is_true') return toComparableBoolean(rawActual) === true;
  if (op === 'is_false') return toComparableBoolean(rawActual) === false;

  if (Array.isArray(rawActual)) {
    const list = normalizeTagList(rawActual);
    if (op === 'is_null' || op === 'empty') return list.length === 0;
    if (op === 'not_null' || op === 'not_empty') return list.length > 0;
    if (op === 'contains' || op === 'in' || op === 'eq') return matchValues.some((mv) => list.includes(mv));
    if (op === 'not_contains' || op === 'not_in' || op === 'neq') return !matchValues.some((mv) => list.includes(mv));
    if (op === 'multi_count_gt') {
      const targetNum = toComparableNumber(rawVal);
      return targetNum !== null && list.length > targetNum;
    }
    if (op === 'multi_count_lt') {
      const targetNum = toComparableNumber(rawVal);
      return targetNum !== null && list.length < targetNum;
    }
    return true;
  }

  const actual = rawActual === undefined || rawActual === null ? '' : String(rawActual).trim().toLowerCase();

  if (op === 'is_null' || op === 'empty') return actual === '';
  if (op === 'not_null' || op === 'not_empty') return actual !== '';
  if (op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') {
    const leftNum = toComparableNumber(rawActual);
    const rightNum = toComparableNumber(rawVal);
    if (leftNum === null || rightNum === null) return false;
    if (op === 'gt') return leftNum > rightNum;
    if (op === 'gte') return leftNum >= rightNum;
    if (op === 'lt') return leftNum < rightNum;
    return leftNum <= rightNum;
  }
  if (op === 'eq') return actual === strVal;
  if (op === 'neq') return actual !== strVal;
  if (op === 'contains') return !strVal || actual.includes(strVal);
  if (op === 'not_contains') return !strVal || !actual.includes(strVal);
  if (op === 'starts_with') return !strVal || actual.startsWith(strVal);
  if (op === 'ends_with') return !strVal || actual.endsWith(strVal);
  if (op === 'in') return matchValues.includes(actual);
  if (op === 'not_in') return !matchValues.includes(actual);
  return true;
};

const resolveEventCounterpartyEntity = (
  ctx: ChannelAccessEventContext,
): ChannelCounterpartyEntityKey | null => {
  const mod = String(ctx.moduleId || '').trim().toLowerCase();
  if (mod === 'customers' || mod === 'suppliers' || mod === 'employees') return mod;
  const extra = (ctx.extra && typeof ctx.extra === 'object') ? ctx.extra : null;
  if (extra) {
    if (String(extra.customer_id || '').trim()) return 'customers';
    if (String(extra.supplier_id || '').trim()) return 'suppliers';
    if (String(extra.employee_id || '').trim()) return 'employees';
  }
  return null;
};

const normalizeExtToken = (val: unknown): string =>
  String(val ?? '').trim().replace(/\s+/g, '').toLowerCase();

const matchesScopeAndConditions = (
  channel: MessagingChannelKey,
  rule: {
    direction: ChannelRuleDirection;
    scope: RecordScope;
    include_unmatched: boolean;
    notify: boolean;
    app_notify: boolean;
    allowed_entities: ChannelAllowedEntities;
    view_conditions: ViewConditionGroup;
  },
  ctx: ChannelAccessEventContext,
  direction: ChannelDirection,
  enforceEntities = true,
): boolean => {
  if (rule.direction !== 'all' && rule.direction !== direction) return false;
  if (ctx.forNotify && !rule.notify) return false;
  if (ctx.forAppNotify && !rule.app_notify) return false;

  if (enforceEntities) {
    const counterpartyEntity = resolveEventCounterpartyEntity(ctx);
    if (counterpartyEntity && rule.allowed_entities[counterpartyEntity] === false) {
      return false;
    }
  }

  const hasLinkedRecord = Boolean(String(ctx.recordId || '').trim());
  if (!hasLinkedRecord && !rule.include_unmatched) return false;

  if (rule.scope !== 'all' && ctx.viewer && (channel === 'voip' || hasLinkedRecord)) {
    const userId = String(ctx.viewer.userId || '').trim();
    const roleId = String(ctx.viewer.roleId || '').trim();
    const ownerUser = String(ctx.assigneeId || ctx.createdBy || '').trim();
    const ownerRole = String(ctx.assigneeRoleId || '').trim();
    const allowedUsers = new Set((ctx.viewer.allowedUserIds || []).map(String));
    const allowedRoles = new Set((ctx.viewer.allowedRoleIds || []).map(String));
    if (channel === 'voip') {
      const extra = (ctx.extra && typeof ctx.extra === 'object') ? ctx.extra : {};
      const viewerExts = new Set(
        [ctx.viewer.voipExtension, ctx.viewer.voipOperatorCode]
          .map(normalizeExtToken)
          .filter(Boolean),
      );
      const callExts = [extra.extension, extra.operator_code, extra.dial_extension]
        .map(normalizeExtToken)
        .filter(Boolean);
      const matchesOwnExtension = viewerExts.size > 0 && callExts.some((ext) => viewerExts.has(ext));
      const matchOwnUser = Boolean(userId && ownerUser === userId);
      const matchOwn = matchOwnUser || matchesOwnExtension;
      const matchTeam = matchOwn
        || Boolean(roleId && ownerRole === roleId)
        || Boolean(ownerUser && allowedUsers.has(ownerUser))
        || Boolean(ownerRole && allowedRoles.has(ownerRole));
      if (rule.scope === 'own' && !matchOwn) return false;
      if (rule.scope === 'team' && !matchTeam) return false;
      if (rule.scope === 'subtree' && !matchTeam) return false;
    } else if (rule.scope === 'own') {
      if (!userId || ownerUser !== userId) return false;
    } else if (rule.scope === 'team') {
      const matchUser = Boolean(userId && ownerUser === userId);
      const matchRole = Boolean(roleId && ownerRole === roleId);
      if (!matchUser && !matchRole) return false;
    } else if (rule.scope === 'subtree') {
      const matchUser = Boolean(ownerUser && (ownerUser === userId || allowedUsers.has(ownerUser)));
      const matchRole = Boolean(ownerRole && (ownerRole === roleId || allowedRoles.has(ownerRole)));
      if (!matchUser && !matchRole) return false;
    }
  }

  const allConds = rule.view_conditions?.conditions_all || [];
  for (const cond of allConds) {
    if (!evalSingleChannelCondition(cond as Record<string, any>, ctx, direction)) return false;
  }
  const anyConds = rule.view_conditions?.conditions_any || [];
  if (anyConds.length > 0) {
    const matched = anyConds.some((cond) => evalSingleChannelCondition(cond as Record<string, any>, ctx, direction));
    if (!matched) return false;
  }
  return true;
};

/** Evaluates whether the viewer can see/receive a channel message or call event. */
export const canAccessChannelMessage = (
  permissions: PermissionMap | null | undefined,
  channel: MessagingChannelKey,
  ctx: ChannelAccessEventContext = {},
): boolean => {
  const policy = resolveChannelPermission(permissions, channel);
  if (!policy.enabled) return false;

  const direction = normalizeDirection(ctx.direction);
  if (direction === 'inbound' && !policy.view_inbound) return false;
  if (direction === 'outbound' && !policy.view_outbound) return false;
  if (ctx.forNotify && !policy.notify) return false;
  if (ctx.forAppNotify && !policy.app_notify) return false;

  const enforceEntities = channel !== 'internal_groups';
  if (enforceEntities) {
    const counterpartyEntity = resolveEventCounterpartyEntity(ctx);
    if (counterpartyEntity && policy.allowed_entities[counterpartyEntity] === false) {
      return false;
    }
  }

  // Multi-rule mode: access is granted if ANY rule matches (OR across rules).
  // Inside each rule, its own direction, scope, unmatched flag, entity switches, AND/OR conditions apply.
  if (Array.isArray(policy.rules) && policy.rules.length > 0) {
    return policy.rules.some((rule) => matchesScopeAndConditions(channel, rule, ctx, direction, enforceEntities));
  }

  return matchesScopeAndConditions(channel, {
    direction: 'all',
    scope: policy.scope,
    include_unmatched: policy.include_unmatched,
    notify: policy.notify,
    app_notify: policy.app_notify,
    allowed_entities: policy.allowed_entities,
    view_conditions: policy.view_conditions,
  }, ctx, direction, enforceEntities);
};

export const isChannelPolicyNarrowed = (policy?: Partial<ChannelAccessPolicy> | null): boolean => {
  if (!policy) return false;
  if (policy.scope && policy.scope !== 'all') return true;
  if (hasEntityRestriction(policy.allowed_entities)) return true;
  if (Array.isArray(policy.rules) && policy.rules.length > 0) return true;
  if ((policy.view_conditions?.conditions_all?.length || 0) > 0) return true;
  if ((policy.view_conditions?.conditions_any?.length || 0) > 0) return true;
  return false;
};

export const isChannelAllowedForSummary = (
  permissions: PermissionMap | null | undefined,
  channel: MessagingChannelKey,
  options?: { forNotify?: boolean; forAppNotify?: boolean },
): boolean => {
  const policy = resolveChannelPermission(permissions, channel);
  if (!policy.enabled) return false;
  if (!policy.view_inbound && !policy.view_outbound) return false;
  if (options?.forNotify && !policy.notify) return false;
  if (options?.forAppNotify && !policy.app_notify) return false;
  if (Array.isArray(policy.rules) && policy.rules.length > 0) {
    const anyRuleAllows = policy.rules.some((rule) => {
      if (rule.direction === 'inbound' && !policy.view_inbound) return false;
      if (rule.direction === 'outbound' && !policy.view_outbound) return false;
      if (options?.forNotify && !rule.notify) return false;
      if (options?.forAppNotify && !rule.app_notify) return false;
      return true;
    });
    if (!anyRuleAllows) return false;
  }
  return true;
};

export const filterNotificationUnreadSummaryByPermissions = (
  summary: NotificationUnreadSummaryMap,
  permissions: PermissionMap | null | undefined,
  options?: {
    forNotify?: boolean;
    forAppNotify?: boolean;
    visibleCountsBySection?: Partial<Record<NotificationUnreadSection, number>>;
  },
): NotificationUnreadSummaryMap => {
  const next: NotificationUnreadSummaryMap = { ...summary };
  const visible = options?.visibleCountsBySection || {};
  const commRootDenied = permissions?.__communications?.view === false;

  if (commRootDenied) {
    next.instagram_messages = 0;
    next.notes = 0;
    next.bot_messages = 0;
    next.bot_group_messages = 0;
    next.bot_direct_messages = 0;
    next.sms_messages = 0;
    next.voip_calls = 0;
    return next;
  }

  const applySection = (section: NotificationUnreadSection, channel: MessagingChannelKey) => {
    const policy = resolveChannelPermission(permissions, channel);
    if (!isChannelAllowedForSummary(permissions, channel, options)) {
      next[section] = 0;
      return;
    }
    if (isChannelPolicyNarrowed(policy) && visible[section] !== undefined) {
      next[section] = Math.max(0, Math.min(Number(summary[section] || 0), Number(visible[section] || 0)));
    }
  };

  applySection('instagram_messages', 'instagram');
  applySection('sms_messages', 'sms');
  applySection('voip_calls', 'voip');
  applySection('bot_group_messages', 'bot_group');
  applySection('bot_direct_messages', 'bot_direct');

  // Legacy aggregate bot_messages section: only keep when at least one bot channel is allowed.
  const botGroupAllowed = isChannelAllowedForSummary(permissions, 'bot_group', options);
  const botDirectAllowed = isChannelAllowedForSummary(permissions, 'bot_direct', options);
  if (!botGroupAllowed && !botDirectAllowed) {
    next.bot_messages = 0;
  } else if (
    !botGroupAllowed
    || !botDirectAllowed
    || isChannelPolicyNarrowed(resolveChannelPermission(permissions, 'bot_group'))
    || isChannelPolicyNarrowed(resolveChannelPermission(permissions, 'bot_direct'))
  ) {
    const hasSplitCounts = Number(summary.bot_group_messages || 0) > 0 || Number(summary.bot_direct_messages || 0) > 0;
    if (hasSplitCounts) {
      next.bot_messages = next.bot_group_messages + next.bot_direct_messages;
    } else if (visible.bot_messages !== undefined) {
      next.bot_messages = Math.max(0, Math.min(Number(summary.bot_messages || 0), Number(visible.bot_messages || 0)));
    }
  }

  // notes mixes direct internal notes / agent notes with internal groups; if internal_groups is disabled/narrowed
  // and we know the permitted visible count, cap/replace with the permitted overlay count when notify-filtering.
  const internalGroupsPolicy = resolveChannelPermission(permissions, 'internal_groups');
  const internalGroupsAllowed = isChannelAllowedForSummary(permissions, 'internal_groups', options);
  if (!internalGroupsAllowed && visible.notes !== undefined) {
    next.notes = Math.max(0, Number(visible.notes || 0));
  } else if (isChannelPolicyNarrowed(internalGroupsPolicy) && visible.notes !== undefined) {
    next.notes = Math.max(0, Math.min(Number(summary.notes || 0), Number(visible.notes || 0)));
  }

  return next;
};

const FILTERABLE_ENTITY_FIELD_TYPES = new Set<FieldType>([
  FieldType.TEXT,
  FieldType.LONG_TEXT,
  FieldType.PHONE,
  FieldType.NUMBER,
  FieldType.PRICE,
  FieldType.STATUS,
  FieldType.SELECT,
  FieldType.MULTI_SELECT,
  FieldType.CHECKBOX,
  FieldType.DATE,
  FieldType.DATETIME,
  FieldType.RELATION,
  FieldType.USER,
  FieldType.TAGS,
]);

const ENTITY_CONDITION_SOURCES: ReadonlyArray<{
  prefix: 'customer' | 'supplier' | 'employee';
  moduleId: 'customers' | 'suppliers' | 'employees';
  labelPrefix: string;
}> = [
  { prefix: 'customer', moduleId: 'customers', labelPrefix: 'مشتری' },
  { prefix: 'supplier', moduleId: 'suppliers', labelPrefix: 'تأمین‌کننده' },
  { prefix: 'employee', moduleId: 'employees', labelPrefix: 'کارمند' },
];

const EXCLUDED_ENTITY_FIELD_KEYS = new Set([
  'id',
  'org_id',
  'avatar',
  'image_url',
  'photo',
  'created_at',
  'updated_at',
]);

const buildEntityConditionFields = (allowedEntities?: Partial<ChannelAllowedEntities> | null): ModuleField[] => {
  const entities = normalizeAllowedEntities(allowedEntities);
  const result: ModuleField[] = [];
  for (const source of ENTITY_CONDITION_SOURCES) {
    if (!entities[source.moduleId]) continue;
    const mod = MODULES[source.moduleId];
    const modFields = Array.isArray(mod?.fields) ? mod.fields : [];
    for (const field of modFields) {
      if (!field?.key || EXCLUDED_ENTITY_FIELD_KEYS.has(field.key)) continue;
      if (!FILTERABLE_ENTITY_FIELD_TYPES.has(field.type)) continue;
      const faLabel = getFieldLabelFa(field, { moduleId: source.moduleId, fallback: field.key });
      result.push({
        key: `${source.prefix}.${field.key}`,
        labels: {
          fa: `${source.labelPrefix} ← ${faLabel}`,
          en: `${source.prefix}.${field.key}`,
        },
        type: field.type,
        options: field.options,
        dynamicOptionsCategory: field.dynamicOptionsCategory,
        relationConfig: field.relationConfig,
        ...( { workflowOptionScopeModuleId: source.moduleId } as any ),
      });
    }
  }
  return result;
};

/** Field catalog passed directly into the existing WorkflowConditionsGroup component. */
export const getChannelConditionFields = (
  channel: MessagingChannelKey,
  allowedEntities?: Partial<ChannelAllowedEntities> | null,
): ModuleField[] => {
  const entities = normalizeAllowedEntities(allowedEntities);
  const moduleOptions = [
    ...(entities.customers ? [{ label: 'مشتریان', value: 'customers' }] : []),
    { label: 'سرنخ‌ها', value: 'leads' },
    ...(entities.suppliers ? [{ label: 'تأمین‌کنندگان', value: 'suppliers' }] : []),
    ...(entities.employees ? [{ label: 'همکاران', value: 'employees' }] : []),
  ];
  const common: ModuleField[] = [
    {
      key: 'tags',
      labels: { fa: 'پیشنهادی ← برچسب‌های مشتری / سرنخ', en: 'Linked record tags' },
      type: FieldType.TEXT,
    },
    {
      key: 'direction',
      labels: { fa: 'پیشنهادی ← جهت پیام / تماس', en: 'Direction' },
      type: FieldType.SELECT,
      options: [
        { label: 'دریافتی / ورودی', value: 'inbound' },
        { label: 'ارسالی / خروجی', value: 'outbound' },
      ],
    },
    {
      key: 'module_id',
      labels: { fa: 'پیشنهادی ← ماژول مرتبط', en: 'Related module' },
      type: FieldType.SELECT,
      options: moduleOptions,
    },
  ];

  let suggested: ModuleField[] = common;
  if (channel === 'voip') {
    suggested = [
      ...common,
      { key: 'extension', labels: { fa: 'پیشنهادی ← شماره داخلی', en: 'Extension' }, type: FieldType.TEXT },
      {
        key: 'call_status',
        labels: { fa: 'پیشنهادی ← وضعیت تماس', en: 'Call status' },
        type: FieldType.SELECT,
        options: [
          { label: 'پاسخ‌داده‌شده', value: 'answered' },
          { label: 'ازدست‌رفته', value: 'missed' },
          { label: 'تکمیل‌شده', value: 'completed' },
          { label: 'ناموفق', value: 'failed' },
          { label: 'در حال زنگ', value: 'ringing' },
        ],
      },
    ];
  } else if (channel === 'instagram') {
    suggested = [
      ...common,
      { key: 'conversation_tags', labels: { fa: 'پیشنهادی ← برچسب گفتگوی اینستاگرام', en: 'Conversation tags' }, type: FieldType.TEXT },
      { key: 'username', labels: { fa: 'پیشنهادی ← نام کاربری', en: 'Username' }, type: FieldType.TEXT },
    ];
  } else if (channel === 'sms') {
    suggested = [
      ...common,
      { key: 'sender', labels: { fa: 'پیشنهادی ← خط / فرستنده', en: 'Sender line' }, type: FieldType.TEXT },
      { key: 'phone_number', labels: { fa: 'پیشنهادی ← شماره تماس', en: 'Phone number' }, type: FieldType.TEXT },
    ];
  } else if (channel === 'whatsapp' || channel === 'bot_group' || channel === 'bot_direct') {
    suggested = [
      ...common,
      {
        key: 'channel_type',
        labels: { fa: 'پیشنهادی ← پلتفرم', en: 'Platform' },
        type: FieldType.SELECT,
        options: [
          { label: 'واتساپ', value: 'whatsapp' },
          { label: 'ایتا', value: 'eitaa' },
          { label: 'بله', value: 'bale' },
          { label: 'تلگرام', value: 'telegram' },
          { label: 'روبیکا', value: 'rubika' },
        ],
      },
    ];
  } else if (channel === 'email') {
    suggested = [
      ...common,
      { key: 'from_address', labels: { fa: 'پیشنهادی ← آدرس فرستنده', en: 'From address' }, type: FieldType.TEXT },
    ];
  } else if (channel === 'internal_groups') {
    return [
      { key: 'chat_group_name', labels: { fa: 'پیشنهادی ← نام گروه داخلی', en: 'Group name' }, type: FieldType.TEXT },
    ];
  }

  return [...suggested, ...buildEntityConditionFields(entities)];
};
