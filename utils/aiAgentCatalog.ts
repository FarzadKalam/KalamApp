import { canViewAiAgentModule, hasAiSettingsAdminPermission } from '../supabase/functions/_shared/ai-agent-role-access';
import {
  AI_AGENT_CATALOG,
  AI_AGENT_KEYS,
  AGENT_CONVERSATION_PREFIX,
  AI_AGENT_PLAN_FEATURE_PREFIX,
  RETURN_INVOICE_PARENT_MODULES,
  getAiAgentPlanFeatureKey,
  getAgentDefinition,
  type AgentKey,
  type AiAgentDefinition,
} from '../supabase/functions/_shared/ai-agent-catalog';

export {
  AGENT_CONVERSATION_PREFIX,
  AI_AGENT_PLAN_FEATURE_PREFIX,
  getAiAgentPlanFeatureKey,
  RETURN_INVOICE_PARENT_MODULES,
  AGENT_TONE_STYLES,
  PRICING_ADJUSTMENT_SKILL_META,
  AI_AGENT_CATALOG,
  AI_AGENT_KEYS,
  getAgentDefinition,
  getAgentTitleFa,
  getAgentToneLabelFa,
  getAgentToneGuidanceFa,
  normalizeSelectedAgents,
} from '../supabase/functions/_shared/ai-agent-catalog';

export type {
  AgentKey,
  AgentToneStyle,
  AgentOnboardingQuestion,
  AiAgentDefinition,
} from '../supabase/functions/_shared/ai-agent-catalog';

const UUID_PATTERN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ACTION_TYPE_LABELS_FA: Record<string, string> = {
  create_record: 'ایجاد رکورد جدید',
  update_record: 'به‌روزرسانی رکورد',
  delete_record: 'حذف رکورد',
  record_creation: 'پیشنهاد ثبت رکورد',
  process_operation: 'اجرای عملیات فرآیند',
  pricing_adjustment: 'تغییر گروهی قیمت‌ها',
  create_workflow: 'ساخت یا ویرایش گردش‌کار',
  send_message: 'ارسال پیام',
  send_instagram_message: 'ارسال پیام اینستاگرام',
  reply_instagram_comment: 'پاسخ به کامنت اینستاگرام',
  create_showcase: 'ساخت کارت ویترین اینستاگرام',
};

const MODULE_LABELS_FA_FALLBACK: Record<string, string> = {
  customers: 'مشتریان',
  marketing_leads: 'سرنخ‌های بازاریابی',
  products: 'کالاها و خدمات',
  price_lists: 'لیست‌های قیمت',
  product_bundles: 'پکیج‌های محصول',
  invoices: 'فاکتور فروش',
  purchase_invoices: 'فاکتور خرید',
  suppliers: 'تأمین‌کنندگان',
  warehouses: 'انبارها',
  projects: 'پروژه‌ها',
  tasks: 'فعالیت‌ها',
  process_templates: 'الگوهای فرآیند',
  process_runs: 'اجرای فرآیندها',
  employees: 'پرسنل',
  leave_requests: 'درخواست مرخصی',
  reservations: 'رزروها',
  instagram_conversations: 'صندوق اینستاگرام',
  workflows: 'گردش‌کارها',
};

export const resolvePendingApprovalAgentKey = (item: any): AgentKey => {
  const raw = String(
    item?.agent_key
    || item?.proposed_payload?.agent_key
    || item?.proposed_payload?.primary_agent
    || 'lead_orchestrator',
  ).trim().toLowerCase() as AgentKey;
  return AI_AGENT_KEYS.includes(raw) ? raw : 'lead_orchestrator';
};

export type PendingApprovalReadableDetails = {
  titleFa: string;
  summaryFa: string;
  actionLabelFa: string;
  moduleLabelFa: string | null;
  detailLines: string[];
};

const cleanHumanText = (value: unknown): string => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!text || UUID_PATTERN_RE.test(text)) return '';
  return text;
};

export const formatPendingApprovalSummary = (
  item: any,
  getModuleTitle?: (moduleId: string) => string | null | undefined,
): PendingApprovalReadableDetails => {
  const payload = item?.proposed_payload && typeof item.proposed_payload === 'object'
    ? item.proposed_payload
    : {};
  const actionType = String(item?.action_type || payload?.action_type || '').trim();
  const actionLabelFa = ACTION_TYPE_LABELS_FA[actionType] || 'اقدام پیشنهادی هوش مصنوعی';
  const rawModuleId = String(item?.module_id || payload?.module_id || payload?.target_module || '').trim();
  const customModuleLabel = cleanHumanText(payload?.module_label || payload?.module_title);
  const lookedUpModuleLabel = rawModuleId ? cleanHumanText(getModuleTitle?.(rawModuleId)) : '';
  const moduleLabelFa = customModuleLabel
    || lookedUpModuleLabel
    || (rawModuleId ? (MODULE_LABELS_FA_FALLBACK[rawModuleId] || rawModuleId) : '')
    || null;

  const directSummary = cleanHumanText(
    payload?.summary_fa
    || payload?.title_fa
    || payload?.title
    || payload?.description_fa
    || payload?.description,
  );
  const replyText = cleanHumanText(payload?.reply || payload?.answer || payload?.message_text || payload?.text);
  const promptText = cleanHumanText(payload?.prompt || payload?.user_request || payload?.goal);

  const nestedRecord = (
    (payload?.payload && typeof payload.payload === 'object' ? payload.payload : null)
    || (payload?.record && typeof payload.record === 'object' ? payload.record : null)
    || (payload?.fields && typeof payload.fields === 'object' ? payload.fields : null)
    || (Array.isArray(payload?.records) && payload.records[0] && typeof payload.records[0] === 'object'
      ? (payload.records[0].fields && typeof payload.records[0].fields === 'object' ? payload.records[0].fields : payload.records[0])
      : null)
  );

  const detailLines: string[] = [];
  if (nestedRecord) {
    const preferredKeys = [
      ['name', 'نام'],
      ['title', 'عنوان'],
      ['full_name', 'نام کامل'],
      ['subject', 'موضوع'],
      ['company_name', 'نام شرکت'],
      ['business_name', 'نام کسب‌وکار'],
      ['status', 'وضعیت'],
      ['sell_price', 'قیمت فروش'],
      ['total_invoice_amount', 'جمع مبلغ'],
      ['mobile_1', 'تلفن همراه'],
      ['due_date', 'تاریخ سررسید'],
    ] as const;
    for (const [key, label] of preferredKeys) {
      const val = nestedRecord?.[key];
      const cleaned = cleanHumanText(val);
      if (cleaned) {
        detailLines.push(`${label}: ${cleaned}`);
      }
      if (detailLines.length >= 4) break;
    }
    if (detailLines.length === 0) {
      for (const [key, val] of Object.entries(nestedRecord)) {
        if (key === 'id' || key === 'org_id' || key.endsWith('_id')) continue;
        if (typeof val === 'object' && val !== null) continue;
        const cleaned = cleanHumanText(val);
        if (cleaned) detailLines.push(`${key}: ${cleaned}`);
        if (detailLines.length >= 3) break;
      }
    }
  }

  const countSuffix = Array.isArray(payload?.records) && payload.records.length > 1
    ? ` (${payload.records.length.toLocaleString('fa-IR')} مورد)`
    : '';
  const targetRecordTitle = cleanHumanText(
    payload?.record_title
    || payload?.target_title
    || nestedRecord?.name
    || nestedRecord?.title
    || nestedRecord?.full_name
    || nestedRecord?.subject,
  );

  const primarySummary =
    directSummary
    || replyText
    || (targetRecordTitle
      ? `${actionLabelFa}${moduleLabelFa ? ` در «${moduleLabelFa}»` : ''}: «${targetRecordTitle}»${countSuffix}`
      : '')
    || (detailLines.length > 0
      ? `${actionLabelFa}${moduleLabelFa ? ` (${moduleLabelFa})` : ''} — ${detailLines.slice(0, 2).join(' | ')}`
      : '')
    || (promptText ? `${actionLabelFa}: ${promptText.slice(0, 130)}` : '')
    || (moduleLabelFa ? `${actionLabelFa} در بخش «${moduleLabelFa}»${countSuffix}` : actionLabelFa);

  const titleFa = moduleLabelFa ? `${actionLabelFa} • ${moduleLabelFa}` : actionLabelFa;
  if (promptText && primarySummary !== promptText && !primarySummary.includes(promptText.slice(0, 40))) {
    detailLines.unshift(`درخواست: ${promptText.slice(0, 150)}`);
  }

  return {
    titleFa,
    summaryFa: primarySummary,
    actionLabelFa,
    moduleLabelFa,
    detailLines: detailLines.slice(0, 5),
  };
};

export const isAgentConversationKey = (value?: string | null): boolean =>
  String(value || '').trim().startsWith(AGENT_CONVERSATION_PREFIX);

export const extractAgentKeyFromValue = (value?: string | null): AgentKey | null => {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return null;
  const candidate = raw.startsWith(AGENT_CONVERSATION_PREFIX)
    ? raw.slice(AGENT_CONVERSATION_PREFIX.length).split(':')[0].trim()
    : raw;
  return getAgentDefinition(candidate)?.key || null;
};

export const extractAgentKeyFromRow = (row: any): AgentKey | null => {
  if (!row || typeof row !== 'object') return null;
  const payload = row?.payload && typeof row.payload === 'object' ? row.payload : {};
  const metadata = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const candidates = [
    metadata.agent_key,
    payload.agent_key,
    row.agent_key,
    row.counterparty_label,
    row.conversation_key,
    metadata.conversation_key,
    payload.conversation_key,
  ];
  for (const item of candidates) {
    const found = extractAgentKeyFromValue(item);
    if (found) return found;
  }
  if (
    isAgentConversationKey(row?.conversation_key)
    || isAgentConversationKey(metadata?.conversation_key)
    || isAgentConversationKey(payload?.conversation_key)
    || Boolean(metadata?.agent_key || payload?.agent_key)
  ) {
    return 'lead_orchestrator';
  }
  return null;
};

export const isAgentNoteRow = (row: any): boolean => {
  if (!row || typeof row !== 'object') return false;
  const payload = row?.payload && typeof row.payload === 'object' ? row.payload : {};
  const metadata = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const category = String(payload?.category || '').trim().toLowerCase();
  return (
    category === 'agent'
    || String(row?.kind || '').trim().toLowerCase() === 'agent'
    || isAgentConversationKey(row?.conversation_key)
    || isAgentConversationKey(metadata?.conversation_key)
    || isAgentConversationKey(payload?.conversation_key)
    || Boolean(String(metadata?.agent_key || payload?.agent_key || '').trim())
    || Boolean(String(payload?.waiting_approval_id || metadata?.waiting_approval_id || '').trim())
  );
};

export type ClientAgentAccessEvaluation = {
  agentKey: AgentKey;
  definition: AiAgentDefinition;
  orgEnabled: boolean;
  planAllowed: boolean;
  rbacAllowed: boolean;
  memberCanUse: boolean;
  canView: boolean;
  canChat: boolean;
  canToggle: boolean;
  canEdit: boolean;
  canUse: boolean;
  isHidden: boolean;
  staffBotEnabled: boolean;
};

export const isPlanFeatureAllowedClient = (
  features: Record<string, any> | null | undefined,
  key: string,
  options?: { missingReturnsFalse?: boolean },
): boolean => {
  if (!features || typeof features !== 'object') return true;
  if (!Object.prototype.hasOwnProperty.call(features, key)) {
    return options?.missingReturnsFalse ? false : true;
  }
  const raw = features[key];
  if (raw === true) return true;
  if (typeof raw === 'string') {
    const norm = raw.trim().toLowerCase();
    return norm === 'true' || norm === 'enabled' || norm === 'full' || norm === 'limited';
  }
  if (raw && typeof raw === 'object') return raw.enabled === true || raw.available === true;
  return false;
};

export const hasExplicitAiAgentPlanFlags = (
  features: Record<string, any> | null | undefined,
): boolean => Boolean(
  features
  && typeof features === 'object'
  && Object.keys(features).some((key) => key.startsWith(AI_AGENT_PLAN_FEATURE_PREFIX)),
);

export const isAgentPlanFlagAllowedClient = (
  features: Record<string, any> | null | undefined,
  agentKey: AgentKey,
): boolean => {
  if (!features || typeof features !== 'object') return true;
  const flagKey = getAiAgentPlanFeatureKey(agentKey);
  if (Object.prototype.hasOwnProperty.call(features, flagKey)) {
    return isPlanFeatureAllowedClient(features, flagKey, { missingReturnsFalse: true });
  }
  if (hasExplicitAiAgentPlanFlags(features)) return false;
  return true;
};

export const deriveLegacyEnabledAiAgentFeatureKeys = (
  enabledModules: Record<string, any> | string[] | null | undefined,
  enabledFeatures: Record<string, any> | string[] | null | undefined,
): string[] => {
  const modMap: Record<string, boolean> = Array.isArray(enabledModules)
    ? Object.fromEntries(enabledModules.map((id) => [String(id), true]))
    : (enabledModules && typeof enabledModules === 'object' ? enabledModules : {});
  const featMap: Record<string, any> = Array.isArray(enabledFeatures)
    ? Object.fromEntries(enabledFeatures.map((id) => [String(id), true]))
    : (enabledFeatures && typeof enabledFeatures === 'object' ? enabledFeatures : {});
  const hasModuleList = Object.keys(modMap).length > 0;
  const hasFeatureList = Object.keys(featMap).length > 0;

  return AI_AGENT_CATALOG
    .filter((def) => {
      const moduleOk = !hasModuleList || def.primaryModules.some((mod) => {
        const canonical = RETURN_INVOICE_PARENT_MODULES[mod] || mod;
        if (Object.prototype.hasOwnProperty.call(modMap, mod)) return modMap[mod] === true;
        if (Object.prototype.hasOwnProperty.call(modMap, canonical)) return modMap[canonical] === true;
        return false;
      });
      const requiredFeatures = Array.isArray(def.requiredPlanFeatures) ? def.requiredPlanFeatures : [];
      const featureAllowed = (feature: string) => isPlanFeatureAllowedClient(featMap, feature, { missingReturnsFalse: hasFeatureList });
      const featuresOk = requiredFeatures.every(featureAllowed)
        && (!def.requiredAnyPlanFeatures?.length || def.requiredAnyPlanFeatures.some(featureAllowed));
      return moduleOk && featuresOk;
    })
    .map((def) => getAiAgentPlanFeatureKey(def.key));
};

export const resolveClientAgentAccess = (params: {
  permissions?: Record<string, any> | null;
  enabledModules?: Record<string, boolean> | null;
  planFeatures?: Record<string, any> | null;
  agentConfigs?: Array<{ agent_key: string; is_enabled?: boolean }>;
  memberPermissions?: Array<{
    agent_key: string;
    subject_type: 'user' | 'role';
    subject_id: string;
    can_use?: boolean;
    staff_bot_enabled?: boolean;
  }>;
  userId?: string | null;
  roleId?: string | null;
  isOrgAdmin?: boolean;
  softwareRole?: string | null;
}): Record<AgentKey, ClientAgentAccessEvaluation> => {
  const userId = String(params.userId || '').trim();
  const roleId = String(params.roleId || '').trim();
  const configsByKey = new Map((params.agentConfigs || []).map((c) => [String(c?.agent_key || ''), c]));
  const perms = params.memberPermissions || [];
  const aiPerm = (params.permissions && typeof params.permissions === 'object' ? params.permissions.__ai_agents : null) || {};
  const aiFields = aiPerm?.fields && typeof aiPerm.fields === 'object' ? aiPerm.fields : {};
  const sectionView = !params.permissions || aiPerm?.view !== false;
  const sectionEdit = aiPerm?.edit === true;
  const isOrgAdmin = params.isOrgAdmin ?? hasAiSettingsAdminPermission(params.permissions);

  const findMemberPerm = (key: string) => {
    const matching = perms.filter((row) => String(row?.agent_key || '') === key);
    if (userId) {
      const userRow = matching.find((row) => row.subject_type === 'user' && String(row.subject_id || '') === userId);
      if (userRow) return userRow;
    }
    if (roleId) {
      const roleRow = matching.find((row) => row.subject_type === 'role' && String(row.subject_id || '') === roleId);
      if (roleRow) return roleRow;
    }
    return null;
  };

  const staffBotGlobal = findMemberPerm('__staff_bot');
  const hasFeatureMapKeys = Boolean(params.planFeatures && typeof params.planFeatures === 'object' && Object.keys(params.planFeatures).length > 0);
  const staffBotPlanAllowed = isPlanFeatureAllowedClient(params.planFeatures, 'ai_staff_bot', {
    missingReturnsFalse: hasFeatureMapKeys,
  });
  const out = {} as Record<AgentKey, ClientAgentAccessEvaluation>;

  for (const def of AI_AGENT_CATALOG) {
    const cfg = configsByKey.get(def.key);
    const orgEnabled = cfg ? cfg.is_enabled !== false : true;
    const permRow = findMemberPerm(def.key);

    const enabledMap = params.enabledModules;
    const isPlanModEnabled = (mod: string) => {
      if (!enabledMap || typeof enabledMap !== 'object') return true;
      const canonical = RETURN_INVOICE_PARENT_MODULES[mod] || mod;
      if (Object.prototype.hasOwnProperty.call(enabledMap, mod)) return enabledMap[mod] !== false;
      if (Object.prototype.hasOwnProperty.call(enabledMap, canonical)) return enabledMap[canonical] !== false;
      return true;
    };

    const planModulesAvailable = def.primaryModules.filter((m) => isPlanModEnabled(m)).length > 0;
    const requiredFeatures = Array.isArray(def.requiredPlanFeatures) ? def.requiredPlanFeatures : [];
    const featureAllowed = (feature: string) =>
      isPlanFeatureAllowedClient(params.planFeatures, feature, { missingReturnsFalse: hasFeatureMapKeys });
    const agentFlagAllowed = isAgentPlanFlagAllowedClient(params.planFeatures, def.key);
    const planAllowed = agentFlagAllowed
      && planModulesAvailable
      && requiredFeatures.every(featureAllowed)
      && (!def.requiredAnyPlanFeatures?.length || def.requiredAnyPlanFeatures.some(featureAllowed));

    const hasUsableRbac = def.key === 'lead_orchestrator'
      ? true
      : def.primaryModules.some((moduleId) => isPlanModEnabled(moduleId) && canViewAiAgentModule({
        permissions: params.permissions, moduleId, parentModuleId: RETURN_INVOICE_PARENT_MODULES[moduleId],
        softwareRole: params.softwareRole, isOrgAdmin,
      }));
    const roleAgentViewAllowed = sectionView && aiFields[`${def.key}.view`] !== false;
    const rbacAllowed = roleAgentViewAllowed && hasUsableRbac;
    const memberCanUse = permRow ? permRow.can_use !== false : true;

    const baseRoleCanToggle = aiFields[`${def.key}.toggle`] ?? (isOrgAdmin || sectionEdit);
    const baseRoleCanEdit = aiFields[`${def.key}.edit`] ?? (isOrgAdmin || sectionEdit);
    const baseRoleCanChat = !params.permissions
      ? true
      : aiFields[`${def.key}.chat`] !== false;

    const eligibleActor = planAllowed && rbacAllowed && memberCanUse;
    const canToggle = eligibleActor && baseRoleCanToggle === true;
    const canEdit = eligibleActor && baseRoleCanEdit === true;
    const canView = eligibleActor && (orgEnabled || canToggle || canEdit);
    const canChat = canView && orgEnabled && baseRoleCanChat;
    const canUse = canView && canChat;
    const roleStaffBotAllowed = !params.permissions
      ? false
      : (isOrgAdmin
        ? aiFields.__staff_bot !== false
        : (sectionEdit || aiFields.__staff_bot === true));
    const staffBotEnabled = staffBotPlanAllowed && canChat && (
      permRow?.staff_bot_enabled === true
      || (permRow == null && (staffBotGlobal?.staff_bot_enabled === true || roleStaffBotAllowed))
    );

    out[def.key] = {
      agentKey: def.key,
      definition: def,
      orgEnabled,
      planAllowed,
      rbacAllowed,
      memberCanUse,
      canView,
      canChat,
      canToggle,
      canEdit,
      canUse,
      isHidden: !canView,
      staffBotEnabled,
    };
  }

  return out;
};

export const buildAgentAccessMapFromOverviewAgents = (
  rows: Array<Record<string, any>> | null | undefined,
): Record<AgentKey, ClientAgentAccessEvaluation> => {
  const byKey = new Map<string, Record<string, any>>();
  for (const row of Array.isArray(rows) ? rows : []) {
    const key = String(row?.key || '').trim();
    if (key) byKey.set(key, row);
  }
  const out = {} as Record<AgentKey, ClientAgentAccessEvaluation>;
  for (const def of AI_AGENT_CATALOG) {
    const row = byKey.get(def.key);
    if (!row) {
      out[def.key] = {
        agentKey: def.key,
        definition: def,
        orgEnabled: false,
        planAllowed: false,
        rbacAllowed: false,
        memberCanUse: false,
        canView: false,
        canChat: false,
        canToggle: false,
        canEdit: false,
        canUse: false,
        isHidden: true,
        staffBotEnabled: false,
      };
      continue;
    }
    const orgEnabled = row.orgEnabled !== false && row.isEnabled !== false;
    const planAllowed = row.planAllowed !== false;
    const rbacAllowed = row.rbacAllowed !== false;
    const memberCanUse = row.memberCanUse !== false;
    const canView = (row.canView ?? row.canUse) !== false;
    const canChat = canView && orgEnabled && planAllowed && (row.canChat ?? row.canUse) !== false;
    const canToggle = canView && Boolean(row.canToggle);
    const canEdit = canView && Boolean(row.canEdit);
    out[def.key] = {
      agentKey: def.key,
      definition: def,
      orgEnabled,
      planAllowed,
      rbacAllowed,
      memberCanUse,
      canView,
      canChat,
      canToggle,
      canEdit,
      canUse: canView && canChat,
      isHidden: !canView,
      staffBotEnabled: Boolean(row.staffBotEnabled),
    };
  }
  return out;
};
