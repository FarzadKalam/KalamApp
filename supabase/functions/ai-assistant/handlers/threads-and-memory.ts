// @ts-nocheck
import { resolveAiModelConnection } from '../../_shared/ai-provider-runtime.ts';
import { getModelMaxOutputTokens } from '../../_shared/ai-context-policy.ts';
import { isHiddenAgentInboxThread } from '../../_shared/ai-agent-inbox.ts';
import { buildDeterministicContextSummary } from '../../_shared/ai-context-lifecycle.ts';
import { compactThreadConversation } from '../../_shared/ai-context-compressor.ts';
import { prepareAgentTaskChange } from '../../_shared/ai-agent-task-management.ts';
import { canAddAiDynamicOption, prepareAiRecordOptions } from '../../_shared/ai-record-contract.ts';
import { assertProcessOperationPermissions } from '../../_shared/ai-process-operations.ts';

export const createThreadsAndMemoryHandlers = (deps: any) => {
  const {
    AI_USER_MEMORY_MAX_ITEMS,
    json,
    isUuid,
    normalizeId,
    listAiUserMemories,
    containsSensitiveAiMemoryContent,
    normalizeAiUserMemoryContent,
    aiMessageHistoryFilter,
    filterVisibleAiMessages,
    fetchThreadMessages,
    findThreadByContextKey,
    normalizeThreadActiveRequestFields,
    fetchThreadForRead,
    canAccessThreadRow,
    loadAiThreadMemory,
    loadAgentTaskManagementAccess,
    loadManagedAgentTask,
    getModulePermission,
    agentPlanMutationAllowed,
    loadAiMutationSchema,
    sanitizeAiRecordPayload,
    sanitizeAiRecordTables,
    canEditReports,
    canEditWorkflows,
    buildPermittedPageContext,
    processMutationPolicy,
    buildProcessApprovalPreview,
    normalizeContext,
    buildContextKey,
    resolveProviderConfig,
    callChatCompletions,
    recordAiUsageLedger,
    withCustomerBilling,
    restSelect,
    safeRestSelect,
    restInsert,
    restPatch,
    restDelete,
    restRpc,
  } = deps;

const handleListUserMemories = async (supabaseUrl: string, serviceRoleKey: string, authContext: any) => {
  const memories = await listAiUserMemories(supabaseUrl, serviceRoleKey, authContext);
  return json(200, { success: true, memories, maxItems: AI_USER_MEMORY_MAX_ITEMS });
};

const handleSaveUserMemory = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const content = normalizeAiUserMemoryContent(body?.content);
  if (!content) return json(400, { success: false, message: 'متن حافظه را وارد کنید.' });
  if (containsSensitiveAiMemoryContent(content)) {
    return json(400, { success: false, message: 'برای حفظ حریم خصوصی، اطلاعات حساس را در حافظه هوش مصنوعی ثبت نکنید.' });
  }
  const requestedId = normalizeId(body?.id);
  if (requestedId && !isUuid(requestedId)) return json(400, { success: false, message: 'حافظه انتخاب‌شده معتبر نیست.' });
  if (requestedId) {
    const updated = await restPatch(supabaseUrl, serviceRoleKey, 'ai_user_memories', {
      id: `eq.${requestedId}`,
      org_id: `eq.${authContext.orgId}`,
      user_id: `eq.${authContext.userId}`,
    }, {
      content,
      source: 'manual',
      updated_by: authContext.userId,
      updated_at: new Date().toISOString(),
    });
    if (!updated[0]) return json(404, { success: false, message: 'این مورد حافظه پیدا نشد یا به شما تعلق ندارد.' });
    return json(200, { success: true, memory: updated[0] });
  }
  const existing = await listAiUserMemories(supabaseUrl, serviceRoleKey, authContext);
  if (existing.length >= AI_USER_MEMORY_MAX_ITEMS) {
    return json(400, { success: false, message: `حداکثر ${AI_USER_MEMORY_MAX_ITEMS.toLocaleString('fa-IR')} مورد حافظه قابل نگهداری است. برای افزودن مورد جدید، یکی از موارد قبلی را حذف کنید.` });
  }
  const inserted = await restInsert(supabaseUrl, serviceRoleKey, 'ai_user_memories', [{
    org_id: authContext.orgId,
    user_id: authContext.userId,
    content,
    memory_key: `manual:${crypto.randomUUID()}`,
    source: 'manual',
    created_by: authContext.userId,
    updated_by: authContext.userId,
  }]);
  return json(200, { success: true, memory: inserted[0] || null });
};

const handleDeleteUserMemory = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const requestedId = normalizeId(body?.id);
  if (!requestedId || !isUuid(requestedId)) return json(400, { success: false, message: 'حافظه انتخاب‌شده معتبر نیست.' });
  await restDelete(supabaseUrl, serviceRoleKey, 'ai_user_memories', {
    id: `eq.${requestedId}`,
    org_id: `eq.${authContext.orgId}`,
    user_id: `eq.${authContext.userId}`,
  });
  return json(200, { success: true });
};

const handleGetThread = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const requestedThreadId = normalizeId(body?.threadId);
  if (requestedThreadId && isUuid(requestedThreadId)) {
    const thread = await fetchThreadForRead(supabaseUrl, serviceRoleKey, authContext, requestedThreadId);
    const afterUserMessageId = normalizeId(body?.afterUserMessageId);
    if (afterUserMessageId && isUuid(afterUserMessageId)) {
      const matches = thread ? await restSelect(supabaseUrl, serviceRoleKey, 'ai_messages', {
        org_id: `eq.${authContext.orgId}`,
        thread_id: `eq.${thread.id}`,
        role: 'eq.assistant',
        'metadata->>reply_to_user_message_id': `eq.${afterUserMessageId}`,
        select: 'id,role,content,provider,model,metadata,created_at',
        order: 'created_at.desc,id.desc',
        limit: 2,
      }) : [];
      const answer = filterVisibleAiMessages(matches).find((item) => !item.metadata?.pending_status);
      const normalizedThread = thread ? normalizeThreadActiveRequestFields(thread) : null;
      return json(200, {
        success: true,
        messages: answer ? [answer] : [],
        isGenerating: normalizedThread?.is_generating === true,
        activeRequestStatus: normalizedThread?.active_request_status || 'idle',
      });
    }
    const messages = thread ? filterVisibleAiMessages(await fetchThreadMessages(supabaseUrl, serviceRoleKey, authContext, thread.id, 200)) : [];
    let proposedAction = null;
    if (thread) {
      const actions = await restSelect(supabaseUrl, serviceRoleKey, 'ai_action_logs', {
        org_id: `eq.${authContext.orgId}`, thread_id: `eq.${thread.id}`,
        created_by: `eq.${authContext.userId}`, status: 'eq.proposed', select: 'id,action_type,proposed_payload', order: 'created_at.desc', limit: 20,
      });
      const action = actions[0];
      if (action?.action_type === 'manage_agent_task') {
        const validActions = [];
        for (const taskAction of actions.filter(item => item.action_type === 'manage_agent_task').reverse()) {
          try {
            const access = await loadAgentTaskManagementAccess(supabaseUrl, serviceRoleKey, authContext, [taskAction.proposed_payload?.config?.agentKey], thread.id);
            const existing = taskAction.proposed_payload?.workflowId ? await loadManagedAgentTask(supabaseUrl, serviceRoleKey, authContext, taskAction.proposed_payload.workflowId) : null;
            const payload = prepareAgentTaskChange(taskAction.proposed_payload, access, existing);
            validActions.push({ id: taskAction.id, actionType: taskAction.action_type, summaryFa: payload.name, payload, status: 'proposed' });
          } catch { /* Revoked permissions and stale revisions cannot restore a card. */ }
        }
        proposedAction = validActions.length > 1 ? { id: validActions[0].id, actionType: 'agent_task_batch', summaryFa: 'بررسی کارهای خودکار', actions: validActions }
          : validActions[0] || null;
      }
      if (action && ['create_record_from_prompt', 'update_record_from_prompt'].includes(action.action_type)) {
        try {
          const proposed = action.proposed_payload;
          const targetModuleId = proposed.target_module_id;
          const permission = getModulePermission(authContext.permissions, targetModuleId);
          if (agentPlanMutationAllowed(permission, action.action_type === 'update_record_from_prompt')) {
            const schema = await loadAiMutationSchema(supabaseUrl, serviceRoleKey, authContext, targetModuleId);
            const storedKeys = new Set((proposed.record_creation_schema?.fields || []).map((field: any) => field.key));
            schema.fields = schema.fields.filter((field: any) => storedKeys.has(field.key));
            const visibleRecords = (proposed.records || []).map((record: any) => ({ ...record, fields: sanitizeAiRecordPayload(record, { ...schema,
              fields: schema.fields.map((field: any) => ({ ...field, options: [...(field.options || []), ...(proposed.option_proposals || []).filter((option: any) => option.category === field.dynamicOptionsCategory)] })) }),
              tables: sanitizeAiRecordTables(record, schema, { invoiceModule: targetModuleId, keepInvoiceRow: true, permission }) }));
            const options = prepareAiRecordOptions(visibleRecords, schema, canAddAiDynamicOption(permission));
            if (!options.questions.length) proposedAction = {
              id: action.id, actionType: action.action_type, targetModuleId, title: schema.moduleLabel, status: 'proposed',
              schema: { ...options.schema, optionProposals: options.proposals },
              proposedPayload: { ...proposed, records: options.records, payload: options.records[0]?.fields || {} },
            };
          }
        } catch { /* A revoked plan or schema must not expose an old editable card. */ }
      }
      if (action?.action_type === 'manage_report_definition') {
        try {
          if (canEditReports(authContext)) {
            const payload = action.proposed_payload || {};
            proposedAction = {
              id: action.id,
              actionType: 'manage_report_definition',
              summaryFa: payload.summaryLines?.[0] || payload.name || 'تنظیم گزارش',
              payload,
              status: 'proposed',
            };
          }
        } catch { /* Permission revoked since proposal creation */ }
      }
      if (action?.action_type === 'manage_workflow') {
        try {
          if (canEditWorkflows(authContext)) {
            const payload = action.proposed_payload || {};
            proposedAction = {
              id: action.id,
              actionType: 'manage_workflow',
              summaryFa: payload.summaryLines?.[0] || payload.name || 'تنظیم گردش‌کار',
              payload,
              status: 'proposed',
            };
          }
        } catch { /* Permission revoked since proposal creation */ }
      }
      if (action?.action_type === 'process_operation_from_prompt') {
        try {
          const proposed = action.proposed_payload;
          const page = await buildPermittedPageContext(supabaseUrl, serviceRoleKey, authContext, {
            ...proposed.context, mode: 'record', moduleId: proposed.module_id, recordId: proposed.record_id,
          });
          if (page.permitted) {
            const policy = await processMutationPolicy(supabaseUrl, serviceRoleKey, authContext);
            const operations = Array.isArray(proposed.operations) ? proposed.operations : [];
            operations.forEach((operation: any) => assertProcessOperationPermissions(operation, page, policy));
            proposedAction = { id: action.id, actionType: action.action_type, status: 'proposed',
              moduleId: page.moduleId, recordId: page.recordId,
              operations: buildProcessApprovalPreview(operations, policy) };
          }
        } catch { /* Current permissions decide which proposals can be restored. */ }
      }
    }
    const normalizedThread = thread ? normalizeThreadActiveRequestFields(thread) : null;
    return json(200, {
      success: true,
      thread: normalizedThread,
      threadId: normalizedThread?.id || null,
      isGenerating: normalizedThread?.is_generating === true,
      canDeleteMessages: !!normalizedThread && normalizeId(normalizedThread.user_id) === normalizeId(authContext.userId),
      messages,
      proposedAction,
    });
  }
  const context = normalizeContext(body?.context || {});
  const contextKey = buildContextKey(context);
  const thread = await findThreadByContextKey(supabaseUrl, serviceRoleKey, authContext, contextKey);
  if (thread?.id) return await handleGetThread(supabaseUrl, serviceRoleKey, authContext, { ...body, threadId: thread.id });
  const messages = thread ? filterVisibleAiMessages(await fetchThreadMessages(supabaseUrl, serviceRoleKey, authContext, thread.id, 200)) : [];
  return json(200, {
    success: true,
    thread: thread ? {
      id: thread.id,
      title: thread.title,
      contextKey: thread.context_key,
      moduleId: thread.module_id,
      recordId: thread.record_id,
      provider: thread.provider,
      model: thread.model,
      updatedAt: thread.updated_at,
    } : null,
    threadId: thread?.id || null,
    messages,
  });
};

const isHiddenAssistantThread = (thread: any) => isHiddenAgentInboxThread(thread);

const handleListThreads = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const search = String(body?.search || '').trim();
  const requestedModuleId = String(body?.moduleId || body?.module_id || '').trim();
  const requestedRecordId = normalizeId(body?.recordId || body?.record_id);
  const hasRecordScope = Boolean(requestedModuleId && isUuid(requestedRecordId));
  const baseSelect = 'id,org_id,title,context_type,context_key,module_id,record_id,provider,model,agent_key,selected_agents,channel,compaction_summary,cached_prefix_hash,active_request_status,active_request_started_at,active_request_id,metadata,created_at,updated_at,pinned_at,is_shared,shared_user_ids,shared_role_ids,user_id';
  const limit = Math.max(10, Math.min(100, Number(body?.limit || 50)));
  const ownParams: Record<string, any> = {
    org_id: `eq.${authContext.orgId}`,
    user_id: `eq.${authContext.userId}`,
    status: 'eq.active',
    select: baseSelect,
    order: 'updated_at.desc',
    limit,
  };
  if (search) ownParams.title = `ilike.*${search}*`;
  const sharedUserParams: Record<string, any> = {
    org_id: `eq.${authContext.orgId}`,
    status: 'eq.active',
    shared_user_ids: `cs.{${authContext.userId}}`,
    select: baseSelect,
    order: 'updated_at.desc',
    limit,
  };
  const sharedRoleParams: Record<string, any> = authContext.roleId ? {
    org_id: `eq.${authContext.orgId}`,
    status: 'eq.active',
    shared_role_ids: `cs.{${authContext.roleId}}`,
    select: baseSelect,
    order: 'updated_at.desc',
    limit,
  } : {};
  if (search) {
    sharedUserParams.title = `ilike.*${search}*`;
    if (authContext.roleId) sharedRoleParams.title = `ilike.*${search}*`;
  }
  if (hasRecordScope) {
    [ownParams, sharedUserParams, sharedRoleParams].forEach((params) => {
      if (!params || Object.keys(params).length === 0) return;
      params.module_id = `eq.${requestedModuleId}`;
      params.record_id = `eq.${requestedRecordId}`;
    });
  }
  const [ownRows, sharedUserRows, sharedRoleRows] = await Promise.all([
    safeRestSelect(supabaseUrl, serviceRoleKey, 'ai_threads', ownParams),
    safeRestSelect(supabaseUrl, serviceRoleKey, 'ai_threads', sharedUserParams),
    authContext.roleId ? safeRestSelect(supabaseUrl, serviceRoleKey, 'ai_threads', sharedRoleParams) : Promise.resolve([]),
  ]);
  const nowMs = Date.now();
  const rows = Array.from(new Map([...ownRows, ...sharedUserRows, ...sharedRoleRows]
    .filter((row: any) => canAccessThreadRow(row, authContext))
    .filter((row: any) => !isHiddenAssistantThread(row))
    .map((row: any) => [String(row.id), {
      ...normalizeThreadActiveRequestFields(row, nowMs),
      is_owner: normalizeId(row.user_id) === normalizeId(authContext.userId),
    }])).values())
    .sort((a: any, b: any) => {
      const aPinned = a?.pinned_at ? 1 : 0;
      const bPinned = b?.pinned_at ? 1 : 0;
      if (aPinned !== bPinned) return bPinned - aPinned;
      return String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
    })
    .slice(0, limit);
  return json(200, { success: true, threads: rows });
};

const handleRenameThread = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const threadId = normalizeId(body?.threadId);
  const title = String(body?.title || '').trim().slice(0, 120);
  if (!isUuid(threadId)) return json(400, { success: false, message: 'شناسه گفتگو معتبر نیست.' });
  if (!title) return json(400, { success: false, message: 'عنوان گفتگو خالی است.' });
  const rows = await restPatch(supabaseUrl, serviceRoleKey, 'ai_threads', {
    id: `eq.${threadId}`,
    org_id: `eq.${authContext.orgId}`,
    user_id: `eq.${authContext.userId}`,
  }, {
    title,
    updated_at: new Date().toISOString(),
  });
  return json(200, { success: true, thread: rows[0] || null });
};

const handleArchiveThread = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const threadId = normalizeId(body?.threadId);
  if (!isUuid(threadId)) return json(400, { success: false, message: 'شناسه گفتگو معتبر نیست.' });
  const rows = await restPatch(supabaseUrl, serviceRoleKey, 'ai_threads', {
    id: `eq.${threadId}`,
    org_id: `eq.${authContext.orgId}`,
    user_id: `eq.${authContext.userId}`,
  }, {
    status: 'archived',
    archived_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  return json(200, { success: true, archived: rows.length > 0 });
};

const handleDeleteConversationMessage = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const threadId = normalizeId(body?.threadId);
  const messageId = normalizeId(body?.messageId);
  if (!isUuid(threadId) || !isUuid(messageId)) return json(400, { success: false, message: 'پیام معتبر انتخاب نشده است.' });
  const result = await restRpc(supabaseUrl, serviceRoleKey, 'delete_ai_conversation_message', {
    p_org_id: authContext.orgId, p_user_id: authContext.userId, p_thread_id: threadId, p_message_id: messageId,
  });
  return result
    ? json(200, { success: true, rejectedActionIds: result.rejectedActionIds || [] })
    : json(404, { success: false, message: 'پیام در گفتگوی قابل مدیریت پیدا نشد.' });
};

const handleToggleThreadPin = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const threadId = normalizeId(body?.threadId);
  if (!isUuid(threadId)) return json(400, { success: false, message: 'شناسه گفتگو معتبر نیست.' });
  const rows = await restSelect(supabaseUrl, serviceRoleKey, 'ai_threads', {
    id: `eq.${threadId}`,
    org_id: `eq.${authContext.orgId}`,
    user_id: `eq.${authContext.userId}`,
    status: 'eq.active',
    select: '*',
    limit: 1,
  });
  const thread = rows[0] || null;
  if (!thread) return json(404, { success: false, message: 'گفتگو پیدا نشد یا مالک آن نیستید.' });
  const nextPinnedAt = thread?.pinned_at ? null : new Date().toISOString();
  const patched = await restPatch(supabaseUrl, serviceRoleKey, 'ai_threads', {
    id: `eq.${threadId}`,
    org_id: `eq.${authContext.orgId}`,
    user_id: `eq.${authContext.userId}`,
  }, {
    pinned_at: nextPinnedAt,
    updated_at: new Date().toISOString(),
  });
  return json(200, { success: true, pinned: Boolean(nextPinnedAt), thread: patched[0] || null });
};

const normalizeUuidArray = (value: any) =>
  Array.from(new Set((Array.isArray(value) ? value : [])
    .map((item) => normalizeId(item))
    .filter(isUuid)));

const handleShareThread = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const threadId = normalizeId(body?.threadId);
  if (!isUuid(threadId)) return json(400, { success: false, message: 'شناسه گفتگو معتبر نیست.' });
  const rows = await restSelect(supabaseUrl, serviceRoleKey, 'ai_threads', {
    id: `eq.${threadId}`,
    org_id: `eq.${authContext.orgId}`,
    user_id: `eq.${authContext.userId}`,
    status: 'eq.active',
    select: '*',
    limit: 1,
  });
  const thread = rows[0] || null;
  if (!thread) return json(404, { success: false, message: 'گفتگو برای اشتراک‌گذاری پیدا نشد یا مالک آن نیستید.' });

  const requestedUserIds = normalizeUuidArray(body?.sharedUserIds || body?.shared_user_ids);
  const requestedRoleIds = normalizeUuidArray(body?.sharedRoleIds || body?.shared_role_ids);

  const [validUsers, validRoles] = await Promise.all([
    requestedUserIds.length
      ? safeRestSelect(supabaseUrl, serviceRoleKey, 'profiles', {
          org_id: `eq.${authContext.orgId}`,
          id: `in.(${requestedUserIds.join(',')})`,
          select: 'id',
          limit: 500,
        })
      : Promise.resolve([]),
    requestedRoleIds.length
      ? safeRestSelect(supabaseUrl, serviceRoleKey, 'org_roles', {
          org_id: `eq.${authContext.orgId}`,
          id: `in.(${requestedRoleIds.join(',')})`,
          select: 'id',
          limit: 300,
        })
      : Promise.resolve([]),
  ]);
  const sharedUserIds = validUsers.map((row: any) => normalizeId(row?.id)).filter(isUuid);
  const sharedRoleIds = validRoles.map((row: any) => normalizeId(row?.id)).filter(isUuid);
  const patched = await restPatch(supabaseUrl, serviceRoleKey, 'ai_threads', {
    id: `eq.${threadId}`,
    org_id: `eq.${authContext.orgId}`,
    user_id: `eq.${authContext.userId}`,
  }, {
    shared_user_ids: sharedUserIds,
    shared_role_ids: sharedRoleIds,
    is_shared: sharedUserIds.length > 0 || sharedRoleIds.length > 0,
    updated_at: new Date().toISOString(),
    metadata: {
      ...(thread?.metadata || {}),
      shared_at: new Date().toISOString(),
      shared_by: authContext.userId,
    },
  });
  return json(200, { success: true, thread: patched[0] || null });
};

const handleDeleteThread = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const threadId = normalizeId(body?.threadId);
  if (!isUuid(threadId)) return json(400, { success: false, message: 'شناسه چت معتبر نیست.' });
  const rows = await restPatch(supabaseUrl, serviceRoleKey, 'ai_threads', {
    id: `eq.${threadId}`,
    org_id: `eq.${authContext.orgId}`,
    user_id: `eq.${authContext.userId}`,
  }, {
    status: 'archived',
    updated_at: new Date().toISOString(),
  });
  return json(200, { success: true, archived: rows.length > 0 });
};

const handleCompressThreadContext = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const threadId = normalizeId(body?.threadId);
  if (!isUuid(threadId)) return json(400, { success: false, message: 'شناسه گفتگو معتبر نیست.' });
  const thread = await fetchThreadForRead(supabaseUrl, serviceRoleKey, authContext, threadId);
  if (!thread) return json(404, { success: false, message: 'گفتگو پیدا نشد.' });
  const compressionProvider = await resolveProviderConfig(supabaseUrl,serviceRoleKey,authContext,'context_compression',{ modelOverride: body?.modelOverride });
  const messages = await loadAiThreadMemory(supabaseUrl,serviceRoleKey,authContext,thread,compressionProvider);
  if (!messages.some((m: any) => ['user', 'assistant'].includes(String(m?.role || '')))) {
    return json(400, { success: false, message: 'متنی برای فشرده‌سازی زمینه گفتگو وجود ندارد.' });
  }
  const orgAiSettings = compressionProvider.orgAiSettings;
  const centralConfig = compressionProvider;
  const compactResult = await compactThreadConversation({
    threadId: thread.id,
    orgId: authContext.orgId,
    existingSummary: thread?.compaction_summary || thread?.metadata?.compressed_context?.summary || null,
    existingWorkingState: thread?.working_state || null,
    messages,
    keepRecentCount: Number(body?.keepRecentCount || 4),
    catalogRows: [],
    compressionModel: { model: compressionProvider.model,provider: compressionProvider.provider,catalogRow: compressionProvider.modelCatalog },
    orgAiSettings,
    requestedModelOverride: body?.modelOverride || null,
    runCompressionLlm: async (resolvedModel, promptMessages) => {
      await compressionProvider.assertContextBudget();
      const result = await callChatCompletions({
        ...centralConfig,
        ...await resolveAiModelConnection(resolvedModel.model, supabaseUrl, serviceRoleKey),
        model: resolvedModel.model,
        modelCatalog: resolvedModel.catalogRow,
        reasoningModelId: resolvedModel.model,
        reasoningEffort: compressionProvider.compressionReasoning || 'auto',
        orgAiSettings,
      }, promptMessages, {
        maxTokens: Math.min(4096, getModelMaxOutputTokens(resolvedModel.catalogRow, resolvedModel.model)),
        disableAutoCompaction: true,
        temperature: 0.15,
        safetyIdentifier: `org_${authContext.orgId}_user_${authContext.userId}_thread_${thread.id}_compress`,
      });
      const summaryText = String(result?.content || '').trim();
      if (result.incomplete && summaryText.length < 40) {
        return {
          content: buildDeterministicContextSummary(promptMessages),
          usageMetadata: result.usageMetadata,
          requestId: result.requestId,
        };
      }
      return {
        content: summaryText,
        usageMetadata: result.usageMetadata,
        requestId: result.requestId,
      };
    },
  });
  const summary = String(compactResult.summary || '').trim();
  if (!summary) {
    return json(400, { success: false, message: 'تعداد پیام‌های قابل فشرده‌سازی کافی نیست یا خلاصه‌سازی انجام نشد.' });
  }
  const metadata = {
    ...(thread.metadata || {}),
    compressed_context: {
      summary,
      compressed_at: new Date().toISOString(),
      message_count: messages.length,
      model: compactResult.modelUsed,
      provider: compactResult.providerUsed,
    },
  };
  const patched = await restPatch(supabaseUrl, serviceRoleKey, 'ai_threads', {
    id: `eq.${thread.id}`,
    org_id: `eq.${authContext.orgId}`,
    compaction_cursor_message_id: thread.compaction_cursor_message_id ? `eq.${thread.compaction_cursor_message_id}` : 'is.null',
    ...aiMessageHistoryFilter(thread),
  }, {
    compaction_summary: summary,
    compaction_cursor_message_id: compactResult.cursorMessageId || thread.compaction_cursor_message_id,
    working_state: compactResult.workingState,
    metadata,
    updated_at: new Date().toISOString(),
  });
  if (patched.length !== 1) throw new Error('حافظه گفتگو هم‌زمان تغییر کرد؛ اصل پیام‌ها محفوظ است.');
  const ledger = compactResult.usageMetadata
    ? await recordAiUsageLedger(supabaseUrl, serviceRoleKey, authContext, {
        threadId: thread.id,
        requestId: compactResult.requestId,
        capability: 'context_compression',
        provider: compactResult.providerUsed || centralConfig.provider,
        model: compactResult.modelUsed || '',
        agentKey: thread?.agent_key || null,
        channel: thread?.channel || 'web',
        usageMetadata: compactResult.usageMetadata,
        metadata: { source: 'thread_context_compression', message_count: messages.length },
      })
    : null;
  return json(200, {
    success: true,
    thread: patched[0] || { ...thread, compaction_summary: summary, working_state: compactResult.workingState, metadata },
    summary,
    workingState: compactResult.workingState,
    provider: compactResult.providerUsed,
    model: compactResult.modelUsed,
    usage: withCustomerBilling(compactResult.usageMetadata, ledger),
    ledger,
  });
};

  return {
    handleListUserMemories,
    handleSaveUserMemory,
    handleDeleteUserMemory,
    handleGetThread,
    handleListThreads,
    handleRenameThread,
    handleArchiveThread,
    handleDeleteConversationMessage,
    handleToggleThreadPin,
    handleShareThread,
    handleDeleteThread,
    handleCompressThreadContext,
  };
};
