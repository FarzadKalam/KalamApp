// @ts-nocheck
import {
  AI_AGENT_KEYS,
  getAgentDefinition,
  getAgentTitleFa,
  type AgentKey,
  type AgentToneStyle,
} from '../../_shared/ai-agent-catalog.ts';
import { sanitizeAgentSkillSettings } from '../../_shared/ai-skill-catalog.ts';
import {
  buildAgentsOverviewForActor,
  compileOnboardingQaPolicy,
} from '../../_shared/ai-agent-kernel.ts';
import {
  canActorResolveApproval,
  canActorViewAgentRun,
  canActorViewApproval,
  normalizeApprovalScope,
  normalizeApprovalSourceType,
} from '../../_shared/ai-approval-policy.ts';
import {
  loadCentralAiGrounding,
  isPlanFeatureEnabled,
} from '../../_shared/ai-grounding.ts';
import {
  applyAiAgentProviderPreferences,
  loadAiRoutingProvider,
  loadOrgAiAgentProviderPreferences,
} from '../../_shared/ai-provider-routing.ts';
import { tryResolveModelSlot } from '../../_shared/ai-gateway.ts';
import { getCustomerGroupReplyMode } from '../../_shared/customer-response-policy.ts';
import { normalizeCustomerReplyDocumentIds } from '../../_shared/ai-customer-resources.ts';

export const createAgentConfigHandlers = (deps: any) => {
  const {
    PRIMARY_AI_MODEL_KEY,
    json,
    isUuid,
    normalizeId,
    loadUserContext,
    loadTenantAiPlanContext,
    loadCompanyContext,
    loadSaasAiDefaultModels,
    loadOrgAiSettings,
    canManageAiSettings,
    extractAiUsageTokens,
    resolveLiveAvalaiExchangeRate,
    restPatch,
    restUpsert,
    safeRestSelect,
    listActiveAiModels,
    isCurrentAiRouting,
    getRoutedAgentConfig,
    saveOrgAiProviderPreferences,
    executeProposedActionLog,
  } = deps;

const handleGetAgentsWorkspaceOverview = async (supabaseUrl: string, serviceRoleKey: string, authContext: any) => {
  const routingProvider = await loadAiRoutingProvider(supabaseUrl, serviceRoleKey);
  const canManage = canManageAiSettings(authContext) || authContext?.permissions?.__ai_agents?.edit === true;
  const planContext = await loadTenantAiPlanContext(supabaseUrl, serviceRoleKey, authContext);
  const [
    grounding,
    activeRuns,
    pendingApprovals,
    usageRows,
    users,
    roles,
    catalogRows,
    profileRows,
    saasDefaults,
    orgAiSettings,
    agentWorkflows,
  ] = await Promise.all([
    loadCentralAiGrounding({
      supabaseUrl,
      serviceRoleKey,
      authContext,
      planContext,
      freeChatMode: false,
      includeCalendar: false,
    }),
    safeRestSelect(supabaseUrl, serviceRoleKey, 'ai_agent_runs', {
      org_id: `eq.${authContext.orgId}`,
      select: 'id,agent_key,selected_agents,status,channel,trigger_type,initiated_by,execution_policy,created_at,updated_at,completed_at,error_message,source_metadata',
      order: 'created_at.desc',
      limit: 60,
    }),
    safeRestSelect(supabaseUrl, serviceRoleKey, 'ai_action_logs', {
      org_id: `eq.${authContext.orgId}`,
      status: 'eq.proposed',
      select: 'id,thread_id,action_type,module_id,record_id,agent_key,channel,approval_status,approval_scope,source_type,approver_user_ids,approver_role_ids,expires_at,proposed_payload,created_by,created_at',
      order: 'created_at.desc',
      limit: 60,
    }),
    safeRestSelect(supabaseUrl, serviceRoleKey, 'org_ai_usage_ledger', {
      org_id: `eq.${authContext.orgId}`,
      select: 'agent_key,cached_input_tokens,cache_savings_irt,billed_amount_irt,status,usage,created_at',
      order: 'created_at.desc',
      limit: 300,
    }),
    canManage
      ? safeRestSelect(supabaseUrl, serviceRoleKey, 'profiles', {
          org_id: `eq.${authContext.orgId}`,
          is_active: 'eq.true',
          select: 'id,full_name,role_id,job_title,telegram_chat_id,bale_chat_id,rubika_chat_id',
          limit: 500,
        })
      : Promise.resolve([]),
    canManage
      ? safeRestSelect(supabaseUrl, serviceRoleKey, 'org_roles', {
          org_id: `eq.${authContext.orgId}`,
          select: 'id,title',
          limit: 200,
        })
      : Promise.resolve([]),
    listActiveAiModels(supabaseUrl, serviceRoleKey, routingProvider),
    safeRestSelect(supabaseUrl, serviceRoleKey, 'profiles', {
      id: `eq.${authContext.userId}`,
      org_id: `eq.${authContext.orgId}`,
      select: 'id,telegram_chat_id,bale_chat_id,rubika_chat_id',
      limit: 1,
    }),
    loadSaasAiDefaultModels(supabaseUrl, serviceRoleKey, routingProvider),
    loadOrgAiSettings(supabaseUrl, serviceRoleKey, authContext, routingProvider),
    safeRestSelect(supabaseUrl, serviceRoleKey, 'workflows', {
      org_id: `eq.${authContext.orgId}`,
      agent_key: 'not.is.null',
      or: `(agent_task_config.is.null,created_by.eq.${authContext.userId})`,
      select: 'id,name,description,module_id,trigger_type,interval_value,interval_unit,interval_at,is_active,agent_key,actions,last_run_at,updated_at,agent_task_config,agent_task_revision,agent_task_next_run_at',
      order: 'updated_at.desc',
      limit: 150,
    }).catch(() => []),
  ]);

  const agentModelPrefs = await loadOrgAiAgentProviderPreferences(supabaseUrl, serviceRoleKey, authContext.orgId, routingProvider);
  const nowMs = Date.now();
  const agentStates = grounding.agentStates || ({} as Record<AgentKey, any>);
  const canViewAgent = (agentKey: string): boolean => {
    const normalized = (String(agentKey || '').trim() || 'lead_orchestrator') as AgentKey;
    return agentStates[normalized]?.canView === true;
  };

  const approvalActor = {
    userId: String(authContext.userId || ''),
    roleId: authContext.roleId || null,
    canManageAgents: canManage,
    canViewAgent,
    canEditAgent: (agentKey: string) => {
      const normalized = (String(agentKey || '').trim() || 'lead_orchestrator') as AgentKey;
      return canManage || agentStates[normalized]?.canEdit === true;
    },
  };

  const visiblePendingApprovals = (pendingApprovals || [])
    .filter((item: any) => canActorViewApproval(item, approvalActor, nowMs))
    .map((item: any) => ({
      ...item,
      approval_scope: normalizeApprovalScope(item),
      source_type: normalizeApprovalSourceType(item),
    }));

  const visibleRuns = (activeRuns || []).filter((run: any) => canActorViewAgentRun(run, approvalActor));

  const usageByAgent: Record<string, { runs: number; totalTokens: number; cachedTokens: number; savingsIrt: number; todaySpentIrt: number }> = {};
  const tehranDateFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const todayTehran = tehranDateFormatter.format(new Date(nowMs));
  for (const row of usageRows || []) {
    if (row?.status && String(row.status) !== 'finalized') continue;
    const key = String(row?.agent_key || '').trim() || 'lead_orchestrator';
    const current = usageByAgent[key] || { runs: 0, totalTokens: 0, cachedTokens: 0, savingsIrt: 0, todaySpentIrt: 0 };
    current.runs += 1;
    current.totalTokens += extractAiUsageTokens(row?.usage);
    current.cachedTokens += Number(row?.cached_input_tokens || 0);
    current.savingsIrt += Number(row?.cache_savings_irt || 0);
    if (row?.created_at && tehranDateFormatter.format(new Date(row.created_at)) === todayTehran) {
      current.todaySpentIrt += Number(row?.billed_amount_irt || 0);
    }
    usageByAgent[key] = current;
  }

  const meProfile = profileRows?.[0] || {};
  const agentsOverview = buildAgentsOverviewForActor(grounding)
    .filter((item) => item.canView === true)
    .map((item) => {
      const def = getAgentDefinition(item.key);
      const cfg = applyAiAgentProviderPreferences(
        (grounding.agentConfigs || []).find((c: any) => String(c?.agent_key || '') === item.key) || null,
        agentModelPrefs.get(item.key), routingProvider,
      );
      const agentRuns = visibleRuns.filter((r: any) => String(r?.agent_key || '') === item.key).slice(0, 10);
      const recentRun = agentRuns[0] || null;
      const status = String(recentRun?.status || '');
      const runTs = new Date(recentRun?.updated_at || recentRun?.created_at || 0).getTime();
      const ageMs = Number.isFinite(runTs) && runTs > 0 ? Math.max(0, nowMs - runTs) : Number.POSITIVE_INFINITY;
      const hasActivePending = visiblePendingApprovals.some(
        (ap: any) => String(ap?.agent_key || ap?.proposed_payload?.agent_key || 'lead_orchestrator').trim() === item.key,
      );
      const isWorking = status === 'running'
        ? ageMs <= 3 * 60 * 1000
        : (status === 'waiting_approval' || status === 'waiting_confirmation')
          ? (hasActivePending || ageMs <= 15 * 60 * 1000)
          : false;

      const bgConfig = cfg?.background_config && typeof cfg.background_config === 'object' ? cfg.background_config : {};
      const bgPlanEnabled = isPlanFeatureEnabled(planContext, 'ai_background_agents');
      const bgEnabled = Boolean(def?.supportsBackground && bgPlanEnabled && item.orgEnabled !== false && bgConfig?.enabled === true);
      const intervalMin = Math.min(1440, Math.max(5, Number(bgConfig?.interval_minutes || def?.defaultBackgroundConfig?.interval_minutes || 60)));
      const lastBgAt = cfg?.background_last_run_at || item.backgroundLastRunAt || null;
      const lastBgMs = lastBgAt ? new Date(lastBgAt).getTime() : NaN;
      const nextBackgroundRunAt = bgEnabled
        ? (Number.isFinite(lastBgMs) ? new Date(lastBgMs + intervalMin * 60_000).toISOString() : new Date(nowMs + 5 * 60_000).toISOString())
        : null;

      const resolvedMainModel = tryResolveModelSlot({
        slot: 'dashboard_chat',
        catalogRows,
        orgAiSettings,
        saasDefaultModels: saasDefaults,
        agentConfig: cfg || { agent_key: item.key },
      });
      const resolvedFastModel = tryResolveModelSlot({
        slot: 'agent_fast',
        catalogRows,
        orgAiSettings,
        saasDefaultModels: saasDefaults,
        agentConfig: cfg || { agent_key: item.key },
        preferFastAgentModel: true,
      });
      const matchingWorkflows = (agentWorkflows || []).filter((wf: any) => String(wf?.agent_key || '') === item.key);

      return {
        ...item,
        modelOverride: cfg?.model_override || null,
        fastModelOverride: cfg?.fast_model_override || null,
        effectiveModelId: resolvedMainModel?.model || null,
        effectiveModelSource: resolvedMainModel?.source || null,
        effectiveFastModelId: resolvedFastModel?.model || null,
        effectiveFastModelSource: resolvedFastModel?.source || null,
        saasDefaultModelId: saasDefaults?.[`agent:${item.key}`] || saasDefaults?.[PRIMARY_AI_MODEL_KEY] || null,
        saasFastDefaultModelId: saasDefaults?.agent_fast || null,
        workflowTriggers: matchingWorkflows,
        backgroundConfig: bgConfig,
        policyJson: cfg?.policy_json || {},
        allowedChannels: cfg?.allowed_channels || ['web', 'staff_bot', 'agent_inbox'],
        usageStats: usageByAgent[item.key] || { runs: 0, totalTokens: 0, cachedTokens: 0, savingsIrt: 0, todaySpentIrt: 0 },
        latestRun: recentRun,
        recentRuns: agentRuns,
        isWorking,
        backgroundLastRunAt: lastBgAt,
        backgroundLastStatus: cfg?.background_last_status || item.backgroundLastStatus || null,
        backgroundLastSummary: cfg?.background_last_summary || item.backgroundLastSummary || null,
        backgroundLastError: cfg?.background_last_error || item.backgroundLastError || null,
        nextBackgroundRunAt,
      };
    });

  const [companyContext, liveExchangeRate] = await Promise.all([
    loadCompanyContext(supabaseUrl, serviceRoleKey, authContext),
    resolveLiveAvalaiExchangeRate(supabaseUrl, serviceRoleKey),
  ]);
  return json(200, {
    success: true,
    canManage,
    routingProvider,
    saasDefaults,
    company: companyContext,
    liveExchangeRate,
    planFeatures: {
      ...(planContext?.features && typeof planContext.features === 'object' ? planContext.features : {}),
      ai_staff_bot: isPlanFeatureEnabled(planContext, 'ai_staff_bot'),
      ai_background_agents: isPlanFeatureEnabled(planContext, 'ai_background_agents'),
      instagram_inbox: isPlanFeatureEnabled(planContext, 'instagram_inbox'),
      customer_bot_channels: ['telegram_bot', 'bale_bot', 'rubika_bot'].some(feature => isPlanFeatureEnabled(planContext, feature)),
      customer_reply_knowledge: isPlanFeatureEnabled(planContext, 'ai_knowledge') || isPlanFeatureEnabled(planContext, 'ai_knowledge_limited'),
      ai_voip_auto_reply: isPlanFeatureEnabled(planContext, 'ai_voip_auto_reply'),
    },
    enabledModules: planContext?.reason === 'saas_admin_organization'
      ? {}
      : {
          ...(planContext?.enabledModules && typeof planContext.enabledModules === 'object' ? planContext.enabledModules : {}),
          ...(planContext?.moduleOverrides && typeof planContext.moduleOverrides === 'object' ? planContext.moduleOverrides : {}),
        },
    agents: agentsOverview,
    recentRuns: visibleRuns,
    pendingApprovals: visiblePendingApprovals,
    memberPermissions: canManage ? grounding.memberPermissions : [],
    users,
    roles,
    models: (catalogRows || []).filter((m: any) => m?.is_active !== false && m?.is_coming_soon !== true).map((m: any) => ({
      id: m.id,
      displayName: m.display_name_fa || m.id,
      provider: m.provider,
      capabilityTags: m.capability_tags || [],
    })),
    staffBotBindStatus: {
      telegram: Boolean(meProfile?.telegram_chat_id),
      bale: Boolean(meProfile?.bale_chat_id),
      rubika: Boolean(meProfile?.rubika_chat_id),
    },
  });
};

const handleSaveOrgAgentConfig = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const agentKey = String(body?.agentKey || body?.agent_key || '').trim() as AgentKey;
  if (!AI_AGENT_KEYS.includes(agentKey)) {
    return json(400, { success: false, message: 'کلید ایجنت معتبر نیست.' });
  }
  const planContext = await loadTenantAiPlanContext(supabaseUrl, serviceRoleKey, authContext);
  const grounding = await loadCentralAiGrounding({
    supabaseUrl,
    serviceRoleKey,
    authContext,
    planContext,
    freeChatMode: false,
    includeCalendar: false,
  });
  const agentState = grounding.agentStates?.[agentKey];
  const toggleOnly = body?.toggleOnly === true;
  const canSave = toggleOnly
    ? Boolean(agentState?.canToggle || agentState?.canEdit)
    : Boolean(agentState?.canEdit);
  if (!canSave) {
    return json(403, {
      success: false,
      message: toggleOnly
        ? `شما مجوز فعال یا غیرفعال‌سازی ${getAgentTitleFa(agentKey)} را ندارید.`
        : `شما مجوز ویرایش تنظیمات ${getAgentTitleFa(agentKey)} را ندارید.`,
    });
  }
  const nextEnabled = Object.prototype.hasOwnProperty.call(body || {}, 'isEnabled') || Object.prototype.hasOwnProperty.call(body || {}, 'is_enabled')
    ? (body?.isEnabled !== false && body?.is_enabled !== false)
    : (agentState?.orgEnabled !== false);
  if (nextEnabled && agentState?.planAllowed === false) {
    return json(403, { success: false, message: `${getAgentTitleFa(agentKey)} در پلن فعلی سازمان فعال نیست.` });
  }

  const existingRows = await safeRestSelect(supabaseUrl, serviceRoleKey, 'org_ai_agent_configs', {
    org_id: `eq.${authContext.orgId}`,
    agent_key: `eq.${agentKey}`,
    select: '*',
    limit: 1,
  });
  const existingRow = existingRows[0] || null;
  const def = getAgentDefinition(agentKey);
  const nowIso = new Date().toISOString();

  if (toggleOnly) {
    if (existingRow) {
      const patched = await restPatch(supabaseUrl, serviceRoleKey, 'org_ai_agent_configs', {
        org_id: `eq.${authContext.orgId}`,
        agent_key: `eq.${agentKey}`,
      }, {
        is_enabled: nextEnabled,
        updated_by: authContext.userId,
        updated_at: nowIso,
      });
      return json(200, {
        success: true,
        config: patched[0] || { ...existingRow, is_enabled: nextEnabled },
        message: `${getAgentTitleFa(agentKey)} ${nextEnabled ? 'فعال' : 'غیرفعال'} شد.`,
      });
    }
    const inserted = await restUpsert(supabaseUrl, serviceRoleKey, 'org_ai_agent_configs', [{
      org_id: authContext.orgId,
      agent_key: agentKey,
      is_enabled: nextEnabled,
      tone_style: def?.defaultToneStyle || 'friendly_warm',
      allowed_channels: ['web', 'staff_bot', 'agent_inbox'],
      background_config: def?.defaultBackgroundConfig || {},
      updated_by: authContext.userId,
      updated_at: nowIso,
    }], 'org_id,agent_key');
    return json(200, {
      success: true,
      config: inserted[0] || null,
      message: `${getAgentTitleFa(agentKey)} ${nextEnabled ? 'فعال' : 'غیرفعال'} شد.`,
    });
  }

  const hasModelOverride = Object.prototype.hasOwnProperty.call(body || {}, 'modelOverride')
    || Object.prototype.hasOwnProperty.call(body || {}, 'model_override');
  const hasFastModelOverride = Object.prototype.hasOwnProperty.call(body || {}, 'fastModelOverride')
    || Object.prototype.hasOwnProperty.call(body || {}, 'fast_model_override');
  const routing = await loadAiRoutingProvider(supabaseUrl, serviceRoleKey);
  if (!isCurrentAiRouting(body?.routingProvider, routing)) {
    return json(409, { success: false, message: 'ارائه‌دهنده تغییر کرده است. تنظیمات را تازه کنید و دوباره ذخیره کنید.' });
  }
  const currentConfig = await getRoutedAgentConfig(supabaseUrl, serviceRoleKey, authContext.orgId, routing, existingRow);
  const rawModelOverride = hasModelOverride ? (body?.modelOverride ?? body?.model_override) : currentConfig?.model_override;
  const rawFastModelOverride = hasFastModelOverride ? (body?.fastModelOverride ?? body?.fast_model_override) : currentConfig?.fast_model_override;
  const modelOverride = rawModelOverride ? String(rawModelOverride).trim() : null;
  const fastModelOverride = rawFastModelOverride ? String(rawFastModelOverride).trim() : null;

  if ((hasModelOverride && modelOverride) || (hasFastModelOverride && fastModelOverride)) {
    const catalogRows = await listActiveAiModels(supabaseUrl, serviceRoleKey, routing);
    const activeModelIds = new Set(
      (catalogRows || []).filter((m: any) => m?.is_active !== false && m?.is_coming_soon !== true).map((m: any) => String(m.id)),
    );
    if (hasModelOverride && modelOverride && !activeModelIds.has(modelOverride)) {
      return json(400, { success: false, message: 'مدل انتخاب‌شده در فهرست مدل‌های فعال سازمان وجود ندارد.' });
    }
    if (hasFastModelOverride && fastModelOverride && !activeModelIds.has(fastModelOverride)) {
      return json(400, { success: false, message: 'مدل سریع انتخاب‌شده در فهرست مدل‌های فعال سازمان وجود ندارد.' });
    }
  }

  const rawTone = String(body?.toneStyle || body?.tone_style || existingRow?.tone_style || def?.defaultToneStyle || 'friendly_warm').trim();
  const toneStyle: AgentToneStyle = (['formal', 'friendly_warm', 'concise', 'coaching', 'custom'] as const).includes(rawTone as AgentToneStyle)
    ? (rawTone as AgentToneStyle)
    : 'friendly_warm';

  const rawBg = body?.backgroundConfig && typeof body.backgroundConfig === 'object'
    ? body.backgroundConfig
    : (existingRow?.background_config && typeof existingRow.background_config === 'object'
      ? existingRow.background_config
      : (def?.defaultBackgroundConfig || {}));
  const bgEnabled = rawBg?.enabled === true;
  if (bgEnabled && existingRow?.background_config?.enabled !== true) {
    return json(400, { success: false, message: 'کار خودکار جدید را از گفتگوی ایجنت تعریف و تأیید کنید.' });
  }
  if (bgEnabled && !isPlanFeatureEnabled(planContext, 'ai_background_agents')) {
    return json(403, { success: false, message: 'قابلیت پایش و زمان‌بندی خودکار ایجنت‌ها در پلن فعلی سازمان فعال نیست.' });
  }
  const clampNum = (val: unknown, fallback: number, min: number, max: number) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  };
  const sanitizedBackgroundConfig = def?.supportsBackground
    ? {
        ...(existingRow?.background_config && typeof existingRow.background_config === 'object' ? existingRow.background_config : {}),
        enabled: bgEnabled,
        interval_minutes: clampNum(rawBg?.interval_minutes, Number(def?.defaultBackgroundConfig?.interval_minutes || 60), 5, 1440),
        cooldown_minutes: clampNum(rawBg?.cooldown_minutes, Number(def?.defaultBackgroundConfig?.cooldown_minutes || 240), 5, 10080),
        daily_budget_irt: clampNum(rawBg?.daily_budget_irt, Number(def?.defaultBackgroundConfig?.daily_budget_irt ?? 30000), 0, 10000000),
        respect_work_schedule: rawBg?.respect_work_schedule !== false,
      }
    : { enabled: false };

  const patchFields: Record<string, any> = {
    is_enabled: nextEnabled,
    ...(routing === 'legacy' ? { model_override: modelOverride, fast_model_override: fastModelOverride } : {}),
    tone_style: toneStyle,
    allowed_channels: Array.isArray(body?.allowedChannels)
      ? body.allowedChannels
      : (Array.isArray(existingRow?.allowed_channels) && existingRow.allowed_channels.length > 0
        ? existingRow.allowed_channels
        : ['web', 'staff_bot', 'agent_inbox']),
    background_config: sanitizedBackgroundConfig,
    ...(body?.policyJson && typeof body.policyJson === 'object' && !Array.isArray(body.policyJson) ? {
      policy_json: {
        ...body.policyJson,
        ...(agentKey === 'customer_response' && Object.hasOwn(body.policyJson, 'customer_reply_document_ids')
          ? { customer_reply_document_ids: normalizeCustomerReplyDocumentIds(body.policyJson.customer_reply_document_ids) } : {}),
        ...(agentKey === 'customer_response' && Object.hasOwn(body.policyJson, 'bot_group_reply_mode')
          ? { bot_group_reply_mode: getCustomerGroupReplyMode(body.policyJson) } : {}),
        ...(routing === 'legacy' ? {} : { reasoning_effort: existingRow?.policy_json?.reasoning_effort ?? null }),
        skill_settings: sanitizeAgentSkillSettings(agentKey, body.policyJson.skill_settings ?? existingRow?.policy_json?.skill_settings),
      },
    } : {}),
    updated_by: authContext.userId,
    updated_at: nowIso,
  };

  const row = { org_id: authContext.orgId, agent_key: agentKey, ...patchFields };
  const saved = existingRow
    ? await restPatch(supabaseUrl, serviceRoleKey, 'org_ai_agent_configs', {
      org_id: `eq.${authContext.orgId}`, agent_key: `eq.${agentKey}`,
    }, patchFields)
    : await restUpsert(supabaseUrl, serviceRoleKey, 'org_ai_agent_configs', [row], 'org_id,agent_key');
  const hasReasoningEffort = Object.hasOwn(body?.policyJson || {}, 'reasoning_effort');
  const preferences = {
    model_override: modelOverride, fast_model_override: fastModelOverride,
    reasoning_effort: hasReasoningEffort ? body.policyJson.reasoning_effort : currentConfig?.policy_json?.reasoning_effort ?? null,
  };
  if (routing !== 'legacy' && (hasModelOverride || hasFastModelOverride || hasReasoningEffort)) {
    await saveOrgAiProviderPreferences(supabaseUrl, serviceRoleKey, authContext.orgId, routing, `agent:${agentKey}`, preferences);
  }
  return json(200, {
    success: true,
    config: applyAiAgentProviderPreferences(saved[0] || { ...existingRow, ...row }, preferences, routing),
    message: `تنظیمات ${getAgentTitleFa(agentKey)} ذخیره شد.`,
  });
};

const handleSaveAgentMemberPermissions = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const canManageAgents = canManageAiSettings(authContext) || authContext?.permissions?.__ai_agents?.edit === true;
  if (!canManageAgents) {
    return json(403, { success: false, message: 'شما مجوز تغییر دسترسی اعضای ایجنت را ندارید.' });
  }
  const entries = Array.isArray(body?.entries) ? body.entries : [body];
  if (!entries.length) return json(400, { success: false, message: 'آیتمی برای ذخیره دسترسی ارسال نشده است.' });

  const [orgUsers, orgRoles] = await Promise.all([
    safeRestSelect(supabaseUrl, serviceRoleKey, 'profiles', { org_id: `eq.${authContext.orgId}`, select: 'id', limit: 1000 }),
    safeRestSelect(supabaseUrl, serviceRoleKey, 'org_roles', { org_id: `eq.${authContext.orgId}`, select: 'id', limit: 500 }),
  ]);
  const validUserIds = new Set(orgUsers.map((u: any) => String(u.id)));
  const validRoleIds = new Set(orgRoles.map((r: any) => String(r.id)));
  const allowedAgents = new Set(['__staff_bot', ...AI_AGENT_KEYS]);

  const rowsToUpsert: Record<string, any>[] = [];
  for (const item of entries) {
    const subjectType = String(item?.subjectType || item?.subject_type || '').trim();
    const subjectId = normalizeId(item?.subjectId || item?.subject_id);
    const agentKey = String(item?.agentKey || item?.agent_key || '').trim();
    if (!['user', 'role'].includes(subjectType) || !isUuid(subjectId) || !allowedAgents.has(agentKey)) {
      return json(400, { success: false, message: 'مشخصات کاربر، نقش یا کلید ایجنت معتبر نیست.' });
    }
    if (subjectType === 'user' && !validUserIds.has(subjectId)) {
      return json(403, { success: false, message: 'کاربر انتخاب‌شده به این سازمان تعلق ندارد.' });
    }
    if (subjectType === 'role' && !validRoleIds.has(subjectId)) {
      return json(403, { success: false, message: 'نقش انتخاب‌شده به این سازمان تعلق ندارد.' });
    }
    const rawTone = item?.toneStyle || item?.tone_style ? String(item?.toneStyle || item?.tone_style).trim() : null;
    rowsToUpsert.push({
      org_id: authContext.orgId,
      subject_type: subjectType,
      subject_id: subjectId,
      agent_key: agentKey,
      can_use: item?.canUse !== false && item?.can_use !== false,
      staff_bot_enabled: item?.staffBotEnabled === true || item?.staff_bot_enabled === true,
      autonomy_mode: String(item?.autonomyMode || item?.autonomy_mode || 'confirm') === 'auto_low_risk' ? 'auto_low_risk' : 'confirm',
      tone_style: rawTone && ['formal', 'friendly_warm', 'concise', 'coaching', 'custom'].includes(rawTone) ? rawTone : null,
      updated_by: authContext.userId,
      updated_at: new Date().toISOString(),
    });
  }

  const saved = await restUpsert(
    supabaseUrl,
    serviceRoleKey,
    'org_ai_agent_member_permissions',
    rowsToUpsert,
    'org_id,subject_type,subject_id,agent_key',
  );
  return json(200, { success: true, permissions: saved, message: 'دسترسی‌های ایجنت‌ها و بات همکار با موفقیت ذخیره شد.' });
};

const handleListWaitingApprovals = async (supabaseUrl: string, serviceRoleKey: string, authContext: any) => {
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
  const rows = await safeRestSelect(supabaseUrl, serviceRoleKey, 'ai_action_logs', {
    org_id: `eq.${authContext.orgId}`,
    status: 'eq.proposed',
    select: 'id,thread_id,action_type,module_id,record_id,agent_key,channel,approval_status,approval_scope,source_type,approver_user_ids,approver_role_ids,expires_at,proposed_payload,created_by,created_at',
    order: 'created_at.desc',
    limit: '60',
  });
  const approvalActor = {
    userId: String(authContext.userId || ''),
    roleId: authContext.roleId || null,
    canManageAgents: canManageAgents,
    canViewAgent: (agKey: string) => grounding.agentStates?.[agKey as AgentKey]?.canView === true,
    canEditAgent: (agKey: string) => canManageAgents || grounding.agentStates?.[agKey as AgentKey]?.canEdit === true,
  };
  const visibleApprovals = (rows || [])
    .filter((item: any) => canActorViewApproval(item, approvalActor))
    .map((item: any) => ({
      ...item,
      approval_scope: normalizeApprovalScope(item),
      source_type: normalizeApprovalSourceType(item),
    }));
  return json(200, { success: true, approvals: visibleApprovals });
};

const handleResolveWaitingApproval = async (
  supabaseUrl: string,
  serviceRoleKey: string,
  authContext: any | null,
  body: any,
  callerAuthHeader = '',
) => {
  const decision = String(body?.decision || '').trim().toLowerCase();
  if (decision !== 'approve' && decision !== 'reject') {
    return json(400, { success: false, message: 'تصمیم تأیید نامعتبر است.' });
  }
  const callbackToken = String(body?.callbackToken || body?.callback_token || '').trim();
  const actionLogId = normalizeId(body?.actionLogId || body?.action_log_id);

  const scopedOrgId = normalizeId(authContext?.orgId || body?.orgId);
  if (!scopedOrgId) {
    return json(403, { success: false, message: 'سازمان اقدام مشخص نیست.' });
  }

  let action: any = null;
  if (callbackToken) {
    const rows = await safeRestSelect(supabaseUrl, serviceRoleKey, 'ai_action_logs', {
      callback_token: `eq.${callbackToken}`,
      org_id: `eq.${scopedOrgId}`,
      select: '*',
      limit: 1,
    });
    action = rows[0] || null;
  } else if (authContext && isUuid(actionLogId)) {
    const rows = await safeRestSelect(supabaseUrl, serviceRoleKey, 'ai_action_logs', {
      id: `eq.${actionLogId}`,
      org_id: `eq.${authContext.orgId}`,
      select: '*',
      limit: 1,
    });
    action = rows[0] || null;
  }

  if (!action || normalizeId(action.org_id) !== scopedOrgId) {
    return json(404, { success: false, message: 'اقدام در انتظار تأیید پیدا نشد.' });
  }
  if (String(action.status) !== 'proposed') {
    return json(409, { success: false, message: 'این اقدام قبلاً پردازش شده است.', status: action.status });
  }

  let effectiveAuthContext = authContext;
  const resolvedActionAgentKey = (String(action?.agent_key || action?.proposed_payload?.agent_key || '').trim() as AgentKey);
  const channelType = String(body?.channelType || body?.channel_type || '').trim().toLowerCase();
  const chatId = String(body?.chatId || body?.chat_id || '').trim();
  const isStaffBotCallback = !effectiveAuthContext && ['telegram', 'bale', 'rubika'].includes(channelType) && Boolean(chatId);

  if (!effectiveAuthContext) {
    let targetUserId = '';
    if (isStaffBotCallback) {
      const chatCol = `${channelType}_chat_id`;
      const boundProfiles = await safeRestSelect(supabaseUrl, serviceRoleKey, 'profiles', {
        org_id: `eq.${normalizeId(action.org_id)}`,
        [chatCol]: `eq.${chatId}`,
        is_active: 'eq.true',
        select: 'id',
        limit: 1,
      });
      targetUserId = normalizeId(boundProfiles[0]?.id);
      if (!isUuid(targetUserId)) {
        return json(403, { success: false, message: 'حساب همکار متصل به این گفتگو یافت نشد یا غیرفعال است.' });
      }
    } else {
      targetUserId = normalizeId(action.created_by);
      if (!isUuid(targetUserId)) {
        return json(403, { success: false, message: 'هویت کاربر صادرکننده اقدام مشخص نیست.' });
      }
    }
    effectiveAuthContext = await loadUserContext(supabaseUrl, serviceRoleKey, { id: targetUserId });
    if (
      normalizeId(effectiveAuthContext?.orgId) !== normalizeId(action.org_id)
      || effectiveAuthContext?.profile?.is_active === false
    ) {
      return json(403, { success: false, message: 'عدم تطابق سازمان یا غیرفعال‌بودن حساب برای تأیید اقدام.' });
    }
  }

  {
    const canManageAgents = canManageAiSettings(effectiveAuthContext)
      || effectiveAuthContext?.permissions?.__ai_agents?.edit === true;
    const isOwner = Boolean(action.created_by && String(action.created_by) === String(effectiveAuthContext.userId || ''));
    let canEditAgent = canManageAgents;
    const planContext = await loadTenantAiPlanContext(supabaseUrl, serviceRoleKey, effectiveAuthContext);
    if (isStaffBotCallback && !isPlanFeatureEnabled(planContext, 'ai_staff_bot')) {
      return json(403, { success: false, message: 'قابلیت بات هوشمند همکار در پلن فعلی سازمان فعال نیست.' });
    }
    if (resolvedActionAgentKey && AI_AGENT_KEYS.includes(resolvedActionAgentKey)) {
      const grounding = await loadCentralAiGrounding({
        supabaseUrl,
        serviceRoleKey,
        authContext: effectiveAuthContext,
        planContext,
        freeChatMode: false,
        includeCalendar: false,
      });
      const state = grounding.agentStates?.[resolvedActionAgentKey];
      if (state?.canView !== true) {
        return json(403, { success: false, message: 'دسترسی به این ایجنت برای شما فعال نیست.' });
      }
      if (isStaffBotCallback && !canManageAgents && state?.staffBotEnabled !== true) {
        return json(403, { success: false, message: 'مجوز استفاده از بات همکار برای این ایجنت فعال نیست.' });
      }
      canEditAgent = canEditAgent || state?.canEdit === true;
    } else if (isStaffBotCallback && !canManageAgents) {
      const grounding = await loadCentralAiGrounding({
        supabaseUrl,
        serviceRoleKey,
        authContext: effectiveAuthContext,
        planContext,
        freeChatMode: false,
        includeCalendar: false,
      });
      const anyStaffBot = Object.values(grounding.agentStates || {}).some((s: any) => s?.staffBotEnabled === true);
      if (!anyStaffBot) {
        return json(403, { success: false, message: 'مجوز تأیید از طریق بات همکار برای شما فعال نیست.' });
      }
    }
    const canResolve = canActorResolveApproval(action, {
      userId: String(effectiveAuthContext.userId || ''),
      roleId: effectiveAuthContext.roleId || null,
      canManageAgents,
      canViewAgent: () => true,
      canEditAgent: () => canEditAgent,
    });
    if (!canResolve) {
      return json(403, { success: false, message: 'شما مجوز تایید یا رد این اقدام را ندارید.' });
    }
  }

  if (decision === 'reject') {
    const nowIso = new Date().toISOString();
    await restPatch(supabaseUrl, serviceRoleKey, 'ai_action_logs', {
      id: `eq.${action.id}`,
      org_id: `eq.${effectiveAuthContext.orgId}`,
    }, {
      status: 'rejected',
      approval_status: 'rejected',
      confirmed_by: effectiveAuthContext.userId,
      executed_at: nowIso,
      result_payload: { rejected_by: effectiveAuthContext.userId, reason: body?.reason || null },
    });
    const runId = normalizeId(action?.proposed_payload?.agent_run_id || action?.result_payload?.agent_run_id);
    if (runId && isUuid(runId)) {
      await restPatch(supabaseUrl, serviceRoleKey, 'ai_agent_runs', {
        id: `eq.${runId}`,
        org_id: `eq.${effectiveAuthContext.orgId}`,
      }, { status: 'cancelled', updated_at: nowIso }).catch(() => []);
    }
    return json(200, { success: true, decision: 'reject', actionLogId: action.id, message: 'اقدام پیشنهادی با دستور شما لغو شد.' });
  }

  const executed = await executeProposedActionLog(supabaseUrl, serviceRoleKey, effectiveAuthContext, action, body, callerAuthHeader);
  return json(executed.status, { ...executed.payload, decision: 'approve' });
};

const handleStartAgentOnboardingQa = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const agentKey = String(body?.agentKey || body?.agent_key || '').trim() as AgentKey;
  const def = getAgentDefinition(agentKey);
  if (!def) return json(400, { success: false, message: 'ایجنت انتخاب‌شده معتبر نیست.' });
  const planContext = await loadTenantAiPlanContext(supabaseUrl, serviceRoleKey, authContext);
  const grounding = await loadCentralAiGrounding({
    supabaseUrl,
    serviceRoleKey,
    authContext,
    planContext,
    freeChatMode: false,
    includeCalendar: false,
  });
  const agentState = grounding.agentStates?.[agentKey];
  if (agentState?.canView !== true && agentState?.canEdit !== true) {
    return json(403, { success: false, message: 'برای مشاهده دستورات ایجنت، دسترسی مشاهده این ایجنت لازم است.' });
  }
  const existing = await safeRestSelect(supabaseUrl, serviceRoleKey, 'org_ai_agent_configs', {
    org_id: `eq.${authContext.orgId}`,
    agent_key: `eq.${agentKey}`,
    select: 'policy_json,onboarding_completed_at,tone_style',
    limit: 1,
  });
  return json(200, {
    success: true,
    agentKey,
    titleFa: def.titleFa,
    canEdit: agentState?.canEdit === true,
    questions: [],
    existingPolicy: existing[0]?.policy_json || {},
    onboardingCompletedAt: existing[0]?.onboarding_completed_at || null,
    toneStyle: existing[0]?.tone_style || def.defaultToneStyle || 'friendly_warm',
  });
};

const handleSubmitAgentOnboardingQa = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const agentKey = String(body?.agentKey || body?.agent_key || '').trim() as AgentKey;
  if (!AI_AGENT_KEYS.includes(agentKey)) {
    return json(400, { success: false, message: 'ایجنت انتخاب‌شده معتبر نیست.' });
  }
  const planContext = await loadTenantAiPlanContext(supabaseUrl, serviceRoleKey, authContext);
  const grounding = await loadCentralAiGrounding({
    supabaseUrl,
    serviceRoleKey,
    authContext,
    planContext,
    freeChatMode: false,
    includeCalendar: false,
  });
  if (grounding.agentStates?.[agentKey]?.canEdit !== true) {
    return json(403, { success: false, message: 'فقط کاربر دارای مجوز ویرایش ایجنت می‌تواند مصاحبه آنبوردینگ را ثبت کند.' });
  }
  const existing = await safeRestSelect(supabaseUrl, serviceRoleKey, 'org_ai_agent_configs', {
    org_id: `eq.${authContext.orgId}`,
    agent_key: `eq.${agentKey}`,
    select: '*',
    limit: 1,
  });
  const compiled = compileOnboardingQaPolicy({
    agentKey,
    existingPolicy: existing[0]?.policy_json || {},
    answers: body?.answers && typeof body.answers === 'object' ? body.answers : {},
  });
  const nowIso = new Date().toISOString();
  const nextTone = body?.toneStyle && ['formal', 'friendly_warm', 'concise', 'coaching', 'custom'].includes(String(body.toneStyle))
    ? String(body.toneStyle)
    : (existing[0]?.tone_style || 'friendly_warm');
  const saved = existing[0]
    ? await restPatch(supabaseUrl, serviceRoleKey, 'org_ai_agent_configs', {
        org_id: `eq.${authContext.orgId}`,
        agent_key: `eq.${agentKey}`,
      }, {
        tone_style: nextTone,
        policy_json: compiled.policyJson,
        onboarding_completed_at: nowIso,
        updated_by: authContext.userId,
        updated_at: nowIso,
      })
    : await restUpsert(supabaseUrl, serviceRoleKey, 'org_ai_agent_configs', [{
        org_id: authContext.orgId,
        agent_key: agentKey,
        is_enabled: true,
        tone_style: nextTone,
        policy_json: compiled.policyJson,
        onboarding_completed_at: nowIso,
        updated_by: authContext.userId,
        updated_at: nowIso,
      }], 'org_id,agent_key');

  return json(200, {
    success: true,
    config: saved[0] || null,
    policyJson: compiled.policyJson,
    summaryFa: compiled.summaryFa,
    message: `سیاست تخصصی ${getAgentTitleFa(agentKey)} ثبت شد.`,
  });
};


  return {
    handleGetAgentsWorkspaceOverview,
    handleSaveOrgAgentConfig,
    handleSaveAgentMemberPermissions,
    handleListWaitingApprovals,
    handleResolveWaitingApproval,
    handleStartAgentOnboardingQa,
    handleSubmitAgentOnboardingQa,
  };
};
