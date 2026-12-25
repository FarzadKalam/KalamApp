import { compileAgentDataQuery, readAgentDataPage, type AgentDataAccess } from './ai-agent-data.ts';
import { createProcessDataRuntime, sanitizeProcessValue } from './ai-process-data.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID_RE.test(value.trim());

const GOAL_SCOPES = new Set(['personal', 'team']);
const GOAL_PERIODS = new Set(['day', 'week', 'month', 'quarter', 'half_year', 'year']);
const GOAL_METRICS = new Set(['count', 'sum', 'avg']);

const PERIOD_LABELS_FA: Record<string, string> = {
  day: 'روزانه',
  week: 'هفتگی',
  month: 'ماهانه',
  quarter: 'فصلی',
  half_year: 'شش‌ماهه',
  year: 'سالانه',
};

const METRIC_LABELS_FA: Record<string, string> = {
  count: 'تعداد',
  sum: 'جمع',
  avg: 'میانگین',
};

export const resolveGoalManagePermissionsServer = (
  permissions: Record<string, any> | null | undefined,
  moduleId: string,
) => {
  const cleanModule = String(moduleId || '').trim();
  if (!cleanModule) {
    return { canViewGoal: false, canCreateGoal: false, canEditGoal: false };
  }
  const rootPerm = permissions?.__goals || {};
  const modulePerm = permissions?.[cleanModule] || {};
  const moduleFields = modulePerm.fields || {};
  const canViewRoot = rootPerm.view !== false;
  const canEditRoot = canViewRoot && rootPerm.edit !== false;
  const canViewModule = modulePerm.view !== false;
  const canViewGoal = canViewRoot && canViewModule && moduleFields.__goals_view !== false;
  return {
    canViewGoal,
    canCreateGoal: canViewGoal && canEditRoot && moduleFields.__goals_create !== false,
    canEditGoal: canViewGoal && canEditRoot && moduleFields.__goals_edit !== false,
  };
};

const normalizeUuidList = (input: unknown, fieldLabel: string): string[] => {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) throw new Error(`${fieldLabel} باید آرایه باشد.`);
  const out: string[] = [];
  for (const raw of input) {
    const id = String(raw || '').trim();
    if (!id) continue;
    if (!isUuid(id)) throw new Error(`شناسهٔ نامعتبر در ${fieldLabel}.`);
    if (!out.includes(id)) out.push(id);
  }
  return out;
};

const fields = ['module_id','name','description','goal_scope','period_unit','subperiod_unit','metric_type','metric_field_key','date_field_key','target_value','levels_enabled','bronze_value','silver_value','gold_value','assignee_user_ids','assignee_role_ids','conditions_all','conditions_any','config','is_active','created_at','updated_at'];

export const GOAL_DATA_TOOLS = [
  { type: 'function', function: { name: 'read_goal_context',
    description: 'تعریف واقعی اهداف یک ماژول مجاز شامل هدف، دوره، شاخص، شرط‌ها، سطح‌ها و تنظیمات پاداش. moduleId از فهرست ماژول‌های مجاز؛ جزئیات config با recordId و field و path/offset قابل ادامه است.',
    parameters: { type: 'object',properties: { moduleId: { type: 'string' },recordId: { type: 'string' },
      field: { type: 'string' }, path: { type: 'array',items: { type: 'string' },maxItems: 12 },offset: { type: 'integer',minimum: 0 },
      afterId: { type: ['string','null'] },pageSize: { type: 'integer',minimum: 1,maximum: 50 } }, required: ['moduleId'],additionalProperties: false },
  } },
  { type: 'function', function: { name: 'prepare_goal',
    description: 'پیش‌نویس ایجاد یا ویرایش یک هدف فردی یا تیمی برای کارکنان یا نقش‌ها روی یک ماژول مجاز را مطابق با دسترسی __goals آماده می‌کند تا با تأیید کاربر ثبت شود.',
    parameters: {
      type: 'object',
      properties: {
        operation: { type: 'string', enum: ['create', 'update'] },
        moduleId: { type: 'string', description: 'شناسهٔ ماژول مرتبط مثل invoices یا marketing_leads یا tasks' },
        goalId: { type: 'string', description: 'شناسهٔ هدف برای ویرایش (فقط در operation=update)' },
        name: { type: 'string', description: 'عنوان هدف' },
        description: { type: 'string', description: 'توضیح کوتاه هدف (اختیاری)' },
        goalScope: { type: 'string', enum: ['personal', 'team'], description: 'فردی یا تیمی' },
        periodUnit: { type: 'string', enum: ['day', 'week', 'month', 'quarter', 'half_year', 'year'] },
        subperiodUnit: { type: 'string', enum: ['day', 'week', 'month', 'quarter', 'half_year', 'year'] },
        metricType: { type: 'string', enum: ['count', 'sum', 'avg'] },
        metricFieldKey: { type: 'string', description: 'کلید فیلد عددی برای sum یا avg (اختیاری)' },
        dateFieldKey: { type: 'string', description: 'کلید فیلد تاریخ مبنا (پیش‌فرض created_at)' },
        targetValue: { type: 'number', description: 'مقدار عددی هدف' },
        levelsEnabled: { type: 'boolean', description: 'فعال‌بودن سطح‌های برنز/نقره/طلا' },
        bronzeValue: { type: 'number' },
        silverValue: { type: 'number' },
        goldValue: { type: 'number' },
        assigneeUserIds: { type: 'array', items: { type: 'string' }, description: 'شناسه‌های کاربران مسئول (اختیاری)' },
        assigneeRoleIds: { type: 'array', items: { type: 'string' }, description: 'شناسه‌های نقش‌های مسئول (اختیاری)' },
        conditionsAll: { type: 'array', items: { type: 'object' } },
        conditionsAny: { type: 'array', items: { type: 'object' } },
        isActive: { type: 'boolean', description: 'فعال یا غیرفعال بودن هدف' },
      },
      required: ['operation', 'moduleId', 'name'],
      additionalProperties: false,
    },
  } },
];

export const createGoalDataRuntime = (options: {
  access: AgentDataAccess;
  canRead: (moduleId: string) => boolean;
  read: (table: string, params: Record<string, string | number>) => Promise<any[]>;
  fieldAllowed: (moduleId: string, field: string) => boolean;
  permissions?: Record<string, any> | null;
}) => {
  const pendingOperations: any[] = [];
  const execute = async (nameOrArgs: any, maybeArgs?: any) => {
    const toolName = typeof nameOrArgs === 'string' ? nameOrArgs : 'read_goal_context';
    const args = typeof nameOrArgs === 'string' ? (maybeArgs || {}) : (nameOrArgs || {});

    if (toolName === 'prepare_goal') {
      const moduleId = String(args?.moduleId || '').trim();
      if (!moduleId || !options.access.modules.some((m) => m.id === moduleId)) {
        throw new Error('ماژول هدف در محدودهٔ مجاز شما نیست.');
      }
      const perm = resolveGoalManagePermissionsServer(options.permissions, moduleId);
      const operation = String(args?.operation || 'create').trim().toLowerCase();
      if (operation !== 'create' && operation !== 'update') {
        throw new Error('عملیات هدف معتبر نیست.');
      }
      if (operation === 'create' && !perm.canCreateGoal) {
        return { allowed: false, message: 'شما دسترسی ایجاد هدف برای این ماژول را ندارید.' };
      }
      if (operation === 'update' && !perm.canEditGoal) {
        return { allowed: false, message: 'شما دسترسی ویرایش هدف برای این ماژول را ندارید.' };
      }

      const name = String(args?.name || '').trim().slice(0, 200);
      if (!name) throw new Error('عنوان هدف الزامی است.');

      const goalScope = String(args?.goalScope || 'personal').trim().toLowerCase();
      const periodUnit = String(args?.periodUnit || 'month').trim().toLowerCase();
      const subperiodUnit = String(args?.subperiodUnit || 'week').trim().toLowerCase();
      const metricType = String(args?.metricType || 'count').trim().toLowerCase();
      if (!GOAL_SCOPES.has(goalScope)) throw new Error('محدودهٔ هدف باید personal یا team باشد.');
      if (!GOAL_PERIODS.has(periodUnit)) throw new Error('دورهٔ هدف معتبر نیست.');
      if (!GOAL_PERIODS.has(subperiodUnit)) throw new Error('زیردورهٔ هدف معتبر نیست.');
      if (!GOAL_METRICS.has(metricType)) throw new Error('نوع شاخص هدف باید count، sum یا avg باشد.');

      const goalId = String(args?.goalId || '').trim();
      if (operation === 'update') {
        if (!isUuid(goalId)) throw new Error('شناسهٔ هدف برای ویرایش معتبر نیست.');
        const existing = await options.read('goals', {
          id: `eq.${goalId}`,
          org_id: `eq.${options.access.orgId}`,
          module_id: `eq.${moduleId}`,
          select: 'id,name',
          limit: 1,
        }).catch(() => []);
        if (!existing?.length) throw new Error('هدف مورد نظر در این سازمان و ماژول یافت نشد.');
      }

      const targetValue = args?.targetValue === undefined || args?.targetValue === null ? null : Number(args.targetValue);
      if (targetValue !== null && (!Number.isFinite(targetValue) || targetValue < 0)) {
        throw new Error('مقدار هدف باید یک عدد نامنفی معتبر باشد.');
      }
      const levelsEnabled = Boolean(args?.levelsEnabled);
      const parseOptionalNum = (val: unknown, label: string) => {
        if (val === undefined || val === null) return null;
        const n = Number(val);
        if (!Number.isFinite(n) || n < 0) throw new Error(`${label} معتبر نیست.`);
        return n;
      };
      const bronzeValue = parseOptionalNum(args?.bronzeValue, 'مقدار سطح برنز');
      const silverValue = parseOptionalNum(args?.silverValue, 'مقدار سطح نقره');
      const goldValue = parseOptionalNum(args?.goldValue, 'مقدار سطح طلا');
      const assigneeUserIds = normalizeUuidList(args?.assigneeUserIds, 'کاربران مسئول');
      const assigneeRoleIds = normalizeUuidList(args?.assigneeRoleIds, 'نقش‌های مسئول');

      const proposal = {
        operation,
        module_id: moduleId,
        ...(operation === 'update' ? { goal_id: goalId } : {}),
        name,
        description: String(args?.description || '').trim().slice(0, 2000) || null,
        goal_scope: goalScope,
        period_unit: periodUnit,
        subperiod_unit: subperiodUnit,
        metric_type: metricType,
        metric_field_key: String(args?.metricFieldKey || '').trim() || null,
        date_field_key: String(args?.dateFieldKey || 'created_at').trim() || 'created_at',
        target_value: targetValue,
        levels_enabled: levelsEnabled,
        bronze_value: bronzeValue,
        silver_value: silverValue,
        gold_value: goldValue,
        assignee_user_ids: assigneeUserIds,
        assignee_role_ids: assigneeRoleIds,
        conditions_all: Array.isArray(args?.conditionsAll) ? args.conditionsAll : [],
        conditions_any: Array.isArray(args?.conditionsAny) ? args.conditionsAny : [],
        is_active: args?.isActive !== false,
        summaryLines: [
          `${operation === 'update' ? 'ویرایش' : 'ایجاد'} هدف ${goalScope === 'team' ? 'تیمی' : 'فردی'} «${name}» (${PERIOD_LABELS_FA[periodUnit] || periodUnit}، شاخص ${METRIC_LABELS_FA[metricType] || metricType}${targetValue !== null ? `، مقدار هدف ${targetValue.toLocaleString('fa-IR')}` : ''})`,
        ],
      };
      pendingOperations.push(proposal);
      return {
        prepared: true,
        requiresConfirmation: true,
        summary: proposal.summaryLines[0],
        message: 'پیش‌نویس هدف آماده شد و منتظر تأیید کاربر است.',
      };
    }

    if (!options.access.modules.some(module => module.id === args.moduleId) || !options.canRead(args.moduleId)) {
      throw new Error('دسترسی اهداف این ماژول تأیید نشد.');
    }
    const allowed = fields.filter(field => options.fieldAllowed('__goals',field));
    const access: AgentDataAccess = { ...options.access,modules: [{ id: 'goals',table: 'goals',label: 'اهداف',recordScope: 'all',
      fields: allowed.map(key => ({ key,label: key,type: 'json' })),
      viewConditions: { conditions_all: [{ field: 'module_id',operator: 'eq',value: args.moduleId }] } }] };
    const read = async (table: string,params: Record<string,string | number>) => (await options.read(table,params))
      .map(row => sanitizeProcessValue(row,'__goals',options.fieldAllowed));
    if (args.field) return createProcessDataRuntime({ ...options,read,access,fieldAllowed: (_id,field) => options.fieldAllowed('__goals',field) })
      .execute({ moduleId: 'goals',recordId: args.recordId,section: 'field',field: args.field,path: args.path,offset: args.offset,pageSize: args.pageSize });
    // Validate the configured page maximum before the shared bounded reader.
    if (args.pageSize !== undefined && (!Number.isInteger(args.pageSize) || args.pageSize < 1 || args.pageSize > 50)) throw new Error('صفحه اهداف معتبر نیست.');
    const query = { moduleId: 'goals',fields: allowed,pageSize: args.pageSize ?? 20,afterId: args.afterId };
    compileAgentDataQuery(access,query);
    return readAgentDataPage(access,query,read);
  };

  return {
    tools: GOAL_DATA_TOOLS,
    pendingOperations,
    execute,
  };
};

export const executeGoalOperation = async (ctx: {
  supabaseUrl: string;
  serviceRoleKey: string;
  authContext: any;
  proposed: any;
  restSelect: (url: string, key: string, table: string, params: Record<string, any>) => Promise<any[]>;
  restInsert: (url: string, key: string, table: string, rows: any[]) => Promise<any[]>;
  restPatch: (url: string, key: string, table: string, match: Record<string, any>, patch: Record<string, any>) => Promise<any[]>;
}) => {
  const { supabaseUrl, serviceRoleKey, authContext, proposed, restSelect, restInsert, restPatch } = ctx;
  const moduleId = String(proposed?.module_id || '').trim();
  const operation = String(proposed?.operation || 'create').trim().toLowerCase();
  const name = String(proposed?.name || '').trim().slice(0, 200);
  if (!moduleId || !name) {
    return { status: 400, payload: { success: false, message: 'اطلاعات هدف ناقص است.' } };
  }
  const perm = resolveGoalManagePermissionsServer(authContext?.permissions, moduleId);
  const nowIso = new Date().toISOString();
  const goalScope = GOAL_SCOPES.has(proposed?.goal_scope) ? proposed.goal_scope : 'personal';
  const periodUnit = GOAL_PERIODS.has(proposed?.period_unit) ? proposed.period_unit : 'month';
  const subperiodUnit = GOAL_PERIODS.has(proposed?.subperiod_unit) ? proposed.subperiod_unit : 'week';
  const metricType = GOAL_METRICS.has(proposed?.metric_type) ? proposed.metric_type : 'count';

  const rowFields = {
    name,
    description: proposed?.description ?? null,
    goal_scope: goalScope,
    period_unit: periodUnit,
    subperiod_unit: subperiodUnit,
    metric_type: metricType,
    metric_field_key: proposed?.metric_field_key ?? null,
    date_field_key: proposed?.date_field_key || 'created_at',
    target_value: proposed?.target_value ?? null,
    levels_enabled: Boolean(proposed?.levels_enabled),
    bronze_value: proposed?.bronze_value ?? null,
    silver_value: proposed?.silver_value ?? null,
    gold_value: proposed?.gold_value ?? null,
    assignee_user_ids: Array.isArray(proposed?.assignee_user_ids) ? proposed.assignee_user_ids : [],
    assignee_role_ids: Array.isArray(proposed?.assignee_role_ids) ? proposed.assignee_role_ids : [],
    conditions_all: Array.isArray(proposed?.conditions_all) ? proposed.conditions_all : [],
    conditions_any: Array.isArray(proposed?.conditions_any) ? proposed.conditions_any : [],
    is_active: proposed?.is_active !== false,
    updated_by: authContext.userId,
    updated_at: nowIso,
  };

  if (operation === 'update') {
    if (!perm.canEditGoal) {
      return { status: 403, payload: { success: false, message: 'شما دسترسی ویرایش هدف برای این ماژول را ندارید.' } };
    }
    const goalId = String(proposed?.goal_id || '').trim();
    if (!isUuid(goalId)) {
      return { status: 400, payload: { success: false, message: 'شناسهٔ هدف معتبر نیست.' } };
    }
    const existing = await restSelect(supabaseUrl, serviceRoleKey, 'goals', {
      id: `eq.${goalId}`,
      org_id: `eq.${authContext.orgId}`,
      module_id: `eq.${moduleId}`,
      select: 'id',
      limit: 1,
    }).catch(() => []);
    if (!existing?.length) {
      return { status: 404, payload: { success: false, message: 'هدف مورد نظر یافت نشد.' } };
    }
    await restPatch(supabaseUrl, serviceRoleKey, 'goals', {
      id: `eq.${goalId}`,
      org_id: `eq.${authContext.orgId}`,
    }, rowFields);
    return {
      status: 200,
      payload: {
        success: true,
        executed: true,
        goal_id: goalId,
        message: `هدف «${name}» با موفقیت ویرایش شد.`,
      },
    };
  }

  if (!perm.canCreateGoal) {
    return { status: 403, payload: { success: false, message: 'شما دسترسی ایجاد هدف برای این ماژول را ندارید.' } };
  }
  const inserted = await restInsert(supabaseUrl, serviceRoleKey, 'goals', [{
    org_id: authContext.orgId,
    module_id: moduleId,
    ...rowFields,
    created_by: authContext.userId,
    created_at: nowIso,
  }]);
  return {
    status: 200,
    payload: {
      success: true,
      executed: true,
      goal_id: inserted?.[0]?.id || null,
      message: `هدف «${name}» با موفقیت ایجاد شد.`,
    },
  };
};
