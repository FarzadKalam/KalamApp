import {
  getAgentDefinition,
  getAgentTitleFa,
  normalizeSelectedAgents,
  type AgentKey,
} from './ai-agent-catalog.ts';
import { sanitizeAgentSkillSettings } from './ai-skill-catalog.ts';
import type { CentralAiGrounding } from './ai-grounding.ts';
import { isCalendarPlanningRequest } from './ai-content-calendar.ts';

export const heuristicSelectAgentsAndCapabilities = (params: {
  message: string;
  explicitAgents?: unknown;
  explicitCapabilities?: unknown;
  pageContext?: any;
  allowedAgents?: AgentKey[];
}): {
  agents: AgentKey[];
  capabilities: string[];
  reasonFa: string;
} => {
  const text = String(params.message || '')
    .trim()
    .toLowerCase()
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک');
  const explicitAgents = normalizeSelectedAgents(params.explicitAgents);
  const explicitCaps = Array.isArray(params.explicitCapabilities)
    ? Array.from(new Set(params.explicitCapabilities.map((c) => String(c || '').trim()).filter(Boolean)))
    : [];

  const detectedAgents = new Set<AgentKey>(explicitAgents);
  const detectedCaps = new Set<string>(explicitCaps);

  const moduleId = String(params.pageContext?.moduleId || '').trim();

  const hrHiringIntent = /(?:استخدام|مصاحبه|متقاضی\s*(?:استخدام|شغل|کار|مصاحبه)|متقاضیان\s*استخدام|آنبوردینگ|شرح[‌ ]?شغل)/i.test(text);
  const processTemplateEditIntent = /(?:الگو(?:ی|های)?\s*فرآ?یند|مراحل\s*الگو|فیلد(?:های)?\s*اختصاصی\s*الگو|process_template)/i.test(text);
  const workflowTriggerRule = /(?:گردش[‌ ]?کار|اتوماسیون|تریگر|(?:هر\s*وقت|وقتی)\s+(?:رکورد|فاکتور|لید|مشتری|فعالیت|پروژه|محصول)[^.!؟،؛]{0,80}(?:خودکار|پیامک|یادداشت|ایمیل|واتساپ|قفل|تغییر\s*بده))/i.test(text);
  const reportIntent = /(?:گزارش[‌ ]?ساز|گزارش(?=\s|$|[.،؟!])|نمودار|جدول\s*گزارش|آمار(?=\s|$|[.،؟!])|تحلیل(?=\s|$|[.،؟!])|چقدر\s+(?:فروش|درآمد|بدهی|طلب|مانده|هزینه)|طلبکاریم|بدهکاریم|مانده[‌ ]?دار|جمع\s+(?:فروش|فاکتور|مانده|بدهی|دریافتی|پرداختی)|به\s+تفکیک)/i.test(text);

  const calendarRequest = moduleId === 'content_calendars' && isCalendarPlanningRequest(text);
  const textWithoutOrgStory = text.replace(/استوری\s*سازمانی/gi, ' ');
  const explicitInstagramOps = /(?:دایرکت\s*اینستا|پاسخ\s*(?:به\s*)?کامنت|کامنت\s*(?:اینستا|پست|ریلز|مشتری)|پاسخ\s*خودکار|ویترین|تقویم\s*محتوا|بانک\s*ایده|سوژه(?:‌|\s*)?(?:های)?\s*محتوا|ایده(?:‌|\s*)?(?:های)?\s*محتوا|boxapi)/i.test(textWithoutOrgStory);
  const generalInstagramMatch = /(?:(?<![آ-ی])اینستاگرام(?![آ-ی])|(?<![آ-ی])اینستا(?![آ-ی])|(?<![آ-ی])استوری(?![آ-ی])|(?<![آ-ی])ریلز?(?![آ-ی])|دایرکت\s*اینستا|پاسخ\s*(?:به\s*)?کامنت|کامنت\s*(?:اینستا|پست|ریلز|مشتری)|ویترین|boxapi)/i.test(textWithoutOrgStory);
  if (moduleId === 'content_calendars' || moduleId === 'content_calendar_ideas' || moduleId === 'instagram_conversations'
    || explicitInstagramOps
    || (!hrHiringIntent && generalInstagramMatch)) {
    detectedAgents.add('instagrammer');
    if (/(بساز|ساخت|ثبت|اضافه|ایجاد|زمان[‌ ]?بندی|ارسال\s*به\s*تقویم|قانون|شرط|ویترین|کارت|پاسخ\s*خودکار)/i.test(textWithoutOrgStory)) detectedCaps.add('record_creation');
  }

  const textForSales = text
    .replace(/(?:صفحه|صفحات|پیج(?:‌| )?های?|پاسخگویی|پشتیبانی)\s*مشتری(?:ان)?/gi, ' ')
    .replace(/(?:کارشناس|مدیر|مسئول|ادمین|استخدام|مصاحبه|شرح[‌ ]?شغل|سؤال(?:ات)?|سوال(?:ات)?)\s+(?:مربوط\s*به\s*)?فروش/gi, ' ')
    .replace(/تسویه\s*(?:حساب\s*)?(?:کارمند|پرسنل|همکار|ت[أا]مین)/gi, ' ')
    .replace(/(?:برگشت\s*از\s*خرید|فاکتور\s*خرید)/gi, ' ');
  const hasExplicitSalesTerms = /(?:(?<![آ-ی])(?:کمپین|پیش[‌ ]?فاکتور|فاکتور\s*فروش|فروش|لید(?:های|ها|ی)?|سرنخ(?:ها|های)?|مشتری(?:ان|ها|های)?|تخفیف|تسویه|رسید\s*پرداخت|برگشت\s*از\s*فروش)(?![آ-ی]))/i.test(textForSales);
  const isPurePurchasePrompt = /(?:فاکتور\s*خرید|ت[أا]مین[‌ ]?کننده|برگشت\s*از\s*خرید)/i.test(text) && !hasExplicitSalesTerms;
  const hasGeneralInvoiceTerm = /(?<![آ-ی])فاکتور(?![آ-ی])/i.test(textForSales);
  if (['invoices', 'customers', 'marketing_leads', 'sales_return_invoices', 'price_lists', 'product_bundles', 'advertising_campaigns', 'advertising_campaign_tools', 'advertising_campaign_responses'].includes(moduleId)
    || (!isPurePurchasePrompt && (hasExplicitSalesTerms || hasGeneralInvoiceTerm))) {
    detectedAgents.add('sales_leads');
    if (/(بزن|بساز|ایجاد|تسویه|صدور|ثبت|برگشت)/i.test(textForSales)) detectedCaps.add('record_creation');
  }

  const textForPurchase = text
    .replace(/(?:خرید\s*مشتری|سابقه\s*خرید|تعداد\s*خرید|سبد\s*خرید|قدرت\s*خرید)/gi, ' ');
  if (['purchase_invoices', 'suppliers', 'purchase_return_invoices', 'warehouses'].includes(moduleId)
    || /(?:(?<![آ-ی])خرید(?![آ-ی])|ت[أا]مین[‌ ]?کننده|ت[أا]مین\s*(?:کالا|مواد|قطعه|موجودی)|زنجیره\s*ت[أا]مین|موجودی\s*انبار|کسری\s*کالا|برگشت\s*از\s*خرید)/i.test(textForPurchase)) {
    detectedAgents.add('purchase_supply');
    if (/(بساز|ثبت|ایجاد|سفارش)/i.test(textForPurchase)) detectedCaps.add('record_creation');
  }

  const textForHr = text
    .replace(/م[أا]موریت\s*(?:سازمان|شرکت|برند|تیم)/gi, ' ')
    .replace(/متقاضی\s*(?:خرید|همکاری\s*تجاری)/gi, ' ');
  if (['employees', 'recruitment_applicants', 'leave_requests', 'overtime_requests', 'mission_requests', 'job_descriptions'].includes(moduleId)
    || /(?:منابع\s*انسانی|آنبوردینگ|استخدام|مصاحبه|(?<![آ-ی])متقاضی(?:ان)?(?![آ-ی])|(?<![آ-ی])کارمند(?:ان)?(?![آ-ی])|(?<![آ-ی])همکاران(?![آ-ی])|(?:درخواست|وظایف|حضور|مرخصی|ساعت\s*کاری)\s*همکار|(?<![آ-ی])مرخصی(?![آ-ی])|اضافه[‌ ]?کار|(?<![آ-ی])م[أا]موریت(?![آ-ی])|شرح[‌ ]?شغل|قوانین\s*اداری)/i.test(textForHr)) {
    detectedAgents.add('hr_manager');
    if (/(بساز|ثبت|ایجاد|معرفی)/i.test(textForHr)) detectedCaps.add('record_creation');
  }

  if (['reservations', 'reservation_resources'].includes(moduleId)
    || /(?:(?<![آ-ی])(?:رزرو(?:ها|های|ی)?|رزرواسیون|نوبت[‌ ]?دهی|سانس(?:ها|های)?|تایم\s*خالی)(?![آ-ی])|(?:گرفتن|ثبت|تغییر|لغو|مدیریت)\s*نوبت|نوبت\s*(?:مشاوره|ویزیت|مشتری|خالی)|بیعانه\s*(?:رزرو|نوبت)|رزرو\s*(?:اتاق|سالن)|بافر\s*(?:آماده[‌ ]?سازی|نظافت|رزرو|نوبت))/i.test(text)) {
    detectedAgents.add('reservation');
    if (/(رزرو\s*کن|ثبت|ایجاد|لغو|تغییر)/i.test(text)) detectedCaps.add('record_creation');
  }

  const textForProcess = text
    .replace(/(?:حوزه|زمینه|گزارش|آمار|سابقه|تاریخچه)\s*فعالیت|فعالیت\s*(?:مشتری|تجاری|سازمان|بازار|صفحه|پیج)/gi, ' ');
  if (['projects', 'tasks', 'process_templates', 'process_runs', 'workflows'].includes(moduleId)
    || workflowTriggerRule
    || processTemplateEditIntent
    || /(?:(?<![آ-ی])پروژه(?:ها|های)?(?![آ-ی])|(?<![آ-ی])فرآ?یند(?:ها|های)?(?![آ-ی])|الگو(?:ی|های)?\s*(?:فرآ?یند|اجرا|کار|پروژه)|مرحله[‌ ]?(?:ها|های)?\s*(?:فرآ?یند|پروژه|الگو|اجرا)|(?<![آ-ی])فعالیت(?:ها|های)?(?![آ-ی])|(?<![آ-ی])ت[ا]?سک(?:ها|های)?(?![آ-ی])|ارجاع\s*(?:کار|فعالیت|تسک|فرآیند|فرایند|پروژه))/i.test(textForProcess)) {
    detectedAgents.add('project_process');
    if (!workflowTriggerRule && !processTemplateEditIntent && /(بساز|ایجاد|تعریف|شروع|مرحله|اجرا)/i.test(textForProcess)) {
      if (/(فرآ?یند|مرحله[‌ ]?(?:ها|های)?\s*(?:فرآ?یند|پروژه|الگو|اجرا)|الگو(?:ی|های)?\s*(?:فرآ?یند|اجرا|کار|پروژه))/i.test(textForProcess)) detectedCaps.add('process_operation');
      if (/(پروژه|فعالیت|تسک|الگو(?:ی|های)?\s*(?:فرآ?یند|اجرا|کار|پروژه))/i.test(textForProcess)) detectedCaps.add('record_creation');
    }
  }

  if (reportIntent && explicitAgents.length === 0) {
    detectedAgents.add('lead_orchestrator');
    if (!explicitCaps.includes('record_creation')) detectedCaps.delete('record_creation');
  }

  if (!workflowTriggerRule && !reportIntent
    && /(?:پاسخگویی\s*مشتری|پاسخ\s*(?:به\s*)?مشتری|مشتری\s*پیام|پیام\s*مشتری|پشتیبانی\s*مشتری|(?:بات|ربات)\s*(?:مشتری|تلگرام|بله|روبیکا)|(?:ارسال\s*)?(?:پیام|پاسخ)\s*(?:در|به|از)\s*(?:تلگرام|بله|روبیکا|واتساپ)|(?:پیام[‌ ]?رسان|بات|ربات|گروه|کانال|پی[‌ ]?وی)\s*بله|بله\s*(?:بات|ربات|پیام[‌ ]?رسان)|تماس\s*مشتری|پیگیری\s*از\s*مسئول)/i.test(text)) {
    detectedAgents.add('customer_response');
    detectedCaps.add('customer_reply_suggestion');
  }

  if (/(?:راهنمای\s*(?:نرم[‌ ]?افزار|سامانه|سیستم|تازه[‌ ]?سیستم|کلام[‌ ]?اپ|کاربری)|آموزش\s*(?:نرم[‌ ]?افزار|سامانه|سیستم|تازه[‌ ]?سیستم|کلام[‌ ]?اپ|کار\s*با)|ویدیو(?:ی)?\s*آموزش|فیلم\s*آموزش|(?:از\s*)?کجا\s*(?:تنظیم|فعال|تغییر|پیدا)|نحوه[‌ ]?ی?\s*(?:کار\s*با\s*(?:سامانه|سیستم|ماژول|بخش)|تنظیم)|(?:چطور|چگونه)\s*(?:در\s*(?:سامانه|سیستم|تازه[‌ ]?سیستم|کلام[‌ ]?اپ)|تنظیم\s*کنم|فعال\s*کنم|دسترسی\s*بدم)|طریقه\s*(?:تنظیم|فعال[‌ ]?سازی|کار\s*با\s*(?:سامانه|سیستم)))/i.test(text)) {
    detectedAgents.add('system_guide');
  }

  if (!processTemplateEditIntent && /(الگوی\s*فرآیند|فرآیند\s*کامل|پروژه\s*از\s*روی\s*الگو)/i.test(text)) {
    detectedCaps.add('process_operation');
    detectedCaps.add('record_creation');
  }
  if (calendarRequest) {
    detectedCaps.add('process_operation');
    if (!explicitCaps.includes('record_creation')) detectedCaps.delete('record_creation');
  }

  // An explicitly addressed specialist owns the request. Channel names in a
  // receipt, screenshot or lead source are evidence, not delegation requests.
  if (explicitAgents.length > 0) {
    detectedAgents.clear();
    explicitAgents.forEach((agent) => detectedAgents.add(agent));
  }
  if (detectedCaps.has('pricing_adjustment') && !detectedCaps.has('free_chat')) {
    detectedAgents.clear();
    detectedAgents.add('purchase_supply');
    if (explicitAgents.includes('lead_orchestrator')) detectedAgents.add('lead_orchestrator');
  }
  if (detectedAgents.size === 0 || (explicitAgents.length === 0 && detectedAgents.size > 1)) {
    detectedAgents.add('lead_orchestrator');
  }

  let agents = Array.from(detectedAgents);
  if (processTemplateEditIntent && explicitAgents.length === 0 && agents.includes('project_process')) {
    agents = ['project_process', ...agents.filter((a) => a !== 'project_process')];
  } else if (reportIntent && explicitAgents.length === 0 && agents.includes('lead_orchestrator')) {
    agents = ['lead_orchestrator', ...agents.filter((a) => a !== 'lead_orchestrator')];
  } else if (hrHiringIntent && explicitAgents.length === 0 && agents.includes('hr_manager')) {
    agents = ['hr_manager', ...agents.filter((a) => a !== 'hr_manager')];
  }
  if (Array.isArray(params.allowedAgents) && params.allowedAgents.length > 0) {
    const allowedSet = new Set(params.allowedAgents);
    const filtered = agents.filter((a) => allowedSet.has(a));
    // Preserve a blocked pricing owner for the common access guard to reject;
    // substituting an unrelated permitted agent would change responsibility.
    agents = detectedCaps.has('pricing_adjustment')
      ? agents.filter(agent => agent === 'purchase_supply' || allowedSet.has(agent))
      : filtered.length ? filtered : [params.allowedAgents[0]];
  }

  return {
    agents,
    capabilities: Array.from(detectedCaps),
    reasonFa: `تشخیص هوشمند برای ${agents.map((a) => getAgentTitleFa(a)).join('، ')}`,
  };
};

export const generateCallbackToken = (): string => {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
};

export const createWaitingApprovalRun = async (params: {
  supabaseUrl: string;
  serviceRoleKey: string;
  orgId: string;
  userId?: string | null;
  threadId?: string | null;
  agentKey: AgentKey;
  selectedAgents?: AgentKey[];
  channel: string;
  summaryFa: string;
  actionType: string;
  actionPayload: Record<string, any>;
  moduleId?: string | null;
  recordId?: string | null;
  approvalScope?: 'interactive_chat' | 'autonomous_action';
  sourceType?: 'chat' | 'staff_bot' | 'background_agent' | 'workflow_automation' | 'agent_task';
  approverUserIds?: string[];
  approverRoleIds?: string[];
  expiresAt?: string | null;
  executionPolicy?: 'interactive_chat' | 'staff_bot_chat' | 'workflow_automation' | 'background_agent';
  triggerType?: string;
}): Promise<{
  runId: string | null;
  actionLogId: string | null;
  callbackToken: string;
}> => {
  const headers = {
    apikey: params.serviceRoleKey,
    Authorization: `Bearer ${params.serviceRoleKey}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation',
  };
  const baseUrl = params.supabaseUrl.replace(/\/+$/, '');
  const callbackToken = generateCallbackToken();
  const resolvedScope = params.approvalScope
    || (params.channel === 'background' || params.channel === 'workflow' ? 'autonomous_action' : 'interactive_chat');
  const resolvedSourceType = params.sourceType
    || (params.channel === 'background'
      ? 'background_agent'
      : params.channel === 'workflow'
        ? 'workflow_automation'
        : params.channel === 'staff_bot'
          ? 'staff_bot'
          : 'chat');
  const resolvedPolicy = params.executionPolicy
    || (params.channel === 'background'
      ? 'background_agent'
      : params.channel === 'workflow'
        ? 'workflow_automation'
        : params.channel === 'staff_bot'
          ? 'staff_bot_chat'
          : 'interactive_chat');
  const approverUserIds = Array.isArray(params.approverUserIds)
    ? Array.from(new Set(params.approverUserIds.map((id) => String(id || '').trim()).filter(Boolean)))
    : [];
  const approverRoleIds = Array.isArray(params.approverRoleIds)
    ? Array.from(new Set(params.approverRoleIds.map((id) => String(id || '').trim()).filter(Boolean)))
    : [];

  const runRes = await fetch(`${baseUrl}/rest/v1/ai_agent_runs`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      org_id: params.orgId,
      thread_id: params.threadId || null,
      initiated_by: params.userId || null,
      execution_policy: resolvedPolicy,
      status: 'waiting_approval',
      confidence: 'high',
      risk: 'medium',
      agent_key: params.agentKey,
      selected_agents: params.selectedAgents?.length ? params.selectedAgents : [params.agentKey],
      trigger_type: params.triggerType || (resolvedScope === 'autonomous_action' ? 'background_cron' : 'interactive'),
      channel: params.channel,
      source_metadata: {
        summary_fa: params.summaryFa,
        action_type: params.actionType,
        approval_scope: resolvedScope,
        source_type: resolvedSourceType,
      },
      waiting_approval_payload: {
        action_type: params.actionType,
        module_id: params.moduleId || null,
        record_id: params.recordId || null,
        payload: params.actionPayload,
        summary_fa: params.summaryFa,
      },
    }),
  });
  const runData = await runRes.json().catch(() => null);
  const runId = Array.isArray(runData) ? runData[0]?.id || null : runData?.id || null;

  const logRes = await fetch(`${baseUrl}/rest/v1/ai_action_logs`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      org_id: params.orgId,
      thread_id: params.threadId || null,
      created_by: params.userId || null,
      action_type: params.actionType,
      module_id: params.moduleId || null,
      record_id: params.recordId || null,
      status: 'proposed',
      approval_status: 'pending',
      approval_scope: resolvedScope,
      source_type: resolvedSourceType,
      approver_user_ids: approverUserIds,
      approver_role_ids: approverRoleIds,
      expires_at: params.expiresAt || null,
      callback_token: callbackToken,
      channel: params.channel,
      agent_key: params.agentKey,
      proposed_payload: {
        ...params.actionPayload,
        summary_fa: params.summaryFa,
        source_type: resolvedSourceType,
        ...(runId ? { agent_run_id: runId } : {}),
      },
      result_payload: runId ? { agent_run_id: runId } : {},
    }),
  });
  const logData = await logRes.json().catch(() => null);
  const actionLogId = Array.isArray(logData) ? logData[0]?.id || null : logData?.id || null;

  return { runId, actionLogId, callbackToken };
};

export const compileOnboardingQaPolicy = (params: {
  agentKey: AgentKey;
  existingPolicy?: Record<string, any> | null;
  answers: Record<string, any>;
}): {
  policyJson: Record<string, any>;
  summaryFa: string;
} => {
  const nextPolicy: Record<string, any> = {
    ...(params.existingPolicy && typeof params.existingPolicy === 'object' ? params.existingPolicy : {}),
  };

  const answers = params.answers && typeof params.answers === 'object' ? params.answers : {};
  const setOrClearText = (key: string, maxLen = 12000) => {
    if (!(key in answers)) return;
    const trimmed = String(answers[key] ?? '').trim().slice(0, maxLen);
    if (trimmed) nextPolicy[key] = trimmed;
    else delete nextPolicy[key];
  };

  setOrClearText('custom_instructions', 12000);
  setOrClearText('custom_tone_notes', 2000);
  if ('custom_instructions' in answers) {
    delete nextPolicy.org_custom_notes;
  }

  if (Array.isArray(answers.skill_settings)) {
    const sanitized = sanitizeAgentSkillSettings(params.agentKey, answers.skill_settings);
    if (sanitized.length) nextPolicy.skill_settings = sanitized;
    else delete nextPolicy.skill_settings;
  }

  if (params.agentKey === 'instagrammer') {
    setOrClearText('product_seo_guidelines', 4000);
  }

  if (params.agentKey === 'customer_response') {
    for (const channelKey of [
      'bot_private_instructions',
      'bot_group_instructions',
      'instagram_direct_instructions',
      'website_chat_instructions',
      'voice_instructions',
    ]) {
      setOrClearText(channelKey, 12000);
    }
  }

  nextPolicy.onboarding_updated_at = new Date().toISOString();

  return {
    policyJson: nextPolicy,
    summaryFa: `دستورات و تنظیمات ${getAgentTitleFa(params.agentKey)} ذخیره شد.`,
  };
};

export const buildAgentsOverviewForActor = (grounding: CentralAiGrounding) => {
  return Object.values(grounding.agentStates || {}).map((state) => ({
    key: state.agentKey,
    titleFa: state.agentKey === 'lead_orchestrator' ? grounding.actorWorkIdentity?.assistantTitle || state.definition.titleFa : state.definition.titleFa,
    shortTitleFa: state.agentKey === 'lead_orchestrator' ? grounding.actorWorkIdentity?.assistantTitle || state.definition.titleFa : state.definition.shortTitleFa,
    subtitleFa: state.definition.subtitleFa,
    descriptionFa: state.definition.descriptionFa,
    badgeColor: state.definition.badgeColor,
    iconKey: state.definition.iconKey,
    orgEnabled: state.orgEnabled,
    canView: state.canView,
    canChat: state.canChat,
    canToggle: state.canToggle,
    canEdit: state.canEdit,
    canUse: state.canUse,
    planAllowed: state.planAllowed,
    rbacAllowed: state.rbacAllowed,
    memberCanUse: state.memberCanUse,
    staffBotEnabled: state.staffBotEnabled,
    autonomyMode: state.autonomyMode,
    toneStyle: state.toneStyle,
    supportsBackground: state.definition.supportsBackground,
    backgroundEnabled: state.config?.background_config?.enabled === true,
    backgroundLastRunAt: state.config?.background_last_run_at || null,
    backgroundLastStatus: state.config?.background_last_status || null,
    backgroundLastSummary: state.config?.background_last_summary || null,
    backgroundLastError: state.config?.background_last_error || null,
    onboardingCompleted: Boolean(state.config?.onboarding_completed_at),
    missingModules: state.missingModules,
    primaryModules: state.definition.primaryModules,
    defaultCapabilities: state.definition.defaultCapabilities,
  }));
};
