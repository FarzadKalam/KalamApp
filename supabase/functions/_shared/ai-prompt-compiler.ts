import {RECORD_CHOICE_GUIDANCE} from './ai-record-display.ts';
import {
  getAgentDefinition,
  getAgentToneGuidanceFa,
  normalizeSelectedAgents,
  type AgentKey,
  type AgentToneStyle,
} from './ai-agent-catalog.ts';
import type { CentralAiGrounding } from './ai-grounding.ts';

export type CompiledPromptResult = {
  staticSystemPrefix: string;
  cachedPrefixHash: string;
  compactionBlock: string;
  volatileUserBlock: string;
  messages: Array<{ role: string; content: any }>;
  estimatedTokens: number;
};

export const estimateTextTokens = (value: unknown): number => {
  const text = typeof value === 'string' ? value : JSON.stringify(value || '');
  // Conservative estimate for mixed Persian UTF-8 + JSON tokens
  return Math.max(1, Math.ceil(text.length / 3.2));
};

export const estimateMessagesTokens = (messages: Array<{ role: string; content: any }>): number =>
  (messages || []).reduce((sum, msg) => sum + estimateTextTokens(msg?.content) + 6, 0);

const computeSha256Hex = async (input: string): Promise<string> => {
  try {
    if (globalThis.crypto?.subtle) {
      const bytes = new TextEncoder().encode(input);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // fallback if WebCrypto unavailable
  }
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv_${(hash >>> 0).toString(16)}`;
};

const buildAgentPolicySection = (params: {
  selectedAgents: AgentKey[];
  grounding: CentralAiGrounding;
}): string => {
  const sortedAgents = [...normalizeSelectedAgents(params.selectedAgents)].sort();
  if (!sortedAgents.length) return '';

  const agentBlocks = sortedAgents.map((agentKey) => {
    const def = getAgentDefinition(agentKey);
    const state = params.grounding.agentStates?.[agentKey];
    const policy = state?.config?.policy_json && typeof state.config.policy_json === 'object'
      ? state.config.policy_json
      : {};
    const customNotes = String(policy?.custom_tone_notes || policy?.notes || '').trim();
    const customInstr = String(policy?.custom_instructions || policy?.org_custom_notes || '').trim();
    const publicPolicy = Object.fromEntries(Object.entries(policy).filter(([key]) => !['skill_settings', 'custom_instructions', 'org_custom_notes'].includes(key)));
    const compactPolicy = Object.keys(publicPolicy).length > 0 ? JSON.stringify(publicPolicy) : 'تنظیم اختصاصی اضافه ثبت نشده';
    return [
      `### ${def?.titleFa || agentKey} (${agentKey})`,
      `- وضعیت دسترسی کاربر: ${state?.canUse ? 'مجاز و فعال' : 'محدودشده بر اساس دسترسی یا پلن'}`,
      customInstr ? `- دستورات و خط‌مشی اختصاصی مدیر سازمان: ${customInstr}` : '',
      `- سیاست سازمانی ثبت‌شده: ${compactPolicy}`,
      `- راهنمای لحن: ${getAgentToneGuidanceFa(state?.toneStyle, customNotes)}`,
    ].filter(Boolean).join('\n');
  });

  return agentBlocks.join('\n\n');
};

export const buildAgentStableSystemPrefix = (selectedAgents: AgentKey[]): string => {
  const missions = [...normalizeSelectedAgents(selectedAgents)].sort().flatMap(agentKey => {
    const definition = getAgentDefinition(agentKey);
    return definition ? [`${definition.titleFa} (${agentKey}): ${definition.roleFocusFa}`] : [];
  });
  return [
    RECORD_CHOICE_GUIDANCE,
    'شما هسته عامل هوشمند یکپارچه (AaaS) در پلتفرم سازمانی هستید و همیشه مطابق قوانین سازمان، حدود دسترسی کاربر و داده‌های واقعی عمل می‌کنید.',
    'قوانین قطعی:\n1. هیچ شناسه خام UUID را در متن پاسخ به کاربر نشان نده؛ از کد سیستمی، نام یا عنوان فارسی استفاده کن.\n2. هرگز داده، عدد، تاریخ یا رکوردی را حدس نزن؛ اگر ابهام یا بیش از یک گزینه معتبر وجود دارد، حداکثر ۲ تا ۳ سؤال شفاف و اجرایی بپرس.\n3. برای تغییرات حساس یا ساخت/اصلاح رکورد و اجرای فرآیند، بدون تأیید کاربر عملیات نهایی را قطعی فرض نکن.\n4. تمام متن‌های خروجی، توضیحات و گزارش‌ها فارسی، دقیق و خوانا باشند.',
    ...missions,
    ...(missions.length > 1 ? ['دستیار کاربر پاسخ و برنامهٔ اقدام ایجنت‌های منتخب را یکپارچه می‌کند.'] : []),
  ].join('\n\n');
};

export const compileLayeredAgentPrompt = async (params: {
  userMessage: string;
  selectedAgents: AgentKey[];
  selectedCapabilities: string[];
  grounding: CentralAiGrounding;
  pageContextSummary?: string;
  contextPayload: Record<string, any>;
  historyMessages: Array<{ role: string; content: string; metadata?: any }>;
  compactionSummary?: string | null;
  workingState?: Record<string, any> | null;
  preferredToneStyle?: AgentToneStyle | null;
  legacySystemPrompt?: string | null;
  currentSystemInstruction?: string | null;
  maxHistoryMessages?: number;
}): Promise<CompiledPromptResult> => {
  const sortedCapabilities = Array.from(new Set((params.selectedCapabilities || []).map((c) => String(c || '').trim()).filter(Boolean))).sort();
  const sortedAgents = [...normalizeSelectedAgents(params.selectedAgents)].sort();

  const permittedGrounding = params.grounding.freeChatMode
    ? {
        mode: 'free_chat',
        rule: 'در حالت گفتگوی آزاد، از داده‌های محرمانه و داخلی سازمان استفاده نمی‌شود؛ فقط پاسخ عمومی دقیق، محترمانه و فارسی بده.',
      }
    : {
        company: params.grounding.company
          ? {
              name: params.grounding.company.company_name || params.grounding.company.company_title || null,
              currency_label: params.grounding.company.currency_label || null,
              currency_code: params.grounding.company.currency_code || null,
              working_hours: params.grounding.company.working_hours || null,
              reservation_settings: params.grounding.reservationSettings || null,
            }
          : null,
        work_schedules: (params.grounding.workSchedules || []).map((s) => ({
          name: s.name || s.title || null,
          working_days: s.working_days || s.days || null,
          start_time: s.start_time || null,
          end_time: s.end_time || null,
          is_active: s.is_active !== false,
        })),
        instructions: params.grounding.instructions,
        job_descriptions: params.grounding.jobDescriptions,
        roles: params.grounding.orgDirectory.roles,
        members_directory: params.grounding.orgDirectory.members.map((m) => ({
          full_name: m.full_name,
          role_id: m.role_id,
          job_title: m.job_title,
        })),
      };

  const staticSystemPrefix = buildAgentStableSystemPrefix(sortedAgents);
  const cachedPrefixHash = await computeSha256Hex(staticSystemPrefix);
  const currentSystem = [
    params.legacySystemPrompt,
    sortedCapabilities.length ? `قابلیت‌های اجرایی این درخواست: ${sortedCapabilities.join('، ')}` : '',
    params.grounding.freeChatMode ? '' : buildAgentPolicySection({ selectedAgents: sortedAgents, grounding: params.grounding }),
    params.currentSystemInstruction,
  ].filter(Boolean).join('\n\n');

  // BLOCK 2: Compacted History + Lossless Working State
  const stateForPrompt = params.workingState ? Object.fromEntries(Object.entries(params.workingState).map(([key,value]) => [key,
    Array.isArray(value) && value.length>20 ? { recent: value.slice(-20),total: value.length,more: 'read_conversation_memory: state' } : value,
  ])) : null;
  const workingStateJson = stateForPrompt && Object.keys(stateForPrompt).length > 0
    ? JSON.stringify(stateForPrompt)
    : '';
  const summaryText = String(params.compactionSummary || '').trim();
  const compactionParts = [
    summaryText ? `خلاصه فشرده زمینه گفتگو تا اینجا:\n${summaryText}` : '',
    workingStateJson ? `وضعیت فعال و شناسه‌های تأییدشده گفتگو (Working State):\n${workingStateJson}` : '',
  ].filter(Boolean);
  const compactionBlock = compactionParts.join('\n\n');

  // BLOCK 3: Volatile Suffix (Live Tehran Calendar, Tone Instruction, Page/Retrieved Context, User Turn)
  const effectiveTone = params.preferredToneStyle
    || (sortedAgents[0] ? params.grounding.agentStates?.[sortedAgents[0]]?.toneStyle : null)
    || 'friendly_warm';
  const toneGuidance = getAgentToneGuidanceFa(effectiveTone);

  const volatileHeader = [
    !params.grounding.freeChatMode && params.grounding.actorWorkIdentity
      ? `زمینهٔ کاری صاحب گفتگو، دادهٔ تأییدشدهٔ سرور: ${JSON.stringify(params.grounding.actorWorkIdentity)}\nبرای شرح شغل، قرارداد، اهداف و دسترسی جزئی فقط در صورت نیاز ابزار read_actor_work_context را صدا بزن.`
      : '',
    params.grounding.calendarContext
      ? `زمان و تقویم جلالی جاری: ${JSON.stringify({
          tehran_now_jalali: params.grounding.calendarContext.tehran_now_jalali,
          today: params.grounding.calendarContext.today,
          explicit_user_dates: params.grounding.calendarContext.explicit_user_dates,
          upcoming_dates: params.grounding.calendarContext.upcoming_dates?.slice(0, 14),
        })}`
      : '',
    `لحن پاسخ در این نوبت: ${toneGuidance}`,
    params.pageContextSummary ? `خلاصه صفحه جاری: ${params.pageContextSummary}` : '',
  ].filter(Boolean).join('\n');

  const orgGroundingSystemBlock = params.grounding.freeChatMode
    ? ''
    : `چارچوب و اطلاعات مجاز سازمان در این نوبت:\n${JSON.stringify(permittedGrounding)}`;
  const volatileUserBlock = [
    volatileHeader,
    params.grounding.freeChatMode ? `چارچوب و اطلاعات مجاز سازمان در این نوبت:\n${JSON.stringify(permittedGrounding)}` : '',
    `زمینه پویا و پرسش کاربر:\n${JSON.stringify({ ...params.contextPayload, user_message: params.userMessage })}`,
  ].filter(Boolean).join('\n\n');

  const cleanedHistory = (params.historyMessages || [])
    .filter((item) => ['user', 'assistant'].includes(String(item?.role || '')))
    .map((item) => ({
      role: String(item.role),
      content: String(item.content || ''),
    }));

  const messages: Array<{ role: string; content: any }> = [
    { role: 'system', content: staticSystemPrefix },
    ...(currentSystem ? [{ role: 'system', content: currentSystem }] : []),
    ...(orgGroundingSystemBlock ? [{ role: 'system', content: orgGroundingSystemBlock }] : []),
    ...(compactionBlock ? [{ role: 'assistant', content: compactionBlock }] : []),
    ...cleanedHistory,
    { role: 'user', content: volatileUserBlock },
  ];

  return {
    staticSystemPrefix,
    cachedPrefixHash,
    compactionBlock,
    volatileUserBlock,
    messages,
    estimatedTokens: estimateMessagesTokens(messages),
  };
};

const MIN_CLAUDE_CACHE_CHARS = 2400;

/**
 * Places an Anthropic/Claude ephemeral cache_control breakpoint on the last
 * leading system message when the stable prefix meets the minimum threshold.
 */
export const applyClaudePromptCacheControl = (
  messages: Array<{ role: string; content: any }>,
  modelId: string,
): Array<{ role: string; content: any }> => {
  if (!/claude/i.test(String(modelId || '')) || !Array.isArray(messages) || !messages.length) {
    return messages;
  }
  let totalLeadingChars = 0;
  let lastStringSystemIdx = -1;
  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    if (msg?.role !== 'system') break;
    if (typeof msg.content === 'string') {
      totalLeadingChars += msg.content.length;
      if (msg.content.trim().length > 0) lastStringSystemIdx = i;
    } else if (Array.isArray(msg.content)) {
      totalLeadingChars += msg.content.reduce((sum, part) => sum + (typeof part?.text === 'string' ? part.text.length : 0), 0);
    }
  }
  if (lastStringSystemIdx < 0 || totalLeadingChars < MIN_CLAUDE_CACHE_CHARS) {
    return messages;
  }
  const target = messages[lastStringSystemIdx];
  const next = [...messages];
  next[lastStringSystemIdx] = {
    ...target,
    content: [
      {
        type: 'text',
        text: target.content,
        cache_control: { type: 'ephemeral' },
      },
    ],
  };
  return next;
};

export const stripPromptCacheControl = (
  messages: Array<{ role: string; content: any }>,
): Array<{ role: string; content: any }> => {
  if (!Array.isArray(messages)) return messages;
  return messages.map((msg) => {
    if (!Array.isArray(msg?.content)) return msg;
    const hasCacheMarker = msg.content.some((part: any) => part && typeof part === 'object' && 'cache_control' in part);
    if (!hasCacheMarker) return msg;
    if (msg.content.every((part: any) => part?.type === 'text' && typeof part.text === 'string')) {
      return { ...msg, content: msg.content.map((part: any) => part.text).join('') };
    }
    return {
      ...msg,
      content: msg.content.map((part: any) => {
        if (!part || typeof part !== 'object' || !('cache_control' in part)) return part;
        const { cache_control: _removed, ...rest } = part;
        return rest;
      }),
    };
  });
};
