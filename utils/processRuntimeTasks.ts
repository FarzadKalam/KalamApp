import { getAppRuntimeCached } from './appRuntimeCache';
import { getSelectedOrganizationId } from './organizationContext';

export type ProcessRuntimeTaskContext = {
  runs?: any[];
  stages?: any[];
};

type TaskRequest = {
  recordId: string;
  context: ProcessRuntimeTaskContext;
  resolve: (tasks: any[]) => void;
  reject: (error: unknown) => void;
};

const TASK_CACHE_TTL_MS = 30_000;
const MAX_RECORDS_PER_TASKS_BATCH = 25;
const MAX_CONCURRENT_TASK_BATCHES = 2;
const queues = new Map<string, TaskRequest[]>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

const normalizeText = (value: unknown) => String(value || '').trim();

const normalizeUuid = (value: unknown) => {
  const text = normalizeText(value);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text)
    ? text
    : '';
};

const resolveOrgScope = () => {
  try {
    return normalizeText(getSelectedOrganizationId()) || 'default';
  } catch {
    return 'default';
  }
};

const cacheKey = (moduleId: string, recordId: string, orgScope: string) =>
  `process-runtime-tasks:${moduleId}:${recordId}:${orgScope}`;

const queueKey = (moduleId: string, orgScope: string) =>
  `${moduleId}:${orgScope}`;

const isMissingBatchRpc = (error: any) => {
  const code = normalizeText(error?.code).toUpperCase();
  const message = normalizeText(error?.message || error?.details || error?.hint).toLowerCase();
  return code === '42883'
    || code === 'PGRST202'
    || code === 'PGRST204'
    || message.includes('get_process_runtime_tasks_batch_for_records')
    || message.includes('could not find the function');
};

const isStatementTimeout = (error: any) => {
  const code = normalizeText(error?.code).toUpperCase();
  const message = normalizeText(error?.message || error?.details || error?.hint).toLowerCase();
  return code === '57014' || message.includes('statement timeout');
};

const isTransientPoolError = (error: any) => {
  const code = normalizeText(error?.code).toUpperCase();
  const message = normalizeText(error?.message || error?.details || error?.hint).toLowerCase();
  return code === 'PGRST003'
    || message.includes('connection pool')
    || message.includes('timed out acquiring connection');
};

const runWithConcurrency = async <T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
) => {
  let index = 0;
  const runners = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (index < items.length) {
      const current = index;
      index += 1;
      await worker(items[current]);
    }
  });
  await Promise.all(runners);
};

const readBatchChunkRows = async (
  supabaseClient: any,
  moduleId: string,
  recordIds: string[],
): Promise<any[]> => {
  const { data, error } = await supabaseClient.rpc('get_process_runtime_tasks_batch_for_records', {
    p_module_id: moduleId,
    p_record_ids: recordIds,
  });
  if (!error) {
    return Array.isArray(data)
      ? data
      : data && typeof data === 'object' && Array.isArray(data.records) ? data.records : [];
  }
  if (isStatementTimeout(error) && recordIds.length > 1) {
    const middle = Math.ceil(recordIds.length / 2);
    const left = await readBatchChunkRows(supabaseClient, moduleId, recordIds.slice(0, middle));
    const right = await readBatchChunkRows(supabaseClient, moduleId, recordIds.slice(middle));
    return [...left, ...right];
  }
  throw error;
};

const readBatchRows = async (
  supabaseClient: any,
  moduleId: string,
  recordIds: string[],
): Promise<any[]> => {
  if (recordIds.length <= MAX_RECORDS_PER_TASKS_BATCH) {
    return readBatchChunkRows(supabaseClient, moduleId, recordIds);
  }
  const chunks = Array.from({ length: Math.ceil(recordIds.length / MAX_RECORDS_PER_TASKS_BATCH) }, (_, index) =>
    recordIds.slice(index * MAX_RECORDS_PER_TASKS_BATCH, (index + 1) * MAX_RECORDS_PER_TASKS_BATCH));
  const collected: any[] = [];
  await runWithConcurrency(chunks, MAX_CONCURRENT_TASK_BATCHES, async (chunk) => {
    const rows = await readBatchChunkRows(supabaseClient, moduleId, chunk);
    collected.push(...rows);
  });
  return collected;
};

const collectContextIds = (context: ProcessRuntimeTaskContext) => ({
  taskIds: Array.from(new Set((context.stages || []).map((stage) => normalizeUuid(stage?.task_id)).filter(Boolean))),
  runIds: Array.from(new Set((context.runs || []).map((run) => normalizeUuid(run?.id)).filter(Boolean))),
  stageIds: Array.from(new Set((context.stages || []).flatMap((stage) => [
    normalizeUuid(stage?.id),
    normalizeUuid(stage?.process_run_stage_id),
  ]).filter(Boolean))),
});

const fetchSingle = async (
  supabaseClient: any,
  moduleId: string,
  request: TaskRequest,
) => {
  const ids = collectContextIds(request.context);
  const { data, error } = await supabaseClient.rpc('get_process_runtime_tasks_for_record', {
    p_module_id: moduleId,
    p_record_id: request.recordId,
    p_task_ids: ids.taskIds,
    p_process_run_ids: ids.runIds,
    p_process_run_stage_ids: ids.stageIds,
  });
  if (error) throw error;
  if (Array.isArray(data)) return data;
  return data && typeof data === 'object' && Array.isArray(data.tasks) ? data.tasks : [];
};

const loadFallbackTasks = async (
  supabaseClient: any,
  moduleId: string,
  queue: TaskRequest[],
  tasksByRecord: Map<string, any[]>,
) => {
  // در صورت اشکال RPC batch، اجرای Promise.all برای ده‌ها کارت باعث می‌شود
  // خود fallback pool را اشباع کند. دو درخواست هم‌زمان و یکتا، فشار را محدود می‌کند.
  const uniqueByRecord = new Map<string, TaskRequest>();
  queue.forEach((item) => {
    if (!uniqueByRecord.has(item.recordId)) uniqueByRecord.set(item.recordId, item);
  });
  const uniqueRequests = Array.from(uniqueByRecord.values());
  await runWithConcurrency(uniqueRequests, MAX_CONCURRENT_TASK_BATCHES, async (item) => {
    tasksByRecord.set(item.recordId, await fetchSingle(supabaseClient, moduleId, item));
  });
};

const flush = async (supabaseClient: any, moduleId: string, orgScope: string) => {
  const key = queueKey(moduleId, orgScope);
  const queue = queues.get(key) || [];
  queues.delete(key);
  timers.delete(key);
  if (queue.length === 0) return;

  const uniqueRecordIds = Array.from(new Set(queue.map((item) => item.recordId)));
  const tasksByRecord = new Map<string, any[]>();
  try {
    if (uniqueRecordIds.length === 1) {
      // کارت تکی (مانند ModuleShow) از batch سنگین استفاده نمی‌کند. این مسیر
      // هم همان داده را می‌دهد و هم در صورت خرابی RPC batch، خطای 500 تولید
      // نمی‌کند.
      const item = queue[0];
      tasksByRecord.set(item.recordId, await fetchSingle(supabaseClient, moduleId, item));
    } else {
      const rows = await readBatchRows(supabaseClient, moduleId, uniqueRecordIds);
      rows.forEach((row: any) => {
        const recordId = normalizeText(row?.record_id);
        if (recordId) tasksByRecord.set(recordId, Array.isArray(row?.tasks) ? row.tasks : []);
      });
    }
  } catch (error) {
    // خطای داخلی batch ممکن است به function name اشاره کند ولی «نبودن function»
    // نیست. fallback کنترل‌شدهٔ تک‌کارت هم با schemaهای قدیمی سازگار است و هم
    // از موج درخواست هم‌زمان پس از 500/504 جلوگیری می‌کند.
    if (!isMissingBatchRpc(error) && !isStatementTimeout(error) && !isTransientPoolError(error)) {
      try {
        await loadFallbackTasks(supabaseClient, moduleId, queue, tasksByRecord);
      } catch (fallbackError) {
        queue.forEach((item) => item.reject(fallbackError));
        return;
      }
    } else if (isTransientPoolError(error)) {
      // retry فوریِ هر کارت در اشباع موقت pool، ازدحام را بیشتر می‌کند. پاسخ
      // خالی کوتاه‌مدت cache می‌شود؛ stageها نمایش دارند و بار بعدی پس از TTL
      // اطلاعات فعالیت‌ها را می‌گیرد.
      queue.forEach((item) => item.resolve([]));
      return;
    } else {
      try {
        await loadFallbackTasks(supabaseClient, moduleId, queue, tasksByRecord);
      } catch (fallbackError) {
        queue.forEach((item) => item.reject(fallbackError));
        return;
      }
    }
  }

  queue.forEach((item) => item.resolve(tasksByRecord.get(item.recordId) || []));
};

export const fetchProcessRuntimeTasksForRecord = (
  supabaseClient: any,
  moduleId: string,
  recordId: string,
  context: ProcessRuntimeTaskContext,
  options?: { force?: boolean },
): Promise<any[]> => {
  const normalizedModuleId = normalizeText(moduleId);
  const normalizedRecordId = normalizeUuid(recordId);
  if (!normalizedModuleId || !normalizedRecordId) return Promise.resolve([]);

  const orgScope = resolveOrgScope();
  const key = queueKey(normalizedModuleId, orgScope);
  return getAppRuntimeCached({
    key: cacheKey(normalizedModuleId, normalizedRecordId, orgScope),
    ttlMs: TASK_CACHE_TTL_MS,
    force: options?.force,
    loader: () => new Promise<any[]>((resolve, reject) => {
      const queue = queues.get(key) || [];
      queue.push({ recordId: normalizedRecordId, context, resolve, reject });
      queues.set(key, queue);
      if (!timers.has(key)) {
        timers.set(key, setTimeout(() => {
          void flush(supabaseClient, normalizedModuleId, orgScope);
        }, 0));
      }
    }),
  });
};
