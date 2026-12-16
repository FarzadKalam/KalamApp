// @ts-nocheck
import { resolveAiModelConnection } from '../../_shared/ai-provider-runtime.ts';
import { normalizeIntakeAttachments } from '../../_shared/ai-intake-attachments.ts';

export const createKnowledgeAndIndexingHandlers = (deps: any) => {
  const {
    AI_AUTHOR_NAME,
    json,
    isUuid,
    normalizeId,
    normalizeIds,
    hashText,
    splitTextIntoAiChunks,
    shortenProviderError,
    canManageAiSettings,
    canViewModule,
    getModulePermission,
    getRecordScope,
    canAccessAssignedRecord,
    truthyPlanFeature,
    canRebuildInstructionAiContext,
    canRebuildJobDescriptionAiContext,
    canAnalyzeMbtiAssessment,
    loadTenantAiPlanContext,
    ensureOrgAiSettings,
    resolveEmbeddingRuntime,
    resolveProviderConfig,
    assertAiCapabilityEnabled,
    callEmbeddings,
    callChatCompletions,
    recordAiUsageLedger,
    buildPermittedPageContext,
    buildContextKey,
    buildThreadContextLabel,
    getContextKind,
    buildTenantAssistantIdentity,
    loadCompanyContext,
    fetchKnowledgeChunks,
    ensureThread,
    insertAiMessage,
    restSelect,
    restInsert,
    restPatch,
    restDelete,
  } = deps;

const handleEmbedDocumentChunks = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  if (!canManageAiSettings(authContext)) {
    return json(403, { success: false, message: 'دسترسی بازسازی embedding اسناد را ندارید.' });
  }
  const settings = await ensureOrgAiSettings(supabaseUrl, serviceRoleKey, authContext);
  await assertAiCapabilityEnabled(supabaseUrl, serviceRoleKey, authContext, settings, 'document_analysis');
  const documentId = normalizeId(body?.documentId || body?.document_id);
  if (!isUuid(documentId)) return json(400, { success: false, message: 'شناسه سند معتبر نیست.' });
  const chunks = await restSelect(supabaseUrl, serviceRoleKey, 'document_chunks', {
    org_id: `eq.${authContext.orgId}`,
    document_id: `eq.${documentId}`,
    status: 'eq.active',
    select: 'id,content,content_hash,embedding_status,embedding_model',
    order: 'chunk_index.asc',
    limit: 80,
  });
  if (chunks.length === 0) {
    return json(200, { success: true, processed: 0, failed: 0, message: 'بخشی برای embedding پیدا نشد.' });
  }
  const embeddingRuntime = await resolveEmbeddingRuntime(supabaseUrl, serviceRoleKey, settings);
  if (!embeddingRuntime?.model) {
    return json(400, { success: false, message: 'مدل بردارسازی (Embedding) فعال در کاتالوگ مدل‌های هوش مصنوعی پیدا نشد.' });
  }
  const providerConfig = await resolveAiModelConnection(embeddingRuntime.model, supabaseUrl, serviceRoleKey);
  const jobRows = await restInsert(supabaseUrl, serviceRoleKey, 'ai_document_ingestion_jobs', [{
    org_id: authContext.orgId,
    document_id: documentId,
    status: 'running',
    job_type: 'embedding',
    created_by: authContext.userId,
  }]).catch(() => []);
  const job = jobRows[0] || null;
  let processed = 0;
  let skipped = 0;
  let failed = 0;
  for (const chunk of chunks.slice(0, 40)) {
    const chunkId = normalizeId(chunk?.id);
    const content = String(chunk?.content || '').trim();
    if (!chunkId || !content) continue;
    if (String(chunk?.embedding_status || '') === 'ready' && String(chunk?.embedding_model || '') === embeddingRuntime.model) {
      skipped += 1;
      continue;
    }
    try {
      const embeddingResult = await callEmbeddings(providerConfig, content.slice(0, 8000), embeddingRuntime.model);
      await restPatch(supabaseUrl, serviceRoleKey, 'document_chunks', {
        id: `eq.${chunkId}`,
        org_id: `eq.${authContext.orgId}`,
      }, {
        embedding: `[${embeddingResult.embedding.join(',')}]`,
        embedding_model: embeddingRuntime.model,
        embedding_dimension: embeddingRuntime.dimensions,
        embedding_status: 'ready',
        embedding_updated_at: new Date().toISOString(),
        embedding_error: null,
      });
      processed += 1;
      await recordAiUsageLedger(supabaseUrl, serviceRoleKey, authContext, {
        capability: 'embedding',
        provider: embeddingRuntime.provider || providerConfig.provider,
        model: embeddingRuntime.model,
        modelCatalog: embeddingRuntime.catalogRow,
        requestId: embeddingResult.requestId,
        usageMetadata: embeddingResult.usageMetadata,
        metadata: { source: 'document_embedding', document_id: documentId, chunk_id: chunkId },
      });
    } catch (error: any) {
      failed += 1;
      await restPatch(supabaseUrl, serviceRoleKey, 'document_chunks', {
        id: `eq.${chunkId}`,
        org_id: `eq.${authContext.orgId}`,
      }, {
        embedding_status: 'failed',
        embedding_error: String(error?.message || error).slice(0, 500),
        embedding_updated_at: new Date().toISOString(),
      }).catch(() => []);
    }
  }
  if (job?.id) {
    await restPatch(supabaseUrl, serviceRoleKey, 'ai_document_ingestion_jobs', {
      id: `eq.${job.id}`,
      org_id: `eq.${authContext.orgId}`,
    }, {
      status: failed > 0 && processed === 0 ? 'failed' : 'completed',
      processed_chunks: processed,
      failed_chunks: failed,
      updated_at: new Date().toISOString(),
    }).catch(() => []);
  }
  return json(200, { success: true, processed, skipped, failed });
};

const handleRebuildInstructionAiContext = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  if (!canRebuildInstructionAiContext(authContext)) {
    return json(403, { success: false, message: 'دسترسی بازسازی دستورالعمل برای هوش مصنوعی را ندارید.' });
  }
  const instructionId = normalizeId(body?.instructionId || body?.instruction_id);
  if (!isUuid(instructionId)) return json(400, { success: false, message: 'شناسه دستورالعمل معتبر نیست.' });

  const settings = await ensureOrgAiSettings(supabaseUrl, serviceRoleKey, authContext);
  await assertAiCapabilityEnabled(supabaseUrl, serviceRoleKey, authContext, settings, 'document_analysis');

  const rows = await restSelect(supabaseUrl, serviceRoleKey, 'instructions', {
    org_id: `eq.${authContext.orgId}`,
    id: `eq.${instructionId}`,
    select: 'id,org_id,name,system_code,status,department,module_ids,visible_to_user_ids,visible_to_role_ids,goal,body,tags,use_for_ai',
    limit: 1,
  });
  const instruction = rows[0] || null;
  if (!instruction) return json(404, { success: false, message: 'دستورالعمل در این سازمان پیدا نشد.' });

  await restDelete(supabaseUrl, serviceRoleKey, 'document_chunks', {
    org_id: `eq.${authContext.orgId}`,
    source_kind: 'eq.instruction',
    source_module_id: 'eq.instructions',
    source_record_id: `eq.${instructionId}`,
  });

  const now = new Date().toISOString();
  const status = String(instruction?.status || '').trim();
  const useForAi = instruction?.use_for_ai === true;
  const allowedStatuses = new Set(['approved', 'published']);
  const moduleIds = Array.isArray(instruction?.module_ids)
    ? Array.from(new Set(instruction.module_ids.map((item: any) => String(item || '').trim()).filter(Boolean)))
    : [];
  const allowedUserIds = normalizeIds(Array.isArray(instruction?.visible_to_user_ids) ? instruction.visible_to_user_ids : []);
  const allowedRoleIds = normalizeIds(Array.isArray(instruction?.visible_to_role_ids) ? instruction.visible_to_role_ids : []);
  const tags = Array.isArray(instruction?.tags)
    ? instruction.tags.map((item: any) => String(item || '').trim()).filter(Boolean)
    : [];
  const title = String(instruction?.name || '').trim() || 'دستورالعمل بدون عنوان';
  const content = [
    `عنوان دستورالعمل: ${title}`,
    instruction?.system_code ? `کد سیستمی: ${String(instruction.system_code).trim()}` : '',
    instruction?.department ? `دپارتمان: ${String(instruction.department).trim()}` : '',
    moduleIds.length ? `ماژول‌های مرتبط: ${moduleIds.join('، ')}` : '',
    tags.length ? `برچسب‌ها: ${tags.join('، ')}` : '',
    instruction?.goal ? `هدف:\n${String(instruction.goal).trim()}` : '',
    instruction?.body ? `متن دستورالعمل:\n${String(instruction.body).trim()}` : '',
  ].filter(Boolean).join('\n\n').trim();
  const contentHash = hashText(content);

  if (!useForAi || !allowedStatuses.has(status) || !content) {
    await restPatch(supabaseUrl, serviceRoleKey, 'instructions', {
      id: `eq.${instructionId}`,
      org_id: `eq.${authContext.orgId}`,
    }, {
      ai_index_status: 'skipped',
      ai_index_updated_at: now,
      ai_index_error: !useForAi
        ? null
        : !allowedStatuses.has(status)
        ? 'فقط دستورالعمل‌های تایید شده یا ابلاغ شده برای هوش مصنوعی استفاده می‌شوند.'
        : 'متنی برای آماده‌سازی هوش مصنوعی وجود ندارد.',
      ai_content_hash: contentHash,
      updated_at: now,
    });
    return json(200, {
      success: true,
      processed: 0,
      failed: 0,
      message: !useForAi
        ? 'استفاده از این دستورالعمل برای هوش مصنوعی غیرفعال است.'
        : 'این دستورالعمل در وضعیت قابل استفاده برای هوش مصنوعی نیست.',
    });
  }

  const embeddingRuntime = await resolveEmbeddingRuntime(supabaseUrl, serviceRoleKey, settings);
  if (!embeddingRuntime?.model) {
    return json(400, { success: false, message: 'مدل بردارسازی (Embedding) فعال در کاتالوگ مدل‌های هوش مصنوعی پیدا نشد.' });
  }
  const providerConfig = await resolveAiModelConnection(embeddingRuntime.model, supabaseUrl, serviceRoleKey);
  const chunks = splitTextIntoAiChunks(content, 1200).slice(0, 40);
  let processed = 0;
  let failed = 0;
  const insertRows: Record<string, any>[] = [];

  for (const [index, chunkContent] of chunks.entries()) {
    const baseRow: Record<string, any> = {
      org_id: authContext.orgId,
      document_id: null,
      chunk_index: index,
      content: chunkContent,
      content_hash: hashText(chunkContent),
      token_estimate: Math.ceil(chunkContent.length / 4),
      status: 'active',
      allowed_user_ids: allowedUserIds,
      allowed_role_ids: allowedRoleIds,
      source_kind: 'instruction',
      source_module_id: 'instructions',
      source_record_id: instructionId,
      source_target_module_ids: moduleIds,
      metadata: {
        document_title: title,
        document_type: 'module_instruction',
        source_kind: 'instruction',
        source_module_id: 'instructions',
        source_record_id: instructionId,
        instruction_status: status,
        department: String(instruction?.department || '').trim() || null,
        module_ids: moduleIds,
        tags,
      },
    };
    try {
      const embeddingResult = await callEmbeddings(providerConfig, chunkContent.slice(0, 8000), embeddingRuntime.model);
      insertRows.push({
        ...baseRow,
        embedding: `[${embeddingResult.embedding.join(',')}]`,
        embedding_model: embeddingRuntime.model,
        embedding_dimension: embeddingRuntime.dimensions,
        embedding_status: 'ready',
        embedding_updated_at: now,
        embedding_error: null,
      });
      processed += 1;
      await recordAiUsageLedger(supabaseUrl, serviceRoleKey, authContext, {
        capability: 'embedding',
        provider: embeddingRuntime.provider || providerConfig.provider,
        model: embeddingRuntime.model,
        modelCatalog: embeddingRuntime.catalogRow,
        requestId: embeddingResult.requestId,
        usageMetadata: embeddingResult.usageMetadata,
        metadata: { source: 'instruction_embedding', instruction_id: instructionId, chunk_index: index },
      });
    } catch (error: any) {
      failed += 1;
      insertRows.push({
        ...baseRow,
        embedding_status: 'failed',
        embedding_error: String(error?.message || error).slice(0, 500),
        embedding_updated_at: now,
      });
    }
  }

  if (insertRows.length > 0) {
    await restInsert(supabaseUrl, serviceRoleKey, 'document_chunks', insertRows);
  }

  const finalStatus = failed > 0 ? 'failed' : processed > 0 ? 'ready' : 'skipped';
  await restPatch(supabaseUrl, serviceRoleKey, 'instructions', {
    id: `eq.${instructionId}`,
    org_id: `eq.${authContext.orgId}`,
  }, {
    ai_index_status: finalStatus,
    ai_index_updated_at: now,
    ai_index_error: failed > 0 ? `${failed} بخش آماده نشد.` : null,
    ai_content_hash: contentHash,
    updated_at: now,
  });

  return json(200, {
    success: true,
    processed,
    failed,
    message: failed > 0
      ? `بازسازی انجام شد، اما ${failed.toLocaleString('fa-IR')} بخش خطا داشت.`
      : `دستورالعمل برای هوش مصنوعی آماده شد؛ ${processed.toLocaleString('fa-IR')} بخش ساخته شد.`,
  });
};

const handleRebuildJobDescriptionAiContext = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  if (!canRebuildJobDescriptionAiContext(authContext)) {
    return json(403, { success: false, message: 'دسترسی بازسازی شرح شغل برای هوش مصنوعی را ندارید.' });
  }
  const jobDescriptionId = normalizeId(body?.jobDescriptionId || body?.job_description_id);
  if (!isUuid(jobDescriptionId)) return json(400, { success: false, message: 'شناسه شرح شغل معتبر نیست.' });

  const settings = await ensureOrgAiSettings(supabaseUrl, serviceRoleKey, authContext);
  await assertAiCapabilityEnabled(supabaseUrl, serviceRoleKey, authContext, settings, 'document_analysis');

  const rows = await restSelect(supabaseUrl, serviceRoleKey, 'job_descriptions', {
    org_id: `eq.${authContext.orgId}`,
    id: `eq.${jobDescriptionId}`,
    select: 'id,org_id,name,system_code,job_goal,job_responsibilities,job_duties,job_requirements,behavioral_traits,career_path,performance_kpi,competency_ksa,role_relationships,salary_calculation_notes,job_description_notes,tags,use_for_ai,assignee_id,assignee_type,assignee_role_id',
    limit: 1,
  });
  const jobDescription = rows[0] || null;
  if (!jobDescription) return json(404, { success: false, message: 'شرح شغل در این سازمان پیدا نشد.' });

  const perm = getModulePermission(authContext?.permissions, 'job_descriptions');
  if (!canAccessAssignedRecord(jobDescription, authContext, getRecordScope(perm), perm)) {
    return json(403, { success: false, message: 'دسترسی به این شرح شغل را ندارید.' });
  }

  await restDelete(supabaseUrl, serviceRoleKey, 'document_chunks', {
    org_id: `eq.${authContext.orgId}`,
    source_kind: 'eq.job_description',
    source_module_id: 'eq.job_descriptions',
    source_record_id: `eq.${jobDescriptionId}`,
  });

  const now = new Date().toISOString();
  const useForAi = jobDescription?.use_for_ai === true;
  const tags = Array.isArray(jobDescription?.tags)
    ? jobDescription.tags.map((item: any) => String(item || '').trim()).filter(Boolean)
    : [];
  const title = String(jobDescription?.name || '').trim() || 'شرح شغل بدون عنوان';
  const content = [
    `عنوان شرح شغل: ${title}`,
    jobDescription?.system_code ? `کد سیستمی: ${String(jobDescription.system_code).trim()}` : '',
    tags.length ? `برچسب‌ها: ${tags.join('، ')}` : '',
    jobDescription?.job_goal ? `هدف:\n${String(jobDescription.job_goal).trim()}` : '',
    jobDescription?.job_responsibilities ? `مسئولیت‌ها:\n${String(jobDescription.job_responsibilities).trim()}` : '',
    jobDescription?.job_duties ? `شرح وظایف:\n${String(jobDescription.job_duties).trim()}` : '',
    jobDescription?.job_requirements ? `شرایط احراز:\n${String(jobDescription.job_requirements).trim()}` : '',
    jobDescription?.behavioral_traits ? `ویژگی‌های رفتاری:\n${String(jobDescription.behavioral_traits).trim()}` : '',
    jobDescription?.career_path ? `مسیر ارتقا:\n${String(jobDescription.career_path).trim()}` : '',
    jobDescription?.performance_kpi ? `شاخص‌های ارزیابی عملکرد:\n${String(jobDescription.performance_kpi).trim()}` : '',
    jobDescription?.competency_ksa ? `نظام شایستگی:\n${String(jobDescription.competency_ksa).trim()}` : '',
    jobDescription?.role_relationships ? `ارتباط با سایر نقش‌ها:\n${String(jobDescription.role_relationships).trim()}` : '',
    jobDescription?.salary_calculation_notes ? `محاسبه حقوق:\n${String(jobDescription.salary_calculation_notes).trim()}` : '',
    jobDescription?.job_description_notes ? `توضیحات تکمیلی:\n${String(jobDescription.job_description_notes).trim()}` : '',
  ].filter(Boolean).join('\n\n').trim();
  const contentHash = hashText(content);

  if (!useForAi || !content) {
    await restPatch(supabaseUrl, serviceRoleKey, 'job_descriptions', {
      id: `eq.${jobDescriptionId}`,
      org_id: `eq.${authContext.orgId}`,
    }, {
      ai_index_status: 'skipped',
      ai_index_updated_at: now,
      ai_index_error: !useForAi ? null : 'متنی برای آماده‌سازی هوش مصنوعی وجود ندارد.',
      ai_content_hash: contentHash,
      updated_at: now,
    });
    return json(200, {
      success: true,
      processed: 0,
      failed: 0,
      message: !useForAi
        ? 'استفاده از این شرح شغل برای هوش مصنوعی غیرفعال است.'
        : 'متنی برای آماده‌سازی هوش مصنوعی وجود ندارد.',
    });
  }

  const embeddingRuntime = await resolveEmbeddingRuntime(supabaseUrl, serviceRoleKey, settings);
  if (!embeddingRuntime?.model) {
    return json(400, { success: false, message: 'مدل بردارسازی (Embedding) فعال در کاتالوگ مدل‌های هوش مصنوعی پیدا نشد.' });
  }
  const providerConfig = await resolveAiModelConnection(embeddingRuntime.model, supabaseUrl, serviceRoleKey);
  const chunks = splitTextIntoAiChunks(content, 1200).slice(0, 40);
  let processed = 0;
  let failed = 0;
  const insertRows: Record<string, any>[] = [];

  for (const [index, chunkContent] of chunks.entries()) {
    const baseRow: Record<string, any> = {
      org_id: authContext.orgId,
      document_id: null,
      chunk_index: index,
      content: chunkContent,
      content_hash: hashText(chunkContent),
      token_estimate: Math.ceil(chunkContent.length / 4),
      status: 'active',
      allowed_user_ids: [],
      allowed_role_ids: [],
      source_kind: 'job_description',
      source_module_id: 'job_descriptions',
      source_record_id: jobDescriptionId,
      source_target_module_ids: ['job_descriptions', 'employees'],
      metadata: {
        document_title: title,
        document_type: 'job_description',
        source_kind: 'job_description',
        source_module_id: 'job_descriptions',
        source_record_id: jobDescriptionId,
        tags,
      },
    };
    try {
      const embeddingResult = await callEmbeddings(providerConfig, chunkContent.slice(0, 8000), embeddingRuntime.model);
      insertRows.push({
        ...baseRow,
        embedding: `[${embeddingResult.embedding.join(',')}]`,
        embedding_model: embeddingRuntime.model,
        embedding_dimension: embeddingRuntime.dimensions,
        embedding_status: 'ready',
        embedding_updated_at: now,
        embedding_error: null,
      });
      processed += 1;
      await recordAiUsageLedger(supabaseUrl, serviceRoleKey, authContext, {
        capability: 'embedding',
        provider: embeddingRuntime.provider || providerConfig.provider,
        model: embeddingRuntime.model,
        modelCatalog: embeddingRuntime.catalogRow,
        requestId: embeddingResult.requestId,
        usageMetadata: embeddingResult.usageMetadata,
        metadata: { source: 'job_description_embedding', job_description_id: jobDescriptionId, chunk_index: index },
      });
    } catch (error: any) {
      failed += 1;
      insertRows.push({
        ...baseRow,
        embedding_status: 'failed',
        embedding_error: String(error?.message || error).slice(0, 500),
        embedding_updated_at: now,
      });
    }
  }

  if (insertRows.length > 0) {
    await restInsert(supabaseUrl, serviceRoleKey, 'document_chunks', insertRows);
  }

  const finalStatus = failed > 0 ? 'failed' : processed > 0 ? 'ready' : 'skipped';
  await restPatch(supabaseUrl, serviceRoleKey, 'job_descriptions', {
    id: `eq.${jobDescriptionId}`,
    org_id: `eq.${authContext.orgId}`,
  }, {
    ai_index_status: finalStatus,
    ai_index_updated_at: now,
    ai_index_error: failed > 0 ? `${failed} بخش آماده نشد.` : null,
    ai_content_hash: contentHash,
    updated_at: now,
  });

  return json(200, {
    success: true,
    processed,
    failed,
    message: failed > 0
      ? `بازسازی انجام شد، اما ${failed.toLocaleString('fa-IR')} بخش خطا داشت.`
      : `شرح شغل برای هوش مصنوعی آماده شد؛ ${processed.toLocaleString('fa-IR')} بخش ساخته شد.`,
  });
};

const handleAnalyzeMbtiAssessment = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  if (!canAnalyzeMbtiAssessment(authContext)) {
    return json(403, { success: false, message: 'دسترسی تحلیل هوشمند تست شخصیت‌شناسی را ندارید.' });
  }
  const assessmentId = normalizeId(body?.mbtiAssessmentId || body?.mbti_assessment_id);
  if (!isUuid(assessmentId)) return json(400, { success: false, message: 'شناسه تست معتبر نیست.' });

  const modulePerm = getModulePermission(authContext?.permissions, 'mbti_assessments');
  if (!canViewModule(modulePerm)) {
    return json(403, { success: false, message: 'دسترسی مشاهده تست شخصیت‌شناسی را ندارید.' });
  }
  const [assessment] = await restSelect(supabaseUrl, serviceRoleKey, 'mbti_assessments', {
    org_id: `eq.${authContext.orgId}`,
    id: `eq.${assessmentId}`,
    select: 'id,org_id,respondent_name,position_title,related_employee_id,related_applicant_id,related_job_description_id,mbti_type,result_status,ei_score_e,ei_score_i,sn_score_s,sn_score_n,tf_score_t,tf_score_f,jp_score_j,jp_score_p,consent_given,ai_analysis_status',
    limit: 1,
  });
  if (!assessment || !canAccessAssignedRecord(assessment, authContext, getRecordScope(modulePerm), modulePerm)) {
    return json(404, { success: false, message: 'این تست در سازمان شما پیدا نشد یا مجاز نیست.' });
  }
  if (assessment.consent_given !== true) {
    return json(400, { success: false, message: 'تا پیش از ثبت رضایت پاسخ‌دهنده، تحلیل هوشمند قابل انجام نیست.' });
  }
  if (assessment.result_status !== 'ready') {
    return json(400, { success: false, message: 'برای تحلیل هوشمند، همه پرسش‌های اصلی باید کامل و نتیجه قابل محاسبه باشد.' });
  }

  const [settings, planContext] = await Promise.all([
    ensureOrgAiSettings(supabaseUrl, serviceRoleKey, authContext),
    loadTenantAiPlanContext(supabaseUrl, serviceRoleKey, authContext),
  ]);
  const hasMbtiAnalysisPlanSetting = Object.prototype.hasOwnProperty.call(planContext?.features || {}, 'mbti_ai_analysis');
  if (hasMbtiAnalysisPlanSetting && !truthyPlanFeature(planContext?.features?.mbti_ai_analysis)) {
    return json(403, { success: false, message: 'ویژگی تحلیل هوشمند تست شخصیت‌شناسی در پلن این سازمان فعال نیست.' });
  }
  await assertAiCapabilityEnabled(supabaseUrl, serviceRoleKey, authContext, settings, 'document_analysis');

  const employeeId = normalizeId(assessment.related_employee_id);
  const applicantId = normalizeId(assessment.related_applicant_id);
  const explicitJobDescriptionId = normalizeId(assessment.related_job_description_id);
  const [employeeRows, applicantRows] = await Promise.all([
    employeeId ? restSelect(supabaseUrl, serviceRoleKey, 'employees', {
      org_id: `eq.${authContext.orgId}`,
      id: `eq.${employeeId}`,
      select: 'id,job_title,job_description_id',
      limit: 1,
    }) : Promise.resolve([]),
    applicantId ? restSelect(supabaseUrl, serviceRoleKey, 'recruitment_applicants', {
      org_id: `eq.${authContext.orgId}`,
      id: `eq.${applicantId}`,
      select: 'id,position_title',
      limit: 1,
    }) : Promise.resolve([]),
  ]);
  const employee = employeeRows[0] || null;
  const applicant = applicantRows[0] || null;
  const jobDescriptionId = explicitJobDescriptionId || normalizeId(employee?.job_description_id);
  const jobDescriptionRows = jobDescriptionId ? await restSelect(supabaseUrl, serviceRoleKey, 'job_descriptions', {
    org_id: `eq.${authContext.orgId}`,
    id: `eq.${jobDescriptionId}`,
    select: 'id,name,job_goal,job_responsibilities,job_duties,job_requirements,behavioral_traits,competency_ksa,role_relationships,performance_kpi',
    limit: 1,
  }) : [];
  const jobDescription = jobDescriptionRows[0] || null;
  const positionTitle = String(applicant?.position_title || employee?.job_title || assessment.position_title || jobDescription?.name || '').trim();
  const jobContext = [
    positionTitle ? `عنوان جایگاه: ${positionTitle}` : 'عنوان جایگاه ثبت نشده است.',
    jobDescription?.job_goal ? `هدف نقش: ${String(jobDescription.job_goal).slice(0, 1200)}` : '',
    jobDescription?.job_responsibilities ? `مسئولیت‌ها: ${String(jobDescription.job_responsibilities).slice(0, 1600)}` : '',
    jobDescription?.job_duties ? `وظایف: ${String(jobDescription.job_duties).slice(0, 1600)}` : '',
    jobDescription?.job_requirements ? `شرایط احراز: ${String(jobDescription.job_requirements).slice(0, 1200)}` : '',
    jobDescription?.behavioral_traits ? `ویژگی‌های رفتاری تعریف‌شده: ${String(jobDescription.behavioral_traits).slice(0, 1000)}` : '',
    jobDescription?.competency_ksa ? `شایستگی‌ها: ${String(jobDescription.competency_ksa).slice(0, 1200)}` : '',
  ].filter(Boolean).join('\n\n');

  const scores = [
    `E/I: E=${assessment.ei_score_e}، I=${assessment.ei_score_i}`,
    `S/N: S=${assessment.sn_score_s}، N=${assessment.sn_score_n}`,
    `T/F: T=${assessment.tf_score_t}، F=${assessment.tf_score_f}`,
    `J/P: J=${assessment.jp_score_j}، P=${assessment.jp_score_p}`,
  ].join('\n');
  const preferenceProfile = [
    assessment.ei_score_e === assessment.ei_score_i ? 'دریافت انرژی: متعادل میان تعامل و تمرکز فردی' : `دریافت انرژی: ${assessment.ei_score_e > assessment.ei_score_i ? 'گرایش بیشتر به تعامل و بیان بیرونی' : 'گرایش بیشتر به تمرکز فردی و درون‌نگری'}`,
    assessment.sn_score_s === assessment.sn_score_n ? 'دریافت اطلاعات: متعادل میان جزئیات و امکان‌ها' : `دریافت اطلاعات: ${assessment.sn_score_s > assessment.sn_score_n ? 'گرایش بیشتر به واقعیت‌ها و جزئیات' : 'گرایش بیشتر به الگوها و امکان‌های آینده'}`,
    assessment.tf_score_t === assessment.tf_score_f ? 'تصمیم‌گیری: متعادل میان منطق و اثر بر افراد' : `تصمیم‌گیری: ${assessment.tf_score_t > assessment.tf_score_f ? 'گرایش بیشتر به منطق و معیارهای روشن' : 'گرایش بیشتر به ارزش‌ها و اثر تصمیم بر افراد'}`,
    assessment.jp_score_j === assessment.jp_score_p ? 'شیوه کار: متعادل میان ساختار و انعطاف' : `شیوه کار: ${assessment.jp_score_j > assessment.jp_score_p ? 'گرایش بیشتر به ساختار و جمع‌بندی' : 'گرایش بیشتر به انعطاف و باز نگه‌داشتن گزینه‌ها'}`,
  ].join('\n');
  const prompt = [
    'برای یک گزارش توسعه‌ای منابع انسانی به فارسی تحلیل بنویس.',
    'این داده‌ها یک خودارزیابی غیررسمی مبتنی بر ترجیح‌های MBTI هستند، نه آزمون تشخیصی یا ابزار معتبر انتخاب استخدام.',
    'هرگز از واژه‌های مناسب/نامناسب برای استخدام، رتبه، امتیاز پذیرش، تشخیص روان‌شناختی یا نتیجه قطعی استفاده نکن.',
    'نتیجه را فقط برای خودشناسی، گفت‌وگوی سازنده، شیوه ارتباط و رشد در نقش شغلی تفسیر کن؛ تفاوت‌ها را ارزشمند و وابسته به موقعیت بدان.',
    'ساختار پاسخ: «جمع‌بندی ترجیح‌ها»، «همکاری و ارتباط در نقش»، «شرایط کمک‌کننده برای رشد»، «پرسش‌های پیشنهادی برای گفت‌وگو». هر بخش کوتاه و عملی باشد.',
    '',
    `کد چهارحرفی (اگر همه محورهایش غالب باشند): ${assessment.mbti_type || 'تشکیل نشده؛ دست‌کم یک محور متعادل است.'}`,
    `پروفایل ترجیح‌ها:\n${preferenceProfile}`,
    `امتیازها:\n${scores}`,
    '',
    `زمینه شغلی:\n${jobContext}`,
  ].join('\n');

  await restPatch(supabaseUrl, serviceRoleKey, 'mbti_assessments', {
    id: `eq.${assessmentId}`,
    org_id: `eq.${authContext.orgId}`,
  }, {
    ai_analysis_status: 'processing',
    ai_analysis_error: null,
    updated_at: new Date().toISOString(),
  });
  try {
    const providerConfig = await resolveProviderConfig(supabaseUrl, serviceRoleKey, authContext, 'document_analysis');
    const result = await callChatCompletions(providerConfig, [
      { role: 'system', content: 'تو یک دستیار توسعه سازمانی محتاط هستی. فقط بر داده‌های داده‌شده تکیه کن و محدودیت‌های اخلاقی درخواست را رعایت کن.' },
      { role: 'user', content: prompt },
    ], {
      maxTokens: 1100,
      safetyIdentifier: `org_${authContext.orgId}_user_${authContext.userId}_mbti_${assessmentId}`,
    });
    const analysis = String(result.content || '').trim();
    if (!analysis) throw new Error('هوش مصنوعی متن قابل نمایش برنگرداند.');
    await restPatch(supabaseUrl, serviceRoleKey, 'mbti_assessments', {
      id: `eq.${assessmentId}`,
      org_id: `eq.${authContext.orgId}`,
    }, {
      ai_analysis: analysis,
      ai_analysis_status: 'ready',
      ai_analysis_error: null,
      ai_analysis_at: new Date().toISOString(),
      ai_analysis_model: result.model || providerConfig.model || null,
      updated_at: new Date().toISOString(),
    });
    await recordAiUsageLedger(supabaseUrl, serviceRoleKey, authContext, {
      capability: 'document_analysis',
      provider: result.provider,
      model: result.model,
      requestId: result.requestId,
      usageMetadata: result.usageMetadata,
      metadata: { source: 'mbti_assessment_report', mbti_assessment_id: assessmentId },
    });
    return json(200, { success: true, analysis, model: result.model || providerConfig.model || null });
  } catch (error: any) {
    const failure = shortenProviderError(String(error?.message || error || 'mbti_analysis_failed'));
    await restPatch(supabaseUrl, serviceRoleKey, 'mbti_assessments', {
      id: `eq.${assessmentId}`,
      org_id: `eq.${authContext.orgId}`,
    }, {
      ai_analysis_status: 'failed',
      ai_analysis_error: failure.slice(0, 1000),
      updated_at: new Date().toISOString(),
    }).catch(() => []);
    throw error;
  }
};

const handleProposeNote = async (supabaseUrl: string, serviceRoleKey: string, authContext: any, body: any) => {
  const userMessage = String(body?.message || '').trim() || 'برای این رکورد یک یادداشت کوتاه و کاربردی پیشنهاد بده.';
  const pageContext = await buildPermittedPageContext(supabaseUrl, serviceRoleKey, authContext, {
    ...(body?.context || {}),
    mode: 'record',
  });

  if (!pageContext.permitted || !pageContext.moduleId || !pageContext.recordId || pageContext.records.length === 0) {
    return json(403, { success: false, message: 'برای پیشنهاد یادداشت باید روی یک رکورد قابل دسترس باشید.' });
  }

  const [knowledgeChunks, companyContext, providerConfig] = await Promise.all([
    fetchKnowledgeChunks(supabaseUrl, serviceRoleKey, authContext, userMessage, { moduleId: pageContext.moduleId, agentKeys: ['lead_orchestrator'] }),
    loadCompanyContext(supabaseUrl, serviceRoleKey, authContext),
    resolveProviderConfig(supabaseUrl, serviceRoleKey, authContext),
  ]);
  const thread = await ensureThread(supabaseUrl, serviceRoleKey, authContext, {
    threadId: body?.threadId || null,
    title: `یادداشت ${pageContext.moduleId}`,
    pageContext,
    provider: providerConfig.provider,
    model: providerConfig.model,
  });

  const aiResult = await callChatCompletions(providerConfig, [
    {
      role: 'system',
      content:
        `${buildTenantAssistantIdentity(companyContext)} بر اساس Context مجاز، فقط متن یک یادداشت فارسی کوتاه، روشن و قابل ثبت روی رکورد بسازید. هیچ توضیح اضافه، عنوان، نقل قول یا markdown ننویسید.`,
    },
    {
      role: 'user',
      content: JSON.stringify({
        request: userMessage,
        context: {
          summary: pageContext.summary,
          moduleId: pageContext.moduleId,
          recordId: pageContext.recordId,
          record: pageContext.records[0],
        },
        knowledge: knowledgeChunks.map((chunk) => ({
          title: chunk?.metadata?.document_title || null,
          content: String(chunk?.content || '').slice(0, 900),
        })),
      }),
    },
  ], { temperature: 0.25, maxTokens: 360 });

  const noteContent = String(aiResult.content || '').replace(/^["'`]+|["'`]+$/g, '').trim();
  if (!noteContent) throw new Error('Provider متن یادداشت معتبری برنگرداند.');

  const userAiMessage = await insertAiMessage(supabaseUrl, serviceRoleKey, authContext, {
    thread_id: thread.id,
    role: 'user',
    content: userMessage,
    provider: providerConfig.provider,
    model: providerConfig.model,
    metadata: {
      context_key: buildContextKey(pageContext.context || {}),
      context_summary: pageContext.summary,
      attachments: normalizeIntakeAttachments([...(body?.metadata?.attachments || []), ...(Array.isArray(body?.files) ? body.files : [body?.file]).filter(Boolean)]),
      input_kind: 'propose_note',
      module_id: pageContext.moduleId,
      record_id: pageContext.recordId,
    },
  });

  const assistantMessage = await insertAiMessage(supabaseUrl, serviceRoleKey, authContext, {
    thread_id: thread.id,
    role: 'assistant',
    content: noteContent,
    provider: aiResult.provider,
    model: aiResult.model,
    metadata: {
      source: 'propose_note',
      context_key: buildContextKey(pageContext.context || {}),
      context_summary: pageContext.summary,
      usage: aiResult.usageMetadata,
      avalai_request_id: aiResult.requestId || null,
      module_id: pageContext.moduleId,
      record_id: pageContext.recordId,
    },
  });

  const actionRows = await restInsert(supabaseUrl, serviceRoleKey, 'ai_action_logs', [{
    org_id: authContext.orgId,
    thread_id: thread.id,
    action_type: 'send_note',
    status: 'proposed',
    module_id: pageContext.moduleId,
    record_id: pageContext.recordId,
    proposed_payload: {
      module_id: pageContext.moduleId,
      record_id: pageContext.recordId,
      content: noteContent,
      mention_user_ids: [authContext.userId],
      mention_role_ids: [],
      source_type: 'ai',
      author_name: AI_AUTHOR_NAME,
      provider: aiResult.provider,
      model: aiResult.model,
    },
    result: {},
    created_by: authContext.userId,
  }]);
  const action = actionRows[0] || null;

  await restPatch(supabaseUrl, serviceRoleKey, 'ai_threads', { id: `eq.${thread.id}`, org_id: `eq.${authContext.orgId}` }, {
    updated_at: new Date().toISOString(),
    provider: aiResult.provider,
    model: aiResult.model,
    context_type: getContextKind(pageContext.context || {}),
    module_id: pageContext.moduleId || null,
    record_id: pageContext.recordId || null,
    metadata: {
      ...(thread?.metadata || {}),
      route: pageContext.context?.route || null,
      summary: pageContext.summary || null,
      context_kind: getContextKind(pageContext.context || {}),
      context_label: buildThreadContextLabel(pageContext),
      context: pageContext.context || null,
      module_id: pageContext.moduleId || null,
      record_id: pageContext.recordId || null,
      last_activity_kind: 'propose_note',
      last_message_preview: noteContent.slice(0, 300),
      last_action_log_id: action?.id || null,
    },
  });

  await recordAiUsageLedger(supabaseUrl, serviceRoleKey, authContext, {
    threadId: thread.id,
    messageId: assistantMessage?.id || null,
    requestId: aiResult.requestId,
    capability: 'record_chat',
    provider: aiResult.provider,
    model: aiResult.model,
    usageMetadata: aiResult.usageMetadata,
    metadata: { source: 'propose_note', action_log_id: action?.id || null, user_message_id: userAiMessage?.id || null },
  });

  return json(200, {
    success: true,
    threadId: thread.id,
    proposedAction: {
      id: action?.id || null,
      actionType: 'send_note',
      moduleId: pageContext.moduleId,
      recordId: pageContext.recordId,
      content: noteContent,
      status: 'proposed',
    },
  });
};

  return {
    handleEmbedDocumentChunks,
    handleRebuildInstructionAiContext,
    handleRebuildJobDescriptionAiContext,
    handleAnalyzeMbtiAssessment,
    handleProposeNote,
  };
};
