import { sharedRestSelect, canViewModuleWithPlan, normalizeId } from './ai-grounding.ts';
import type { AgentDataModule } from './ai-agent-data.ts';
import { reportDigits } from './report-field-presentation.ts';

export type PendingWorkflowOperation = {
  operation: 'create' | 'update' | 'duplicate';
  workflowId?: string | null;
  sourceWorkflowId?: string | null;
  name: string;
  description?: string | null;
  module_id: string;
  module_ids?: string[] | null;
  module_label?: string | null;
  trigger_type: 'on_create' | 'on_upsert' | 'interval';
  execution_mode?: 'first_match' | 'every_match';
  interval_value?: number | null;
  interval_unit?: 'hour' | 'day' | 'week' | 'month' | null;
  interval_at?: string | null;
  interval_day_condition?: string | null;
  interval_days_after_holiday?: number | null;
  interval_allowed_from_hour?: number | null;
  interval_allowed_to_hour?: number | null;
  batch_size?: number | null;
  conditions_all: any[];
  conditions_any: any[];
  actions: any[];
  is_active: boolean;
  summaryLines: string[];
  agentKey: 'project_process';
};

const SAAS_BLOCKED_MODULES = new Set([
  'saas_orgs',
  'saas_users',
  'saas_demo_requests',
  'saas_user_announcements',
  'saas_support_tickets',
  'saas_local_installations',
]);

const SAAS_ONLY_ACTION_TYPES = new Set([
  'send_saas_invoice',
  'apply_saas_invoice_access',
]);

const ALLOWED_ACTION_TYPES = new Set([
  'send_message',
  'send_note',
  'send_note_sms',
  'send_web_form_link',
  'send_sms',
  'send_instagram_message',
  'reply_instagram_comment',
  'send_whatsapp_message',
  'send_email',
  'run_ai_prompt',
  'send_bot_message',
  'update_record',
  'update_related_record',
  'lock_record',
  'request_approval',
  'condition_branch',
  'switch_branch',
  'execute_workflow',
  'send_to_next_stages',
  'send_to_specific_stage',
  'create_standalone_record',
  'create_related_record',
  'copy_process_template',
  'execute_process',
  'activate_next_process_stage',
  'activate_specific_process_stage',
  'publish_story',
]);

const TRIGGER_LABELS_FA: Record<string, string> = {
  on_create: 'وقتی رکورد جدید ایجاد شد',
  on_upsert: 'وقتی رکورد ایجاد یا به‌روز شد',
  interval: 'بر اساس بازه زمانی',
};

const ACTION_LABELS_FA: Record<string, string> = {
  send_message: 'ارسال پیام',
  send_note: 'ثبت یادداشت',
  send_note_sms: 'یادداشت و پیامک',
  send_web_form_link: 'ارسال لینک وب‌فرم',
  send_sms: 'ارسال پیامک',
  send_instagram_message: 'ارسال پیام اینستاگرام',
  reply_instagram_comment: 'پاسخ به کامنت اینستاگرام',
  send_whatsapp_message: 'ارسال پیام واتساپ',
  send_email: 'ارسال ایمیل',
  run_ai_prompt: 'اجرای پرامپت هوش مصنوعی',
  send_bot_message: 'ارسال پیام در گروه بات',
  update_record: 'به‌روزرسانی رکورد',
  update_related_record: 'ویرایش رکورد مرتبط',
  lock_record: 'قفل کردن رکورد',
  request_approval: 'درخواست تایید',
  condition_branch: 'شرط اگر / وگرنه (IF / Else)',
  switch_branch: 'چندمسیره شرطی (Switch)',
  execute_workflow: 'اجرای گردش کار دیگر',
  send_to_next_stages: 'ارسال به مراحل بعد',
  send_to_specific_stage: 'ارسال به مرحله خاص',
  create_standalone_record: 'ایجاد رکورد مستقل',
  create_related_record: 'ایجاد رکورد مرتبط',
  copy_process_template: 'کپی الگوی فرآیند',
  execute_process: 'اجرای خودکار فرآیند',
  activate_next_process_stage: 'فعال کردن مرحله بعدی',
  activate_specific_process_stage: 'فعال کردن مرحله فرآیند',
  publish_story: 'انتشار استوری',
};

export const WORKFLOW_AGENT_SCHEMA_KNOWLEDGE = [
  'ساختار به‌روز گردش کارها و اتوماسیون فرآیندهای تازه سیستم:',
  '- هر نود علاوه بر config تخصصی خود، فیلدهای مشترک `node_title` (عنوان دلخواه)، `disabled` (خاموش/ردکردن موقت)، و `error_policy` (`{ mode: "stop"|"continue"|"retry", retries: 1|2|3, notify_on_error: boolean }`) دارد.',
  '- `condition_branch` (IF/Else): شامل `{ node_title, conditions_all, conditions_any, then_actions, else_actions }`.',
  '- `switch_branch` (چندمسیره شرطی): شامل `{ node_title, cases: [{ id, label, conditions_all, conditions_any, actions }], default_actions }` — برای هر مسیر شرط ورود اختصاصی تعریف می‌شود.',
  '- `request_approval` (درخواست تایید): شامل `{ target_scope, decision_mode: "first_response"|"all_approvers", approver_assignees, approver_fields, override_manager_assignees, allow_edit_while_pending, edit_mode: "disabled"|"role_based"|"specific_fields", editable_fields, require_reject_note, reason, on_approve_actions, on_reject_actions }`.',
  '- `execute_workflow` (اجرای گردش کار دیگر): شامل `{ target_workflow_id, target_workflow_name, target_module_id, ignore_conditions }` (دارای محافظ ضدحلقه).',
  '- `run_ai_prompt` (AI Agent به سبک n8n): شامل `{ agent_key, model_key, include_org_knowledge, ai_context_fields, ai_tools, output_schema_fields, prompt_template, output_mode }`.',
  '- `reply_instagram_comment` فقط برای ماژول `instagram_interaction_events` مجاز است.',
  '- اتوماسیون‌های الگوهای فرآیند از دکمهٔ «اتوماسیون‌ها» در نوار بالای الگوی فرآیند (اتوماسیون‌های جامع + قوانین مراحل) و فعال‌کنندهٔ خودکار در دو حالت کلاسیک و دیاگرام مدیریت می‌شوند.',
].join('\n');

const INTERVAL_UNIT_LABELS_FA: Record<string, string> = {
  hour: 'ساعت',
  day: 'روز',
  week: 'هفته',
  month: 'ماه',
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isUuid = (value: unknown) => UUID_REGEX.test(String(value || '').trim());

export const canViewWorkflowsPermission = (permissions: any): boolean => {
  const perm = permissions?.__workflows || {};
  return perm?.view !== false;
};

export const canEditWorkflowsPermission = (permissions: any): boolean => {
  const perm = permissions?.__workflows || {};
  return canViewWorkflowsPermission(permissions) && perm?.edit !== false;
};

export const isAllowedWorkflowModule = (moduleId: unknown): boolean => {
  const id = String(moduleId || '').trim();
  if (!id) return false;
  if (SAAS_BLOCKED_MODULES.has(id) || id.startsWith('saas_')) return false;
  return true;
};

const normalizeConditions = (list: any): any[] =>
  (Array.isArray(list) ? list : [])
    .filter((c: any) => c && typeof c === 'object' && String(c.field || '').trim() && String(c.operator || '').trim())
    .slice(0, 20)
    .map((c: any, idx: number) => ({
      id: String(c.id || `wf_cond_${Date.now()}_${idx}`),
      field: String(c.field).trim(),
      operator: String(c.operator).trim(),
      ...(c.value !== undefined ? { value: c.value } : {}),
    }));

const normalizeActions = (list: any): any[] =>
  (Array.isArray(list) ? list : [])
    .filter((a: any) => a && typeof a === 'object')
    .slice(0, 12)
    .map((a: any, idx: number) => {
      const type = String(a.type || '').trim();
      if (!type || SAAS_ONLY_ACTION_TYPES.has(type) || !ALLOWED_ACTION_TYPES.has(type)) {
        throw new Error(`نوع اقدام «${type || 'نامشخص'}» در گردش‌کارهای سازمان مجاز نیست.`);
      }
      return {
        id: String(a.id || `wf_act_${Date.now()}_${idx}`),
        type,
        config: a.config && typeof a.config === 'object' ? a.config : {},
      };
    });

export const buildWorkflowProposalSummaryLines = (params: {
  operation: 'create' | 'update' | 'duplicate';
  name: string;
  moduleId: string;
  moduleLabel: string;
  triggerType: string;
  executionMode: string;
  intervalValue?: number | null;
  intervalUnit?: string | null;
  intervalAt?: string | null;
  conditionsAll: any[];
  conditionsAny: any[];
  actions: any[];
  isActive: boolean;
}): string[] => {
  const opLabel = params.operation === 'update'
    ? 'ویرایش گردش‌کار'
    : params.operation === 'duplicate'
      ? 'کپی گردش‌کار'
      : 'ایجاد گردش‌کار جدید';
  const trigBase = TRIGGER_LABELS_FA[params.triggerType] || params.triggerType;
  const trigDetail = params.triggerType === 'interval'
    ? `${trigBase} (هر ${reportDigits(params.intervalValue || 1)} ${INTERVAL_UNIT_LABELS_FA[params.intervalUnit || 'day'] || 'روز'}${params.intervalAt ? ` ساعت ${reportDigits(params.intervalAt)}` : ''})`
    : `${trigBase} (${params.executionMode === 'every_match' ? 'در هر بار تحقق شرط' : 'اولین بار که شرط محقق شود'})`;
  const condTotal = params.conditionsAll.length + params.conditionsAny.length;
  const condText = condTotal > 0
    ? `${reportDigits(condTotal)} شرط فعال (${reportDigits(params.conditionsAll.length)} شرط الزامی، ${reportDigits(params.conditionsAny.length)} شرط جایگزین)`
    : 'بدون شرط (اجرا برای همه رکوردهای ماژول)';
  const actionLabels = params.actions.map((a) => ACTION_LABELS_FA[a.type] || a.type);
  const actionsText = actionLabels.length > 0
    ? `${reportDigits(actionLabels.length)} اقدام: ${actionLabels.join('، ')}`
    : 'بدون اقدام';
  return [
    `${opLabel}: «${params.name}»`,
    `ماژول هدف: ${params.moduleLabel || params.moduleId}`,
    `زمان اجرا: ${trigDetail}`,
    `شرط‌ها: ${condText}`,
    `${actionsText} | وضعیت: ${params.isActive ? 'فعال' : 'غیرفعال'}`,
  ];
};

export const AI_WORKFLOW_TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'list_workflows',
      description: 'فهرست گردش‌کارهای اتوماسیون سازمان (ایجاد، ویرایش، یا زمان‌دار). قبل از ویرایش یا کپی گردش‌کار از این ابزار استفاده کن.',
      parameters: {
        type: 'object',
        properties: {
          moduleId: { type: 'string', description: 'فیلتر بر اساس ماژول هدف' },
          search: { type: 'string', description: 'عبارت جستجو در نام یا توضیح گردش‌کار' },
          isActive: { type: 'boolean', description: 'فیلتر فعال/غیرفعال بودن' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_workflow_definition',
      description: 'دریافت جزئیات کامل یک گردش‌کار (تریگر، بازه زمانی و تعطیلات، شرط‌های AND/OR، و فهرست اقدام‌ها) پیش از ویرایش یا کپی.',
      parameters: {
        type: 'object',
        properties: {
          workflowId: { type: 'string', description: 'شناسه گردش‌کار' },
        },
        required: ['workflowId'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'prepare_workflow',
      description: 'آماده‌سازی کارت پیش‌نمایش و تأیید برای ایجاد، ویرایش یا کپی گردش‌کار. بدون تأیید کاربر تغییری در دیتابیس ذخیره نمی‌شود.',
      parameters: {
        type: 'object',
        properties: {
          operation: { type: 'string', enum: ['create', 'update', 'duplicate'] },
          workflowId: { type: 'string', description: 'در حالت ویرایش: شناسه گردش‌کار فعلی' },
          sourceWorkflowId: { type: 'string', description: 'در حالت کپی: شناسه گردش‌کار مبدأ' },
          name: { type: 'string', description: 'نام فارسی و واضح گردش‌کار' },
          description: { type: 'string' },
          module_id: { type: 'string', description: 'شناسه ماژول اصلی گردش‌کار' },
          module_ids: { type: 'array', items: { type: 'string' } },
          trigger_type: { type: 'string', enum: ['on_create', 'on_upsert', 'interval'] },
          execution_mode: { type: 'string', enum: ['first_match', 'every_match'] },
          interval_value: { type: 'integer', minimum: 1 },
          interval_unit: { type: 'string', enum: ['hour', 'day', 'week', 'month'] },
          interval_at: { type: 'string', description: 'ساعت اجرا به فرمت HH:MM مثلاً 09:00' },
          interval_day_condition: { type: 'string' },
          interval_days_after_holiday: { type: 'integer', minimum: 0 },
          interval_allowed_from_hour: { type: 'integer', minimum: 0, maximum: 23 },
          interval_allowed_to_hour: { type: 'integer', minimum: 0, maximum: 23 },
          batch_size: { type: 'integer', minimum: 1, maximum: 500 },
          conditions_all: { type: 'array', items: { type: 'object' } },
          conditions_any: { type: 'array', items: { type: 'object' } },
          actions: { type: 'array', items: { type: 'object' } },
          is_active: { type: 'boolean' },
        },
        required: ['operation', 'name', 'module_id', 'trigger_type', 'actions'],
        additionalProperties: false,
      },
    },
  },
] as const;

export const executeWorkflowOperation = async (
  supabaseUrl: string,
  serviceRoleKey: string,
  authContext: any,
  input: PendingWorkflowOperation | Record<string, any>,
) => {
  if (!canEditWorkflowsPermission(authContext?.permissions)) {
    throw new Error('شما مجوز ایجاد یا ویرایش گردش‌کارها را ندارید.');
  }
  const op = String(input?.operation || 'create') as 'create' | 'update' | 'duplicate';
  if (!['create', 'update', 'duplicate'].includes(op)) {
    throw new Error('نوع عملیات گردش‌کار معتبر نیست.');
  }
  const moduleId = String(input?.module_id || '').trim();
  const moduleIds = Array.isArray(input?.module_ids)
    ? Array.from(new Set(input.module_ids.map((m: any) => String(m || '').trim()).filter(Boolean)))
    : [moduleId];
  if (!isAllowedWorkflowModule(moduleId) || moduleIds.some((m) => !isAllowedWorkflowModule(m))) {
    throw new Error('ماژول انتخاب‌شده برای گردش‌کار سازمان مجاز نیست.');
  }
  const name = String(input?.name || '').trim();
  if (!name) throw new Error('عنوان گردش‌کار نمی‌تواند خالی باشد.');

  const triggerType = ['on_create', 'on_upsert', 'interval'].includes(String(input?.trigger_type || ''))
    ? String(input.trigger_type) as 'on_create' | 'on_upsert' | 'interval'
    : 'on_upsert';
  const executionMode = input?.execution_mode === 'every_match' ? 'every_match' : 'first_match';
  const conditionsAll = normalizeConditions(input?.conditions_all);
  const conditionsAny = normalizeConditions(input?.conditions_any);
  const actions = normalizeActions(input?.actions);
  if (!actions.length) throw new Error('گردش‌کار باید حداقل یک اقدام معتبر داشته باشد.');

  const payload = {
    module_id: moduleId,
    module_ids: moduleIds,
    name,
    description: input?.description ?? null,
    trigger_type: triggerType,
    execution_mode: executionMode,
    interval_value: triggerType === 'interval' ? Math.max(1, Number(input?.interval_value || 1)) : null,
    interval_unit: triggerType === 'interval' ? (['hour', 'day', 'week', 'month'].includes(String(input?.interval_unit || '')) ? String(input.interval_unit) : 'day') : null,
    interval_at: triggerType === 'interval' ? (String(input?.interval_at || '').trim() || '09:00') : null,
    interval_day_condition: triggerType === 'interval' ? (String(input?.interval_day_condition || 'any').trim() || 'any') : 'any',
    interval_days_after_holiday: triggerType === 'interval' && input?.interval_days_after_holiday != null ? Number(input.interval_days_after_holiday) : null,
    interval_allowed_from_hour: triggerType === 'interval' && input?.interval_allowed_from_hour != null ? Number(input.interval_allowed_from_hour) : null,
    interval_allowed_to_hour: triggerType === 'interval' && input?.interval_allowed_to_hour != null ? Number(input.interval_allowed_to_hour) : null,
    batch_size: triggerType === 'interval' ? Math.max(1, Math.min(500, Number(input?.batch_size || 50))) : null,
    conditions_all: conditionsAll,
    conditions_any: conditionsAny,
    actions,
    is_active: input?.is_active !== false,
    updated_by: authContext.userId,
    updated_at: new Date().toISOString(),
  };

  if (op === 'update') {
    const workflowId = normalizeId(input?.workflowId);
    if (!isUuid(workflowId)) throw new Error('شناسه گردش‌کار برای ویرایش معتبر نیست.');
    const existingRows = await sharedRestSelect(supabaseUrl, serviceRoleKey, 'workflows', {
      id: `eq.${workflowId}`,
      org_id: `eq.${authContext.orgId}`,
      agent_task_config: 'is.null',
      select: 'id,org_id,module_id,module_ids',
      limit: 1,
    });
    const existing = existingRows[0];
    if (!existing || !isAllowedWorkflowModule(existing.module_id)) {
      throw new Error('گردش‌کار موردنظر پیدا نشد یا در محدوده سازمان نیست.');
    }
    const res = await fetch(
      `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/workflows?id=eq.${workflowId}&org_id=eq.${authContext.orgId}`,
      {
        method: 'PATCH',
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify(payload),
      },
    );
    const updated = await res.json().catch(() => []);
    if (!res.ok || !Array.isArray(updated) || !updated[0]?.id) {
      throw new Error('به‌روزرسانی گردش‌کار ناموفق بود.');
    }
    return { operation: op, record: updated[0] };
  }

  const res = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/rest/v1/workflows`, {
    method: 'POST',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify([
      {
        ...payload,
        org_id: authContext.orgId,
        scope_type: 'standard',
        created_by: authContext.userId,
      },
    ]),
  });
  const created = await res.json().catch(() => []);
  if (!res.ok || !Array.isArray(created) || !created[0]?.id) {
    throw new Error('ثبت گردش‌کار جدید ناموفق بود.');
  }
  return { operation: op, record: created[0] };
};

export const createWorkflowToolRuntime = (ctx: {
  supabaseUrl: string;
  serviceRoleKey: string;
  authContext: any;
  grounding: any;
  selectedAgents: string[];
  accessModules: AgentDataModule[];
}) => {
  if (ctx.grounding?.freeChatMode || !Array.isArray(ctx.selectedAgents) || ctx.selectedAgents.length === 0) {
    return null;
  }
  const projectAgentState = ctx.grounding?.agentStates?.project_process;
  const projectAgentRunnable = !projectAgentState || (projectAgentState.canUse && projectAgentState.canView && projectAgentState.canChat);
  const canUseFromLead = ctx.selectedAgents.includes('lead_orchestrator') && projectAgentRunnable;
  const isProjectAgent = ctx.selectedAgents.includes('project_process') && projectAgentRunnable;
  if (!isProjectAgent && !canUseFromLead) {
    return null;
  }

  const canViewWorkflows = canViewWorkflowsPermission(ctx.authContext?.permissions);
  const canEditWorkflows = canEditWorkflowsPermission(ctx.authContext?.permissions);
  const moduleById = new Map<string, AgentDataModule>((ctx.accessModules || []).map((m) => [m.id, m]));
  const pendingOperations: PendingWorkflowOperation[] = [];
  const runtimeTools = canViewWorkflows
    ? (AI_WORKFLOW_TOOL_DEFS as unknown as any[]).filter((t) => canEditWorkflows || t?.function?.name !== 'prepare_workflow')
    : [];

  return {
    tools: runtimeTools,
    pendingOperations,
    execute: async (name: string, args: any) => {
      if (!canViewWorkflows) {
        return { success: false, message: 'نقش کاربری شما مجوز مشاهده گردش‌کارها را ندارد.' };
      }

      if (name === 'list_workflows') {
        const rows = await sharedRestSelect(ctx.supabaseUrl, ctx.serviceRoleKey, 'workflows', {
          org_id: `eq.${ctx.authContext.orgId}`,
          agent_task_config: 'is.null',
          ...(args?.moduleId ? { module_id: `eq.${String(args.moduleId).trim()}` } : {}),
          ...(typeof args?.isActive === 'boolean' ? { is_active: `eq.${args.isActive}` } : {}),
          select: 'id,module_id,module_ids,name,description,trigger_type,execution_mode,conditions_all,conditions_any,actions,is_active,scope_type,updated_at',
          order: 'updated_at.desc',
          limit: 80,
        });
        const searchTerm = String(args?.search || '').trim().toLowerCase();
        const visible = rows
          .filter((r: any) => isAllowedWorkflowModule(r.module_id))
          .filter((r: any) => canViewModuleWithPlan(ctx.grounding?.planContext, ctx.authContext?.permissions, String(r.module_id || '')))
          .filter((r: any) => !searchTerm || `${r.name || ''} ${r.description || ''}`.toLowerCase().includes(searchTerm))
          .slice(0, 35);

        return {
          success: true,
          canEditWorkflows,
          total: visible.length,
          workflows: visible.map((r: any) => ({
            id: r.id,
            name: r.name,
            description: r.description || null,
            module_id: r.module_id,
            module_label: moduleById.get(r.module_id)?.label || r.module_id,
            trigger_type: r.trigger_type,
            trigger_label: TRIGGER_LABELS_FA[r.trigger_type] || r.trigger_type,
            execution_mode: r.execution_mode || 'first_match',
            is_active: r.is_active !== false,
            conditions_count: (Array.isArray(r.conditions_all) ? r.conditions_all.length : 0) + (Array.isArray(r.conditions_any) ? r.conditions_any.length : 0),
            actions_count: Array.isArray(r.actions) ? r.actions.length : 0,
            action_labels: (Array.isArray(r.actions) ? r.actions : []).map((a: any) => ACTION_LABELS_FA[a?.type] || a?.type),
            updated_at: r.updated_at,
          })),
        };
      }

      if (name === 'get_workflow_definition') {
        const workflowId = normalizeId(args?.workflowId);
        if (!isUuid(workflowId)) throw new Error('شناسه گردش‌کار معتبر نیست.');
        const rows = await sharedRestSelect(ctx.supabaseUrl, ctx.serviceRoleKey, 'workflows', {
          id: `eq.${workflowId}`,
          org_id: `eq.${ctx.authContext.orgId}`,
          agent_task_config: 'is.null',
          select: '*',
          limit: 1,
        });
        const wf = rows[0];
        if (!wf || !isAllowedWorkflowModule(wf.module_id)) {
          return { success: false, message: 'گردش‌کار پیدا نشد یا دسترسی به آن مجاز نیست.' };
        }
        return {
          success: true,
          canEditWorkflows,
          workflow: {
            id: wf.id,
            name: wf.name,
            description: wf.description || null,
            module_id: wf.module_id,
            module_ids: Array.isArray(wf.module_ids) ? wf.module_ids : [wf.module_id],
            module_label: moduleById.get(wf.module_id)?.label || wf.module_id,
            trigger_type: wf.trigger_type,
            execution_mode: wf.execution_mode || 'first_match',
            interval_value: wf.interval_value,
            interval_unit: wf.interval_unit,
            interval_at: wf.interval_at,
            interval_day_condition: wf.interval_day_condition,
            interval_days_after_holiday: wf.interval_days_after_holiday,
            interval_allowed_from_hour: wf.interval_allowed_from_hour,
            interval_allowed_to_hour: wf.interval_allowed_to_hour,
            batch_size: wf.batch_size,
            conditions_all: Array.isArray(wf.conditions_all) ? wf.conditions_all : [],
            conditions_any: Array.isArray(wf.conditions_any) ? wf.conditions_any : [],
            actions: Array.isArray(wf.actions) ? wf.actions : [],
            is_active: wf.is_active !== false,
          },
        };
      }

      if (name === 'prepare_workflow') {
        if (!canEditWorkflows) {
          return { readyForApproval: false, message: 'نقش کاربری شما مجوز ایجاد یا ویرایش گردش‌کار را ندارد.' };
        }
        const op = String(args?.operation || 'create') as 'create' | 'update' | 'duplicate';
        let sourceWf: any = null;
        if (op === 'update' || op === 'duplicate') {
          const refId = normalizeId(op === 'update' ? args?.workflowId : (args?.sourceWorkflowId || args?.workflowId));
          if (!isUuid(refId)) return { readyForApproval: false, message: 'شناسه گردش‌کار مبدأ معتبر نیست.' };
          const rows = await sharedRestSelect(ctx.supabaseUrl, ctx.serviceRoleKey, 'workflows', {
            id: `eq.${refId}`,
            org_id: `eq.${ctx.authContext.orgId}`,
            agent_task_config: 'is.null',
            select: '*',
            limit: 1,
          });
          sourceWf = rows[0];
          if (!sourceWf || !isAllowedWorkflowModule(sourceWf.module_id)) {
            return { readyForApproval: false, message: 'گردش‌کار مبدأ پیدا نشد یا دسترسی به آن مجاز نیست.' };
          }
        }
        const moduleId = String(args?.module_id || sourceWf?.module_id || '').trim();
        if (!isAllowedWorkflowModule(moduleId) || !canViewModuleWithPlan(ctx.grounding?.planContext, ctx.authContext?.permissions, moduleId)) {
          return { readyForApproval: false, message: 'ماژول انتخاب‌شده برای گردش‌کار مجاز نیست.' };
        }
        const title = String(args?.name || '').trim();
        if (!title) return { readyForApproval: false, message: 'عنوان گردش‌کار را مشخص کنید.' };
        const triggerType = (args?.trigger_type || sourceWf?.trigger_type || 'on_upsert') as 'on_create' | 'on_upsert' | 'interval';
        const executionMode = (args?.execution_mode || sourceWf?.execution_mode || 'first_match') as 'first_match' | 'every_match';
        const conditionsAll = normalizeConditions(args?.conditions_all ?? sourceWf?.conditions_all);
        const conditionsAny = normalizeConditions(args?.conditions_any ?? sourceWf?.conditions_any);
        const actions = normalizeActions(args?.actions ?? sourceWf?.actions);
        if (!actions.length) {
          return { readyForApproval: false, message: 'حداقل یک اقدام معتبر برای گردش‌کار لازم است.' };
        }
        const moduleLabel = moduleById.get(moduleId)?.label || moduleId;
        const isActive = args?.is_active !== undefined ? args.is_active !== false : (sourceWf ? sourceWf.is_active !== false : true);
        const intervalValue = triggerType === 'interval' ? Number(args?.interval_value ?? sourceWf?.interval_value ?? 1) : null;
        const intervalUnit = triggerType === 'interval' ? (args?.interval_unit || sourceWf?.interval_unit || 'day') : null;
        const intervalAt = triggerType === 'interval' ? (args?.interval_at || sourceWf?.interval_at || '09:00') : null;

        const pending: PendingWorkflowOperation = {
          operation: op,
          workflowId: op === 'update' ? sourceWf.id : null,
          sourceWorkflowId: op === 'duplicate' ? sourceWf.id : null,
          name: title,
          description: args?.description ?? sourceWf?.description ?? null,
          module_id: moduleId,
          module_ids: Array.isArray(args?.module_ids) ? args.module_ids.map(String) : [moduleId],
          module_label: moduleLabel,
          trigger_type: triggerType,
          execution_mode: executionMode,
          interval_value: intervalValue,
          interval_unit: intervalUnit,
          interval_at: intervalAt,
          interval_day_condition: args?.interval_day_condition ?? sourceWf?.interval_day_condition ?? 'any',
          interval_days_after_holiday: args?.interval_days_after_holiday ?? sourceWf?.interval_days_after_holiday ?? null,
          interval_allowed_from_hour: args?.interval_allowed_from_hour ?? sourceWf?.interval_allowed_from_hour ?? null,
          interval_allowed_to_hour: args?.interval_allowed_to_hour ?? sourceWf?.interval_allowed_to_hour ?? null,
          batch_size: args?.batch_size ?? sourceWf?.batch_size ?? 50,
          conditions_all: conditionsAll,
          conditions_any: conditionsAny,
          actions,
          is_active: isActive,
          summaryLines: buildWorkflowProposalSummaryLines({
            operation: op,
            name: title,
            moduleId,
            moduleLabel,
            triggerType,
            executionMode,
            intervalValue,
            intervalUnit,
            intervalAt,
            conditionsAll,
            conditionsAny,
            actions,
            isActive,
          }),
          agentKey: 'project_process',
        };
        pendingOperations.push(pending);
        return {
          readyForApproval: true,
          operation: op,
          name: title,
          summaryLines: pending.summaryLines,
          message: 'پیش‌نویس گردش‌کار آماده شد؛ فقط پس از تأیید کاربر ذخیره و فعال می‌شود.',
        };
      }

      throw new Error('ابزار گردش‌کار ناشناخته است.');
    },
  };
};
