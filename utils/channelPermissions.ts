import { FieldType, type ModuleField } from '../types';
import type { PermissionMap, RecordScope, ViewConditionGroup } from './permissions';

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

export interface ChannelAccessRule {
  id: string;
  label?: string;
  direction: ChannelRuleDirection;
  scope: RecordScope;
  include_unmatched: boolean;
  notify: boolean;
  view_conditions: ViewConditionGroup;
}

export interface ChannelAccessPolicy {
  enabled: boolean;
  view_inbound: boolean;
  view_outbound: boolean;
  send: boolean;
  manage: boolean;
  notify: boolean;
  include_unmatched: boolean;
  scope: RecordScope;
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
}

export const MESSAGING_CHANNEL_META: readonly ChannelMeta[] = [
  {
    key: 'sms',
    label: 'پیامک',
    description: 'پیامک‌های دریافتی و ارسالی مرتبط با مشتریان، سرنخ‌ها و خطوط سازمان',
    supportsDirection: true,
    supportsManage: false,
    supportsUnmatched: true,
  },
  {
    key: 'voip',
    label: 'تماس تلفنی (VoIP)',
    description: 'تماس‌های ورودی و خروجی، گزارش تماس‌ها و اعلان‌های مرکز تماس',
    supportsDirection: true,
    supportsManage: false,
    supportsUnmatched: true,
  },
  {
    key: 'whatsapp',
    label: 'واتساپ',
    description: 'گفتگوهای دریافتی، ارسالی و اعلان‌های صندوق واتساپ',
    supportsDirection: true,
    supportsManage: true,
    supportsUnmatched: true,
  },
  {
    key: 'instagram',
    label: 'اینستاگرام',
    description: 'دایرکت‌ها، پیام‌های دریافتی و ارسالی و اعلان‌های پیج‌های متصل',
    supportsDirection: true,
    supportsManage: true,
    supportsUnmatched: true,
  },
  {
    key: 'bot_group',
    label: 'گروه‌های بات',
    description: 'پیام‌های گروه‌های متصل به بات (ایتا، بله، تلگرام، روبیکا)',
    supportsDirection: true,
    supportsManage: true,
    supportsUnmatched: true,
  },
  {
    key: 'bot_direct',
    label: 'پی‌وی بات',
    description: 'گفتگوهای خصوصی مخاطبان از طریق بات‌های سازمانی',
    supportsDirection: true,
    supportsManage: true,
    supportsUnmatched: true,
  },
  {
    key: 'email',
    label: 'ایمیل',
    description: 'ایمیل‌های دریافتی، ارسالی و اعلان‌های حساب ایمیل سازمان',
    supportsDirection: true,
    supportsManage: false,
    supportsUnmatched: true,
  },
  {
    key: 'internal_groups',
    label: 'گروه‌های داخلی',
    description: 'پیام‌ها، ایجاد، ویرایش و اعلان‌های گروه‌های چت داخلی سازمان',
    supportsDirection: false,
    supportsManage: true,
    supportsUnmatched: false,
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

const normalizeRules = (raw: unknown): ChannelAccessRule[] => {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, any> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      id: String(item.id || `rule_${idx + 1}`).trim() || `rule_${idx + 1}`,
      label: typeof item.label === 'string' ? item.label : '',
      direction: normalizeRuleDirection(item.direction),
      scope: normalizeScope(item.scope),
      include_unmatched: item.include_unmatched !== false,
      notify: item.notify !== false,
      view_conditions: normalizeConditions(item.view_conditions),
    }));
};

export const createEmptyChannelAccessRule = (index = 1): ChannelAccessRule => ({
  id: `rule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  label: `حالت ${index}`,
  direction: 'inbound',
  scope: 'own',
  include_unmatched: false,
  notify: true,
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
    return {
      enabled,
      view_inbound: enabled && explicit.view_inbound !== false,
      view_outbound: enabled && explicit.view_outbound !== false,
      send: enabled && canEditRoot && explicit.send !== false,
      manage: enabled && canEditRoot && explicit.manage === true,
      notify: enabled && explicit.notify !== false,
      include_unmatched: enabled && explicit.include_unmatched !== false,
      scope: normalizeScope(explicit.scope),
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
      include_unmatched: enabled,
      scope: 'all',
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
      include_unmatched: enabled,
      scope: normalizeScope(voipPerm.record_scope),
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
      include_unmatched: enabled,
      scope: 'all',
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
      include_unmatched: enabled,
      scope: 'all',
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
      include_unmatched: true,
      scope: 'all',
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
    include_unmatched: canViewRoot,
    scope: 'all',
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
    ? rawVal.map((item) => String(item || '').trim().toLowerCase()).filter(Boolean)
    : rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== ''
      ? [String(rawVal).trim().toLowerCase()]
      : [];
  const strVal = matchValues[0] || '';

  if (field === 'tags' || field === 'customer_tags' || field === 'conversation_tags' || field === 'page_tags') {
    const actualTags = normalizeTagList(ctx.tags ?? ctx.extra?.[field]);
    if (op === 'is_null' || op === 'empty') return actualTags.length === 0;
    if (op === 'not_null' || op === 'not_empty') return actualTags.length > 0;
    if (op === 'contains' || op === 'in' || op === 'eq') {
      return matchValues.some((mv) => actualTags.includes(mv));
    }
    if (op === 'not_contains' || op === 'not_in' || op === 'neq') {
      return !matchValues.some((mv) => actualTags.includes(mv));
    }
    return true;
  }

  const actual = field === 'direction'
    ? direction
    : field === 'module_id'
      ? String(ctx.moduleId || '').trim().toLowerCase()
      : String(ctx.extra?.[field] ?? '').trim().toLowerCase();

  if (op === 'is_null') return actual === '';
  if (op === 'not_null') return actual !== '';
  if (op === 'eq') return actual === strVal;
  if (op === 'neq') return actual !== strVal;
  if (op === 'contains') return !strVal || actual.includes(strVal);
  if (op === 'not_contains') return !strVal || !actual.includes(strVal);
  if (op === 'in') return matchValues.includes(actual);
  if (op === 'not_in') return !matchValues.includes(actual);
  return true;
};

const matchesScopeAndConditions = (
  rule: {
    direction: ChannelRuleDirection;
    scope: RecordScope;
    include_unmatched: boolean;
    notify: boolean;
    view_conditions: ViewConditionGroup;
  },
  ctx: ChannelAccessEventContext,
  direction: ChannelDirection,
): boolean => {
  if (rule.direction !== 'all' && rule.direction !== direction) return false;
  if (ctx.forNotify && !rule.notify) return false;

  const hasLinkedRecord = Boolean(String(ctx.recordId || '').trim());
  if (!hasLinkedRecord && !rule.include_unmatched) return false;

  if (rule.scope !== 'all' && hasLinkedRecord && ctx.viewer) {
    const userId = String(ctx.viewer.userId || '').trim();
    const roleId = String(ctx.viewer.roleId || '').trim();
    const ownerUser = String(ctx.assigneeId || ctx.createdBy || '').trim();
    const ownerRole = String(ctx.assigneeRoleId || '').trim();
    if (rule.scope === 'own') {
      if (!userId || ownerUser !== userId) return false;
    } else if (rule.scope === 'team') {
      const matchUser = Boolean(userId && ownerUser === userId);
      const matchRole = Boolean(roleId && ownerRole === roleId);
      if (!matchUser && !matchRole) return false;
    } else if (rule.scope === 'subtree') {
      const allowedUsers = new Set((ctx.viewer.allowedUserIds || []).map(String));
      const allowedRoles = new Set((ctx.viewer.allowedRoleIds || []).map(String));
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

  // Multi-rule mode: access is granted if ANY rule matches (OR across rules).
  // Inside each rule, its own direction, scope, unmatched flag, AND/OR conditions apply.
  if (Array.isArray(policy.rules) && policy.rules.length > 0) {
    return policy.rules.some((rule) => matchesScopeAndConditions(rule, ctx, direction));
  }

  return matchesScopeAndConditions({
    direction: 'all',
    scope: policy.scope,
    include_unmatched: policy.include_unmatched,
    notify: policy.notify,
    view_conditions: policy.view_conditions,
  }, ctx, direction);
};

/** Field catalog passed directly into the existing WorkflowConditionsGroup component. */
export const getChannelConditionFields = (channel: MessagingChannelKey): ModuleField[] => {
  const common: ModuleField[] = [
    {
      key: 'tags',
      labels: { fa: 'برچسب‌های مشتری / سرنخ', en: 'Linked record tags' },
      type: FieldType.TEXT,
    },
    {
      key: 'direction',
      labels: { fa: 'جهت پیام / تماس', en: 'Direction' },
      type: FieldType.SELECT,
      options: [
        { label: 'دریافتی / ورودی', value: 'inbound' },
        { label: 'ارسالی / خروجی', value: 'outbound' },
      ],
    },
    {
      key: 'module_id',
      labels: { fa: 'ماژول مرتبط', en: 'Related module' },
      type: FieldType.SELECT,
      options: [
        { label: 'مشتریان', value: 'customers' },
        { label: 'سرنخ‌ها', value: 'leads' },
        { label: 'تأمین‌کنندگان', value: 'suppliers' },
        { label: 'همکاران', value: 'employees' },
      ],
    },
  ];

  if (channel === 'voip') {
    return [
      ...common,
      { key: 'extension', labels: { fa: 'شماره داخلی', en: 'Extension' }, type: FieldType.TEXT },
      { key: 'call_status', labels: { fa: 'وضعیت تماس', en: 'Call status' }, type: FieldType.TEXT },
    ];
  }
  if (channel === 'instagram') {
    return [
      ...common,
      { key: 'conversation_tags', labels: { fa: 'برچسب گفتگوی اینستاگرام', en: 'Conversation tags' }, type: FieldType.TEXT },
      { key: 'username', labels: { fa: 'نام کاربری', en: 'Username' }, type: FieldType.TEXT },
    ];
  }
  if (channel === 'sms') {
    return [
      ...common,
      { key: 'sender', labels: { fa: 'خط / فرستنده', en: 'Sender line' }, type: FieldType.TEXT },
      { key: 'phone_number', labels: { fa: 'شماره تماس', en: 'Phone number' }, type: FieldType.TEXT },
    ];
  }
  if (channel === 'whatsapp' || channel === 'bot_group' || channel === 'bot_direct') {
    return [
      ...common,
      {
        key: 'channel_type',
        labels: { fa: 'پلتفرم', en: 'Platform' },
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
  }
  if (channel === 'email') {
    return [
      ...common,
      { key: 'from_address', labels: { fa: 'آدرس فرستنده', en: 'From address' }, type: FieldType.TEXT },
    ];
  }
  if (channel === 'internal_groups') {
    return [
      { key: 'chat_group_name', labels: { fa: 'نام گروه داخلی', en: 'Group name' }, type: FieldType.TEXT },
    ];
  }
  return common;
};
