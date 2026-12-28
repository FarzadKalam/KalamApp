// @ts-nocheck
import {
  AI_AGENT_KEYS,
  getAgentDefinition,
  getAgentTitleFa,
  type AgentKey,
} from '../../_shared/ai-agent-catalog.ts';
import { resolveRunnableAgentsForActor } from '../../_shared/ai-skill-registry.ts';
import { AI_RECORD_SCHEMAS } from '../../_shared/ai-record-schemas.generated.ts';
import {
  buildAgentInboxPayload,
  resolveEligibleAgentInboxThread,
} from '../../_shared/ai-agent-inbox.ts';
import { executeAgentTask } from '../../_shared/ai-agent-task-runtime.ts';
import { buildAiChannelDraftInstructions } from '../../_shared/ai-channel-drafts.ts';
import { isAiCapabilityPlanAvailable } from '../../_shared/ai-plan-capabilities.ts';
import { heuristicSelectAgentsAndCapabilities } from '../../_shared/ai-agent-kernel.ts';
import {
  canViewModuleWithPlan,
  isPlanFeatureEnabled,
  loadCentralAiGrounding,
} from '../../_shared/ai-grounding.ts';
import { readAgentDataPage } from '../../_shared/ai-agent-data.ts';
import { relayAgentMessageToStaff } from '../../_shared/ai-staff-relay.ts';
import { runAiBackgroundAgentsTick } from '../../_shared/ai-background-engine.ts';

export const createStaffBotAndBackgroundHandlers = (deps: any) => {
  const {
    json,
    isUuid,
    normalizeId,
    sha256Hex,
    getServiceHeaders,
    extractJsonObjectFromText,
    canManageAiSettings,
    loadUserContext,
    loadTenantAiPlanContext,
    resolveProviderConfig,
    assertAiCapabilityEnabled,
    assertAiUsageAllowed,
    callChatCompletions,
    recordAiUsageLedger,
    buildAgentDataAccess,
    buildAgentDataToolRuntime,
    fetchPermittedSingleRecord,
    fetchThreadForRead,
    insertAiMessage,
    handleChat,
    handleChatWithFile,
    restSelect,
    safeRestSelect,
    restInsert,
    restPatch,
    restUpsert,
  } = deps;

const handleCreateStaffBotBindToken = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const channelType = String(body?.channelType || body?.channel_type || 'telegram').trim().toLowerCase();
  if (!['telegram', 'bale', 'rubika'].includes(channelType)) {
    return json(400, { success: false, message: 'پیام‌رسان انتخاب‌شده پشتیبانی نمی‌شود.' });
  }
  const planContext = await loadTenantAiPlanContext(supabaseUrl, serviceRoleKey, authContext);
  if (!isPlanFeatureEnabled(planContext, 'ai_staff_bot')) {
    return json(403, { success: false, message: 'قابلیت بات هوشمند همکار در پلن فعلی سازمان فعال نیست.' });
  }
  const grounding = await loadCentralAiGrounding({
    supabaseUrl,
    serviceRoleKey,
    authContext,
    planContext,
    freeChatMode: false,
    includeCalendar: false,
  });
  const hasStaffBotAccess = canManageAiSettings(authContext)
    || Object.values(grounding.agentStates || {}).some((s: any) => s.staffBotEnabled === true);
  if (!hasStaffBotAccess) {
    return json(403, { success: false, message: 'دسترسی استفاده از بات همکار در تنظیمات ایجنت‌ها برای شما فعال نشده است.' });
  }

  const empRows = await safeRestSelect(supabaseUrl, serviceRoleKey, 'employees', {
    org_id: `eq.${authContext.orgId}`,
    related_profile_id: `eq.${authContext.userId}`,
    select: 'id',
    limit: 1,
  });

  const numBuf = new Uint32Array(1);
  crypto.getRandomValues(numBuf);
  const otpCode = String(100000 + (numBuf[0] % 900000));
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const tokenHash = await sha256Hex(`${authContext.orgId}:${authContext.userId}:${channelType}:${otpCode}:${Date.now()}:${crypto.randomUUID()}`);

  await restPatch(supabaseUrl, serviceRoleKey, 'ai_staff_bot_bind_tokens', {
    org_id: `eq.${authContext.orgId}`,
    user_id: `eq.${authContext.userId}`,
    channel_type: `eq.${channelType}`,
    used_at: 'is.null',
  }, {
    used_at: nowIso,
  }).catch(() => []);

  await restInsert(supabaseUrl, serviceRoleKey, 'ai_staff_bot_bind_tokens', [{
    org_id: authContext.orgId,
    user_id: authContext.userId,
    employee_id: empRows[0]?.id || null,
    channel_type: channelType,
    bind_code: otpCode,
    token_hash: tokenHash,
    expires_at: expiresAt,
    metadata: { requested_from: 'profile' },
  }]);

  return json(200, {
    success: true,
    channelType,
    otpCode,
    expiresAt,
    ttlSeconds: 600,
    instructionFa: `کد ۶ رقمی زیر را تا ۱۰ دقیقه آینده در بات رسمی سازمان در ${channelType === 'telegram' ? 'تلگرام' : channelType === 'bale' ? 'بله' : 'روبیکا'} ارسال کنید:\n${otpCode}`,
  });
};

const handleVerifyStaffBotOtp = async (supabaseUrl: string, serviceRoleKey: string, body: any) => {
  const channelType = String(body?.channelType || body?.channel_type || '').trim().toLowerCase();
  const chatId = String(body?.chatId || body?.chat_id || '').trim();
  const otpCode = String(body?.otpCode || body?.otp_code || '').trim();
  const orgIdHint = normalizeId(body?.orgId || body?.org_id);
  if (!['telegram', 'bale', 'rubika'].includes(channelType) || !chatId || !/^\d{6}$/.test(otpCode)) {
    return json(400, { success: false, matched: false, message: 'پارامترهای کد تایید بات معتبر نیست.' });
  }

  const tokenRows = await safeRestSelect(supabaseUrl, serviceRoleKey, 'ai_staff_bot_bind_tokens', {
    channel_type: `eq.${channelType}`,
    bind_code: `eq.${otpCode}`,
    used_at: 'is.null',
    ...(isUuid(orgIdHint) ? { org_id: `eq.${orgIdHint}` } : {}),
    select: '*',
    order: 'created_at.desc',
    limit: 5,
  });
  const nowMs = Date.now();
  const validToken = (tokenRows || []).find((row: any) => {
    const expMs = Date.parse(String(row?.expires_at || ''));
    return Number.isFinite(expMs) && expMs > nowMs;
  }) || null;
  if (!validToken) {
    return json(200, { success: false, matched: false, message: 'کد تایید معتبر نیست یا منقضی شده است.' });
  }

  const orgId = String(validToken.org_id);
  const userId = String(validToken.user_id);
  const authContext = await loadUserContext(supabaseUrl, serviceRoleKey, { id: userId });
  if (normalizeId(authContext?.orgId) !== normalizeId(orgId)) {
    return json(403, { success: false, matched: false, message: 'عدم تطابق سازمان همکار.' });
  }
  const planContext = await loadTenantAiPlanContext(supabaseUrl, serviceRoleKey, authContext);
  if (!isPlanFeatureEnabled(planContext, 'ai_staff_bot')) {
    return json(403, { success: false, matched: false, message: 'قابلیت بات همکار در پلن سازمان فعال نیست.' });
  }

  const nowIso = new Date().toISOString();
  await restPatch(supabaseUrl, serviceRoleKey, 'ai_staff_bot_bind_tokens', { id: `eq.${validToken.id}` }, {
    used_at: nowIso,
    metadata: { ...(validToken.metadata || {}), verified_chat_id: chatId, verified_at: nowIso },
  });

  const chatCol = `${channelType}_chat_id`;
  await restPatch(supabaseUrl, serviceRoleKey, 'profiles', {
    id: `eq.${userId}`,
    org_id: `eq.${orgId}`,
  }, {
    [chatCol]: chatId,
    updated_at: nowIso,
  });

  const empRows = await safeRestSelect(supabaseUrl, serviceRoleKey, 'employees', {
    org_id: `eq.${orgId}`,
    related_profile_id: `eq.${userId}`,
    select: 'id,full_name',
    limit: 1,
  });
  const employeeId = empRows[0]?.id ? String(empRows[0].id) : (validToken.employee_id ? String(validToken.employee_id) : null);

  let bindingId: string | null = null;
  if (employeeId) {
    const bindingRows = await restUpsert(
      supabaseUrl,
      serviceRoleKey,
      'bot_chat_identity_bindings',
      [{
        org_id: orgId,
        channel_type: channelType,
        chat_id: chatId,
        target_module_id: 'employees',
        target_record_id: employeeId,
        profile_id: userId,
        display_name: authContext.profile?.full_name || empRows[0]?.full_name || null,
        last_seen_at: nowIso,
      }],
      'org_id,channel_type,chat_id',
    ).catch(() => []);
    bindingId = bindingRows[0]?.id || null;
  }

  // Respect chk_counterparty_bot_direct_threads_target_link strictly:
  // Either target_module_id='employees' + target_record_id=employeeId + employee_id=employeeId + profile_id=userId,
  // OR all 5 counterparty target fields NULL + profile_id=userId.
  await restUpsert(
    supabaseUrl,
    serviceRoleKey,
    'counterparty_bot_direct_threads',
    [{
      org_id: orgId,
      channel_type: channelType,
      chat_id: chatId,
      binding_id: bindingId,
      target_module_id: employeeId ? 'employees' : null,
      target_record_id: employeeId ? employeeId : null,
      customer_id: null,
      supplier_id: null,
      employee_id: employeeId ? employeeId : null,
      profile_id: userId,
      display_name: authContext.profile?.full_name || null,
      last_seen_at: nowIso,
      last_message_at: nowIso,
      metadata: {
        staff_bound: true,
        staff_bound_at: nowIso,
      },
    }],
    'org_id,channel_type,chat_id',
  ).catch((err) => console.warn('counterparty_bot_direct_threads upsert warning in staff bind:', err));

  return json(200, {
    success: true,
    matched: true,
    userId,
    fullName: authContext.profile?.full_name || 'همکار گرامی',
    replyText: `حساب شما (${authContext.profile?.full_name || 'همکار'}) با موفقیت به بات هوشمند سازمان متصل شد. از این پس می‌توانید دستورات کاری، ویس، تصویر فاکتور یا پرسش‌های خود را مستقیماً همین‌جا ارسال کنید.`,
  });
};

const handleListAgentMessages = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const limit = Math.min(100, Math.max(10, Number(body?.limit || 60)));
  const planContext = await loadTenantAiPlanContext(supabaseUrl, serviceRoleKey, authContext);
  const grounding = await loadCentralAiGrounding({
    supabaseUrl,
    serviceRoleKey,
    authContext,
    planContext,
    freeChatMode: false,
    includeCalendar: false,
  });
  const canManageAgents = canManageAiSettings(authContext) || authContext?.permissions?.__ai_agents?.edit === true;

  const [noteRows, rawThreads] = await Promise.all([
    safeRestSelect(supabaseUrl, serviceRoleKey, 'notes', {
      org_id: `eq.${authContext.orgId}`,
      select: 'id,module_id,record_id,content,author_id,author_name,mention_user_ids,mention_role_ids,reply_to,source_type,metadata,created_at',
      order: 'created_at.desc',
      limit,
    }),
    safeRestSelect(supabaseUrl, serviceRoleKey, 'ai_threads', {
      org_id: `eq.${authContext.orgId}`,
      status: 'eq.active',
      select: 'id,title,user_id,module_id,record_id,agent_key,selected_agents,channel,shared_user_ids,shared_role_ids,metadata,created_at,updated_at',
      order: 'updated_at.desc',
      limit: 40,
    }),
  ]);

  const visibleAgentNotes = (noteRows || []).filter((n: any) => {
    const convKey = String(n?.metadata?.conversation_key || '').trim();
    const isAgentNote = convKey.startsWith('agent:') || (n?.source_type === 'ai' && Boolean(n?.metadata?.agent_key));
    if (!isAgentNote) return false;
    const rawKey = (String(n?.metadata?.agent_key || '').trim()
      || String(convKey || '').replace(/^agent:/, '').trim()
      || 'lead_orchestrator') as AgentKey;
    const agentKey: AgentKey = AI_AGENT_KEYS.includes(rawKey) ? rawKey : 'lead_orchestrator';
    if (grounding.agentStates?.[agentKey]?.canView !== true) return false;
    if (String(n?.author_id || '') === String(authContext.userId)) return true;
    const mentionsUser = Array.isArray(n?.mention_user_ids) && n.mention_user_ids.includes(authContext.userId);
    const mentionsRole = authContext.roleId && Array.isArray(n?.mention_role_ids) && n.mention_role_ids.includes(authContext.roleId);
    const isAutonomousNote = ['background_insight', 'waiting_approval'].includes(String(n?.metadata?.relay_kind || ''));
    return mentionsUser || mentionsRole || n?.metadata?.requested_by_user_id === authContext.userId || (isAutonomousNote && canManageAgents);
  });

  const eligibleThreads = (rawThreads || [])
    .map((thread: any) => {
      const resolved = resolveEligibleAgentInboxThread(thread);
      if (!resolved.eligible || !resolved.agentKey) return null;
      const isOwner = normalizeId(thread?.user_id) === normalizeId(authContext.userId);
      const isSharedUser = Array.isArray(thread?.shared_user_ids) && thread.shared_user_ids.includes(authContext.userId);
      const isSharedRole = authContext.roleId && Array.isArray(thread?.shared_role_ids) && thread.shared_role_ids.includes(authContext.roleId);
      if (!isOwner && !isSharedUser && !isSharedRole) return null;
      if (grounding.agentStates?.[resolved.agentKey]?.canView !== true) return null;
      return {
        thread,
        agentKey: resolved.agentKey,
        channel: resolved.channel,
      };
    })
    .filter((item: any): item is { thread: any; agentKey: AgentKey; channel: string } => Boolean(item))
    .slice(0, 24);

  const threadIds = eligibleThreads.map((item) => String(item.thread.id));
  const recentThreadMessages = threadIds.length > 0
    ? await safeRestSelect(supabaseUrl, serviceRoleKey, 'ai_messages', {
        org_id: `eq.${authContext.orgId}`,
        thread_id: `in.(${threadIds.join(',')})`,
        select: 'id,thread_id,role,content,metadata,created_at',
        order: 'created_at.desc',
        limit: 120,
      }).catch(() => [])
    : [];

  const inboxPayload = buildAgentInboxPayload({
    visibleAgentNotes,
    eligibleThreads,
    threadMessages: recentThreadMessages || [],
    limit,
  });

  return json(200, {
    success: true,
    threads: inboxPayload.threads,
    messages: inboxPayload.messages,
  });
};

const handleReplyAgentMessage = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const rawAgentKey = String(body?.agentKey || body?.agent_key || body?.conversationKey || '').replace(/^agent:/, '').trim() as AgentKey;
  const agentKey: AgentKey = AI_AGENT_KEYS.includes(rawAgentKey) ? rawAgentKey : 'lead_orchestrator';
  const content = String(body?.content || body?.message || '').trim();
  if (!content) return json(400, { success: false, message: 'متن پاسخ خالی است.' });

  const planContext = await loadTenantAiPlanContext(supabaseUrl, serviceRoleKey, authContext);
  const grounding = await loadCentralAiGrounding({
    supabaseUrl,
    serviceRoleKey,
    authContext,
    planContext,
    freeChatMode: false,
    includeCalendar: false,
  });
  const check = resolveRunnableAgentsForActor({ requestedAgents: [agentKey], grounding });
  if (!check.permittedAgents.includes(agentKey)) {
    return json(403, {
      success: false,
      message: check.blockedAgents[0]?.reasonFa || `شما دسترسی گفتگو با ${getAgentTitleFa(agentKey)} را ندارید.`,
    });
  }

  const replyToId = normalizeId(body?.replyToId || body?.reply_to);
  const attachments = Array.isArray(body?.attachments) ? body.attachments : [];
  const moduleId = normalizeId(body?.moduleId || body?.module_id) || null;
  const recordId = normalizeId(body?.recordId || body?.record_id) || null;
  const conversationKey = `agent:${agentKey}`;

  const userNoteRows = await restInsert(supabaseUrl, serviceRoleKey, 'notes', [{
    org_id: authContext.orgId,
    module_id: moduleId,
    record_id: recordId,
    content,
    author_id: authContext.userId,
    author_name: authContext.profile?.full_name || 'کاربر',
    source_type: 'user',
    mention_user_ids: [authContext.userId],
    mention_role_ids: [],
    reply_to: isUuid(replyToId) ? replyToId : null,
    metadata: {
      agent_key: agentKey,
      conversation_key: conversationKey,
      attachments,
      channel: 'agent_inbox',
    },
  }]);

  let agentReplyText = '';
  let proposedAction: any = null;
  if (body?.triggerAgentReply !== false) {
    try {
      const chatRes = await handleChat(supabaseUrl, serviceRoleKey, authContext, {
        message: content,
        agents: [agentKey],
        channel: 'agent_inbox',
        preferFastAgentModel: body?.preferFastAgentModel === true,
        context: moduleId && recordId
          ? { mode: 'record', moduleId, recordId }
          : { mode: 'page', route: '/notifications' },
      });
      const parsedChat = await chatRes.json().catch(() => ({}));
      agentReplyText = String(parsedChat?.answer || '').trim();
      proposedAction = parsedChat?.proposedAction || null;
      if (agentReplyText) {
        await relayAgentMessageToStaff({
          supabaseUrl,
          serviceRoleKey,
          orgId: authContext.orgId,
          agentKey,
          recipientUserIds: [authContext.userId],
          content: agentReplyText,
          moduleId,
          recordId,
          requestedByUserId: authContext.userId,
          priority: 10,
          waitingApprovalId: proposedAction?.id || null,
          relayKind: proposedAction ? 'approval_request' : 'followup',
        });
      }
    } catch (err) {
      console.warn('Agent inbox auto follow-up failed:', err);
    }
  }

  return json(200, {
    success: true,
    userNote: userNoteRows[0] || null,
    agentKey,
    conversationKey,
    agentReplyText: agentReplyText || null,
    proposedAction,
  });
};

const handleStaffBotAgentTurn = async (supabaseUrl: string, serviceRoleKey: string, body: any) => {
  const orgId = normalizeId(body?.orgId || body?.org_id);
  const channelType = String(body?.channelType || body?.channel_type || '').trim().toLowerCase();
  const chatId = String(body?.chatId || body?.chat_id || '').trim();
  const message = String(body?.message || '').trim() || 'سلام، فایل/ویس ارسال شد.';
  if (!isUuid(orgId) || !['telegram', 'bale', 'rubika'].includes(channelType) || !chatId) {
    return json(400, { success: false, message: 'مشخصات نشست بات همکار کامل نیست.' });
  }

  const chatCol = `${channelType}_chat_id`;
  const profileRows = await safeRestSelect(supabaseUrl, serviceRoleKey, 'profiles', {
    org_id: `eq.${orgId}`,
    [chatCol]: `eq.${chatId}`,
    is_active: 'eq.true',
    select: 'id,full_name,org_id,role_id',
    limit: 1,
  });
  const profile = profileRows[0] || null;
  if (!profile?.id) {
    return json(404, { success: false, staffBound: false, message: 'حساب همکار متصل برای این شناسه چت پیدا نشد.' });
  }

  const authContext = await loadUserContext(supabaseUrl, serviceRoleKey, { id: String(profile.id) });
  const planContext = await loadTenantAiPlanContext(supabaseUrl, serviceRoleKey, authContext);
  if (!isPlanFeatureEnabled(planContext, 'ai_staff_bot')) {
    return json(200, {
      success: false,
      staffBound: true,
      replyText: 'قابلیت بات هوشمند همکار در پلن فعلی سازمان غیرفعال است.',
    });
  }
  const grounding = await loadCentralAiGrounding({
    supabaseUrl,
    serviceRoleKey,
    authContext,
    planContext,
    message,
    freeChatMode: false,
    includeCalendar: false,
  });
  const staffBotPermittedAgents = Object.values(grounding.agentStates || {})
    .filter((s: any) => s.canUse && s.staffBotEnabled)
    .map((s: any) => s.agentKey);
  if (!staffBotPermittedAgents.length && !canManageAiSettings(authContext)) {
    return json(200, {
      success: false,
      staffBound: true,
      replyText: 'دسترسی استفاده از بات هوشمند همکار در تنظیمات ایجنت‌ها برای حساب شما فعال نشده است.',
    });
  }

  const attachment = body?.attachment && typeof body.attachment === 'object' ? body.attachment : null;
  const chatReqBody: Record<string, any> = {
    message,
    channel: 'staff_bot',
    preferFastAgentModel: true,
    continueByContext: true,
    context: { mode: 'page', route: `/staff-bot/${channelType}` },
  };
  if (staffBotPermittedAgents.length) {
    const suggested = heuristicSelectAgentsAndCapabilities({
      message,
      allowedAgents: staffBotPermittedAgents,
    });
    chatReqBody.agents = suggested.agents;
    chatReqBody.capabilities = suggested.capabilities;
  }

  const res = attachment
    ? await handleChatWithFile(supabaseUrl, serviceRoleKey, authContext, { ...chatReqBody, file: attachment })
    : await handleChat(supabaseUrl, serviceRoleKey, authContext, chatReqBody);
  const parsed = await res.json().catch(() => ({}));

  return json(200, {
    success: parsed?.success !== false,
    staffBound: true,
    replyText: String(parsed?.answer || parsed?.message || 'پاسخ آماده نشد.').trim(),
    proposedAction: parsed?.proposedAction || null,
    selectedAgents: parsed?.selectedAgents || [],
    primaryAgent: parsed?.primaryAgent || null,
  });
};

const handleReadWorkflowAiRecord = async (url: string, key: string, body: any) => {
  const { orgId, userId, moduleId, recordId } = body;
  if (![orgId, userId, recordId].every(isUuid) || typeof moduleId !== 'string') {
    return json(400, { success: false, message: 'رکورد یا صاحب مجاز گردش‌کار مشخص نیست.' });
  }
  const [membership] = await restSelect(url, key, 'user_organization_memberships', {
    org_id: `eq.${orgId}`, user_id: `eq.${userId}`, is_active: 'eq.true',
    select: 'org_id,role_id,software_role', limit: 1,
  });
  if (!membership) return json(403, { success: false, message: 'عضویت فعال صاحب گردش‌کار تأیید نشد.' });
  const auth = await loadUserContext(url, key, { id: userId }, { ...membership, role: membership.software_role });
  if (auth.orgId !== orgId || !auth.profile || auth.profile.is_active === false || !auth.permissions) {
    return json(403, { success: false, message: 'حساب صاحب گردش‌کار در این سازمان فعال نیست.' });
  }
  const plan = await loadTenantAiPlanContext(url, key, auth);
  const grounding = await loadCentralAiGrounding({ supabaseUrl: url, serviceRoleKey: key, authContext: auth, planContext: plan, includeCalendar: false });
  const agentKey = String(body.agentKey || '');
  const agent = Object.values(grounding.agentStates).find(state => state.agentKey === agentKey);
  if (agentKey && (!agent?.canUse || !agent.canView || !agent.canChat)) {
    return json(403, { success: false, message: 'ایجنت در محدودهٔ دسترسی صاحب گردش‌کار نیست.' });
  }
  const access = await buildAgentDataAccess(url, key, auth, grounding, [], { sourceModuleIds: [moduleId] });
  const module = access.modules.find(source => source.id === moduleId);
  if (!module) return json(403, { success: false, message: 'منبع گردش‌کار در محدودهٔ مجاز نیست.' });
  const requested = Array.isArray(body.templateFields) ? body.templateFields.slice(0, 40) : [];
  const allowed = new Set(module.fields.filter(field => !['json', 'user'].includes(field.type)).map(field => field.key));
  const fields = [...new Set<string>([...requested.filter(field => typeof field === 'string' && allowed.has(field)),
    ...allowed])].slice(0, 40);
  if (!fields.length) return json(403, { success: false, message: 'فیلد مجاز برای تهیهٔ پیام پیدا نشد.' });
  const data = await readAgentDataPage(access, { moduleId, fields, pageSize: 1, filters: [{ field: 'id', operator: 'eq', value: recordId }] },
    (table, params) => restSelect(url, key, table, params));
  const record = data.records[0];
  if (!record) return json(404, { success: false, message: 'رکورد مجاز برای تهیهٔ پیام پیدا نشد.' });
  const { fields: values, display, truncatedFields } = record;
  return json(200, { success: true, record: { label: data.label, display, fields: values, truncatedFields } });
};

const handleRunAgentTask = async (supabaseUrl: string, serviceRoleKey: string, body: any) => {
  const orgId = normalizeId(body?.orgId || body?.org_id);
  const workflowId = normalizeId(body?.workflowId || body?.workflow_id);
  const revision = Number(body?.revision);
  const executionKey = String(body?.executionKey || '').trim();
  const deadlineAt = Math.min(Number(body?.deadlineAt) || Date.now() + 110000, Date.now() + 110000);
  const assertDeadline = () => { if (Date.now() >= deadlineAt - 15000) throw new Error('مهلت امن اجرای کار تمام شد؛ نتیجه‌ای ارسال نشد.'); };
  if (!isUuid(orgId) || !isUuid(workflowId) || !Number.isInteger(revision) || revision < 1 || !executionKey || executionKey.length > 300) {
    return json(400, { success: false, message: 'اطلاعات اجرای کار خودکار معتبر نیست.' });
  }
  const contexts = new Map();
  let workflow: any = null;
  let runId: string | null = null;
  let generated: any = null;
  const result = await executeAgentTask({
    loadWorkflow: async (scopeOrgId, id) => {
      const rows = await restSelect(supabaseUrl, serviceRoleKey, 'workflows', {
        org_id: `eq.${scopeOrgId}`, id: `eq.${id}`,
        select: 'id,org_id,name,created_by,agent_task_config,agent_task_revision,is_active', limit: 1,
      });
      if (!rows[0]) return null;
      workflow = rows[0];
      return { id: workflow.id, orgId: workflow.org_id, creatorId: workflow.created_by,
        revision: workflow.agent_task_revision, active: workflow.is_active === true, config: workflow.agent_task_config };
    },
    loadActor: async (scopeOrgId, userId) => {
      // A task belongs to the workflow's organization, even if the owner has
      // since switched their active profile to another organization.
      const [membership] = await restSelect(supabaseUrl, serviceRoleKey, 'user_organization_memberships', {
        org_id: `eq.${scopeOrgId}`, user_id: `eq.${userId}`, is_active: 'eq.true',
        select: 'org_id,role_id,software_role', limit: 1,
      });
      if (!membership || membership.org_id !== scopeOrgId) return null;
      const auth = await loadUserContext(supabaseUrl, serviceRoleKey, { id: userId }, { ...membership, role: membership.software_role });
      if (auth.orgId !== scopeOrgId || !auth.profile || auth.profile.is_active === false) return null;
      const plan = await loadTenantAiPlanContext(supabaseUrl, serviceRoleKey, auth);
      const grounding = await loadCentralAiGrounding({ supabaseUrl, serviceRoleKey, authContext: auth, planContext: plan, includeCalendar: false });
      contexts.set(userId, { auth, plan, grounding });
      const communication = auth.permissions?.__communications || {};
      const mayCommunicate = communication.view !== false && communication.edit !== false;
      const deliveryChannels = ['chat'];
      if (mayCommunicate && communication.fields?.use_sms !== false && communication.fields?.send_sms !== false) deliveryChannels.push('sms');
      if (mayCommunicate && isPlanFeatureEnabled(plan, 'organization_email') && communication.fields?.use_email !== false && communication.fields?.send_email !== false) deliveryChannels.push('email');
      const workflowPermission = auth.permissions?.__workflows ?? auth.permissions?.workflows;
      return { userId, orgId: scopeOrgId, active: auth.profile?.is_active !== false,
        canRunTasks: Boolean(workflowPermission && workflowPermission.view !== false && workflowPermission.edit === true
          && isPlanFeatureEnabled(plan, 'ai_background_agents') && isAiCapabilityPlanAvailable(plan, 'dashboard_chat')),
        allowedAgentKeys: Object.values(grounding.agentStates).filter((state: any) => state.canUse && state.canView && state.canChat).map((state: any) => state.agentKey),
        allowedModuleIds: Object.keys(AI_RECORD_SCHEMAS).filter(moduleId => canViewModuleWithPlan(plan, auth.permissions, moduleId)),
        allowedDeliveryChannels: deliveryChannels, accessFingerprint: JSON.stringify({ permissions: auth.permissions, roleId: auth.roleId, allowedUserIds: [...(auth.allowedUserIds || [])].sort(), allowedRoleIds: [...(auth.allowedRoleIds || [])].sort() }) };
    },
    canReadEvent: async (actor, moduleId, recordId) => Boolean(await fetchPermittedSingleRecord(supabaseUrl, serviceRoleKey, contexts.get(actor.userId).auth, moduleId, recordId)),
    readSource: async (actor, moduleId, limit) => {
      const context = contexts.get(actor.userId);
      const tools = await buildAgentDataToolRuntime(supabaseUrl, serviceRoleKey, context.auth, context.grounding, [workflow.agent_task_config.agentKey], { sourceModuleIds: workflow.agent_task_config.sourceModuleIds });
      if (!tools) throw new Error('منبع مجاز کار خودکار در دسترس نیست.');
      const records: any[] = [];
      let afterId: string | null = null;
      let hasMore = false;
      do {
        const page = await readAgentDataPage(tools.access, { moduleId, pageSize: Math.min(200, limit - records.length), afterId,
          ...(body?.eventRecordId ? { filters: [{ field: 'id', operator: 'eq', value: body.eventRecordId }] } : {}) },
          tools.read);
        records.push(...page.records); afterId = page.nextAfterId; hasMore = page.hasMore;
      } while (hasMore && records.length < limit && afterId);
      return { moduleId, records, truncated: hasMore };
    },
    generate: async ({ actor, config, sources, eventRecordId }) => {
      assertDeadline();
      const { auth, grounding } = contexts.get(actor.userId);
      const agentConfig = grounding.agentConfigs.find((row: any) => row.agent_key === config.agentKey) || { agent_key: config.agentKey };
      const provider = await resolveProviderConfig(supabaseUrl, serviceRoleKey, auth, 'workflow_ai_prompt', { agentConfig });
      await assertAiCapabilityEnabled(supabaseUrl, serviceRoleKey, auth, provider.orgAiSettings, 'workflow_ai_prompt');
      await assertAiUsageAllowed(supabaseUrl, serviceRoleKey, auth);
      const runs = await restInsert(supabaseUrl, serviceRoleKey, 'ai_agent_runs', [{
        org_id: orgId, initiated_by: actor.userId, execution_policy: 'background_agent', status: 'running',
        agent_key: config.agentKey, trigger_type: config.trigger === 'interval' ? 'scheduled_task' : 'workflow_event',
        source_metadata: { workflow_id: workflowId, execution_key: executionKey, revision },
      }]);
      runId = runs[0]?.id || null;
      const tools = await buildAgentDataToolRuntime(supabaseUrl, serviceRoleKey, auth, grounding, [config.agentKey], { sourceModuleIds: config.sourceModuleIds });
      generated = await callChatCompletions(provider, [
        { role: 'system', content: `شما ${getAgentTitleFa(config.agentKey)} هستید. زمان جاری: ${new Date().toISOString()}. برای دادهٔ بیشتر از ابزار صفحه‌بندی استفاده کن و نمونه را به کل سازمان تعمیم نده.\n`
          + buildAiChannelDraftInstructions(config.deliveries.map(delivery => delivery.channel)) },
        ...(tools ? [tools.systemMessage] : []),
        { role: 'user', content: JSON.stringify({ instruction: config.instruction, eventRecordId, sources }) },
      ], { tools: tools?.tools, toolExecutor: tools?.execute, responseFormat: { type: 'json_object' },
        deadlineAt: deadlineAt - 15000,
        safetyIdentifier: `org_${orgId}_user_${actor.userId}_agent_task` });
      await recordAiUsageLedger(supabaseUrl, serviceRoleKey, auth, { requestId: generated.requestId,
        capability: 'workflow_ai_prompt', provider: generated.provider, model: generated.model,
        agentKey: config.agentKey, channel: 'background_agent', usageMetadata: generated.usageMetadata,
        metadata: { source: 'agent_task', workflow_id: workflowId, run_id: runId, execution_key: executionKey } });
      const parsed = extractJsonObjectFromText(generated.content);
      return { status: parsed?.status, answer: parsed?.answer, messages: parsed?.messages, hasFindings: parsed?.hasFindings,
        coverageComplete: sources.every(source => !source.truncated || tools?.completedDataModules?.has(source.moduleId)) };
    },
    deliver: async (actor, delivery, context) => {
      assertDeadline();
      const { auth } = contexts.get(actor.userId);
      if (delivery.channel === 'chat') {
        const thread = context.config.threadId ? await fetchThreadForRead(supabaseUrl, serviceRoleKey, auth, context.config.threadId) : null;
        if (!thread || thread.user_id !== actor.userId) throw new Error('گفتگوی خصوصی صاحب کار در دسترس نیست.');
        await insertAiMessage(supabaseUrl, serviceRoleKey, auth, { thread_id: thread.id, role: 'assistant', content: context.answer,
          provider: generated?.provider, model: generated?.model,
          metadata: { agent_key: context.config.agentKey, scheduled_task: true, workflow_id: workflowId, agent_run_id: runId } });
        return { status: 'success', recipient_count: 1 };
      }
      const digest = await sha256Hex(`${executionKey}:${delivery.channel}`);
      const requestKey = `${digest.slice(0,8)}-${digest.slice(8,12)}-4${digest.slice(13,16)}-8${digest.slice(17,20)}-${digest.slice(20,32)}`;
      const email = delivery.channel === 'email';
      const response = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/functions/v1/${email ? 'send-email' : 'send-sms'}`, {
        method: 'POST', headers: { ...getServiceHeaders(serviceRoleKey), 'x-kalam-internal': 'workflow-interval-runner' },
        body: JSON.stringify(email ? { org_id: orgId, to: delivery.addresses, subject: delivery.subject, text: context.answer, request_key: requestKey, source: 'automation' }
          : { action: 'send', org_id: orgId, to: delivery.numbers, text: context.answer, metadata: { source: 'agent_task', workflow_id: workflowId, agent_run_id: runId } }),
        signal: AbortSignal.timeout(Math.max(1, Math.min(30000, deadlineAt - Date.now() - 5000))),
      });
      const sent = await response.json().catch(() => ({}));
      const requestedCount = email ? delivery.addresses.length : delivery.numbers.length;
      const success = response.ok && sent.success === true && Number(sent.sent || 0) >= requestedCount;
      return { status: success ? 'success' : 'failed', recipient_count: success ? requestedCount : Number(sent.sent || 0) };
    },
  }, { orgId, workflowId, revision, executionKey, eventRecordId: body?.eventRecordId || null }).catch(async (error) => {
    if (runId) await restPatch(supabaseUrl, serviceRoleKey, 'ai_agent_runs', { id: `eq.${runId}`, org_id: `eq.${orgId}` }, {
      status: 'failed', completed_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      result_metadata: { error_code: 'agent_task_execution_failed', workflow_id: workflowId },
    });
    throw error;
  });
  if (runId) await restPatch(supabaseUrl, serviceRoleKey, 'ai_agent_runs', { id: `eq.${runId}`, org_id: `eq.${orgId}` }, {
    status: result.status === 'success' ? 'completed' : result.status === 'skipped' ? 'skipped' : 'failed',
    result_metadata: result, completed_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  });
  return json(200, { success: result.status !== 'failed', ...result });
};

const handleRunBackgroundAgents = async (
  supabaseUrl: string,
  serviceRoleKey: string,
  isInternalCron: boolean,
  authContext: any | null,
  body: any,
) => {
  const rawAgentKey = String(body?.agentKey || body?.agent_key || '').trim() as AgentKey;
  const hasScopedAgentKey = Boolean(rawAgentKey);
  if (hasScopedAgentKey && !AI_AGENT_KEYS.includes(rawAgentKey)) {
    return json(400, { success: false, message: 'کلید ایجنت معتبر نیست.' });
  }

  let scopedOrgId: string | null = null;
  let forceRun = false;

  if (!isInternalCron) {
    if (!authContext?.orgId) {
      return json(403, { success: false, message: 'مجوز اجرای دستی ایجنت‌های پس‌زمینه را ندارید.' });
    }
    scopedOrgId = String(authContext.orgId);
    forceRun = body?.force === true;

    const planContext = await loadTenantAiPlanContext(supabaseUrl, serviceRoleKey, authContext);
    const grounding = await loadCentralAiGrounding({
      supabaseUrl,
      serviceRoleKey,
      authContext,
      planContext,
      freeChatMode: false,
      includeCalendar: false,
    });

    const canManageAny = canManageAiSettings(authContext)
      || authContext?.permissions?.__ai_agents?.edit === true
      || Object.values(grounding.agentStates || {}).some((s: any) => s?.canEdit === true);

    if (hasScopedAgentKey) {
      const targetState = grounding.agentStates?.[rawAgentKey];
      if (targetState?.canEdit !== true) {
        return json(403, {
          success: false,
          message: `شما مجوز اجرای دستی یا مدیریت زمان‌بندی خودکار ${getAgentTitleFa(rawAgentKey)} را ندارید.`,
        });
      }
      if (targetState?.planAllowed === false || !isPlanFeatureEnabled(planContext, 'ai_background_agents')) {
        return json(403, {
          success: false,
          message: 'قابلیت پایش و زمان‌بندی خودکار یا ایجنت انتخاب‌شده در پلن فعلی سازمان فعال نیست.',
        });
      }
      if (targetState?.orgEnabled === false) {
        return json(400, {
          success: false,
          message: `${getAgentTitleFa(rawAgentKey)} در تنظیمات سازمان خاموش است.`,
        });
      }
      if (forceRun) {
        const def = getAgentDefinition(rawAgentKey);
        if (def?.supportsBackground) {
          const existingRows = await safeRestSelect(supabaseUrl, serviceRoleKey, 'org_ai_agent_configs', {
            org_id: `eq.${scopedOrgId}`,
            agent_key: `eq.${rawAgentKey}`,
            select: 'id',
            limit: 1,
          });
          if (!existingRows.length) {
            const nowIso = new Date().toISOString();
            await restUpsert(supabaseUrl, serviceRoleKey, 'org_ai_agent_configs', [{
              org_id: scopedOrgId,
              agent_key: rawAgentKey,
              is_enabled: true,
              tone_style: def.defaultToneStyle || 'friendly_warm',
              allowed_channels: ['web', 'staff_bot', 'agent_inbox'],
              background_config: { ...(def.defaultBackgroundConfig || {}), enabled: false },
              updated_by: authContext.userId,
              updated_at: nowIso,
            }], 'org_id,agent_key').catch(() => []);
          }
        }
      }
    } else if (!canManageAny) {
      return json(403, { success: false, message: 'مجوز اجرای دستی ایجنت‌های پس‌زمینه را ندارید.' });
    }
  }

  const tickResult = await runAiBackgroundAgentsTick({
    supabaseUrl,
    serviceRoleKey,
    orgId: scopedOrgId,
    agentKey: hasScopedAgentKey ? rawAgentKey : null,
    force: forceRun,
    maxOrgs: isInternalCron ? Number(body?.maxOrgs || 15) : 1,
  });
  return json(200, {
    success: true,
    ...tickResult,
  });
};

  return {
    handleCreateStaffBotBindToken,
    handleVerifyStaffBotOtp,
    handleListAgentMessages,
    handleReplyAgentMessage,
    handleStaffBotAgentTurn,
    handleReadWorkflowAiRecord,
    handleRunAgentTask,
    handleRunBackgroundAgents,
  };
};
