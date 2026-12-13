import { getAppRuntimeCached } from './appRuntimeCache';
import { getSelectedOrganizationId } from './organizationContext';

type ProcessRuntimeBatchRow = {
  record_id?: string | null;
  runs?: any[];
  stages?: any[];
};

type ProcessRuntimeSnapshot = {
  runs: any[];
  stages: any[];
  isSummary?: boolean;
};

export type ProcessRuntimeLoadMode = 'full' | 'summary';

type BatchRequest = {
  recordId: string;
  resolve: (value: ProcessRuntimeSnapshot) => void;
  reject: (error: unknown) => void;
};

const PROCESS_RUNTIME_TTL_MS = 30_000;
// پس از بهینه‌سازی مسیر SQL در phase 657، یک بستهٔ ۲۵ رکوردی کل یک صفحهٔ استاندارد
// لیست را در یک درخواست پوشش می‌دهد و در لیست‌های بزرگ‌تر با هم‌زمانی کنترل‌شده تقسیم می‌شود.
export const MAX_RECORDS_PER_RUNTIME_BATCH = 25;
const MAX_CONCURRENT_RUNTIME_BATCHES = 2;
const batchQueues = new Map<string, BatchRequest[]>();
const batchTimers = new Map<string, ReturnType<typeof setTimeout>>();

const normalizeText = (value: unknown) => String(value || '').trim();

const resolveOrgScope = () => {
  try {
    return normalizeText(getSelectedOrganizationId()) || 'default';
  } catch {
    return 'default';
  }
};

const buildCacheKey = (moduleId: string, recordId: string, mode: ProcessRuntimeLoadMode, orgScope: string) =>
  `process-runtime:${mode}:${normalizeText(moduleId)}:${normalizeText(recordId)}:${orgScope}`;

const buildQueueKey = (moduleId: string, mode: ProcessRuntimeLoadMode, orgScope: string) =>
  `${normalizeText(moduleId)}:${mode}:${orgScope}`;

const normalizeSnapshot = (value: unknown, isSummary = false): ProcessRuntimeSnapshot => {
  const row = value && typeof value === 'object' ? value as ProcessRuntimeBatchRow : {};
  return {
    runs: Array.isArray(row?.runs) ? row.runs : [],
    stages: Array.isArray(row?.stages) ? row.stages : [],
    isSummary,
  };
};

// Postgres cancels a slow statement with SQLSTATE 57014. On single records a
// second attempt may land on warm caches; larger batches split instead of repeating.
export const isStatementTimeoutError = (error: any) => {
  const code = normalizeText(error?.code);
  const message = normalizeText(error?.message || error?.details).toLowerCase();
  return code === '57014' || message.includes('statement timeout') || message.includes('canceling statement');
};

const isMissingBatchRuntimeRpcError = (error: any, functionName: string) => {
  const code = String(error?.code || '').toUpperCase();
  const message = String(error?.message || error?.details || error?.hint || '').toLowerCase();
  return (
    code === '42883'
    || code === 'PGRST202'
    || code === 'PGRST204'
    || message.includes(functionName)
    || message.includes('could not find the function')
  );
};

const readRows = (data: unknown) => (
  Array.isArray(data)
    ? data
    : (data && typeof data === 'object' && Array.isArray((data as any).records) ? (data as any).records : [])
);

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

const chunkIds = (recordIds: string[], chunkSize: number) =>
  Array.from({ length: Math.ceil(recordIds.length / chunkSize) }, (_, index) =>
    recordIds.slice(index * chunkSize, (index + 1) * chunkSize));

const callSingleRuntimeRpcWithRetry = async (
  supabaseClient: any,
  rpcName: string,
  params: Record<string, any>,
) => {
  let result = await supabaseClient.rpc(rpcName, params);
  if (result?.error && isStatementTimeoutError(result.error)) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    result = await supabaseClient.rpc(rpcName, params);
  }
  return result;
};

type BatchExecutionOutcome = {
  snapshots: Map<string, ProcessRuntimeSnapshot>;
  errorsByRecordId: Map<string, unknown>;
  missingRpcError: unknown | null;
};

const executeChunkedBatchRpc = async (
  supabaseClient: any,
  rpcName: string,
  moduleId: string,
  recordIds: string[],
  isSummary: boolean,
): Promise<BatchExecutionOutcome> => {
  const snapshots = new Map<string, ProcessRuntimeSnapshot>();
  const errorsByRecordId = new Map<string, unknown>();
  let missingRpcError: unknown | null = null;

  const processSubBatch = async (subIds: string[]): Promise<void> => {
    if (subIds.length === 0 || missingRpcError) return;

    const { data, error } = subIds.length === 1
      ? await callSingleRuntimeRpcWithRetry(supabaseClient, rpcName, {
          p_module_id: moduleId,
          p_record_ids: subIds,
        })
      : await supabaseClient.rpc(rpcName, {
          p_module_id: moduleId,
          p_record_ids: subIds,
        });

    if (!error) {
      readRows(data).forEach((row: any) => {
        const recordId = normalizeText(row?.record_id);
        if (recordId) snapshots.set(recordId, normalizeSnapshot(row, isSummary));
      });
      subIds.forEach((recordId) => {
        if (!snapshots.has(recordId)) {
          snapshots.set(recordId, { runs: [], stages: [], isSummary });
        }
      });
      return;
    }

    if (isMissingBatchRuntimeRpcError(error, rpcName)) {
      missingRpcError = error;
      return;
    }

    // به‌جای تکرار کورِ یک بستهٔ کند، در صورت timeout بسته را نصف می‌کنیم تا رکوردهای سالم از دست نروند.
    if (isStatementTimeoutError(error) && subIds.length > 1) {
      const middle = Math.ceil(subIds.length / 2);
      await processSubBatch(subIds.slice(0, middle));
      await processSubBatch(subIds.slice(middle));
      return;
    }

    subIds.forEach((recordId) => {
      errorsByRecordId.set(recordId, error);
    });
  };

  const chunks = chunkIds(recordIds, MAX_RECORDS_PER_RUNTIME_BATCH);
  await runWithConcurrency(chunks, MAX_CONCURRENT_RUNTIME_BATCHES, processSubBatch);

  return { snapshots, errorsByRecordId, missingRpcError };
};

const flushBatchQueue = async (
  supabaseClient: any,
  moduleId: string,
  mode: ProcessRuntimeLoadMode,
  orgScope: string,
) => {
  const queueKey = buildQueueKey(moduleId, mode, orgScope);
  const queue = batchQueues.get(queueKey) || [];
  batchQueues.delete(queueKey);
  batchTimers.delete(queueKey);
  if (queue.length === 0) return;

  const recordIds = Array.from(new Set(queue.map((item) => normalizeText(item.recordId)).filter(Boolean)));
  const rpcName = mode === 'summary'
    ? 'get_process_runtime_summary_batch_for_records'
    : 'get_process_runtime_batch_for_records';

  let outcome = await executeChunkedBatchRpc(
    supabaseClient,
    rpcName,
    moduleId,
    recordIds,
    mode === 'summary',
  );

  if (outcome.missingRpcError) {
    if (mode === 'summary') {
      // تا زمان اعمال migration، نمایش ستون‌ها با RPC کامل قبلی به‌صورت بسته‌ای و ایمن سازگار می‌ماند.
      outcome = await executeChunkedBatchRpc(
        supabaseClient,
        'get_process_runtime_batch_for_records',
        moduleId,
        recordIds,
        false,
      );
    }

    if (outcome.missingRpcError || mode === 'full') {
      const fallbackSnapshots = new Map<string, ProcessRuntimeSnapshot>();
      const fallbackErrors = new Map<string, unknown>();
      await runWithConcurrency(recordIds, MAX_CONCURRENT_RUNTIME_BATCHES, async (recordId) => {
        try {
          const { data, error: fallbackError } = await supabaseClient.rpc('get_process_runtime_for_record', {
            p_module_id: moduleId,
            p_record_id: recordId,
          });
          if (fallbackError) throw fallbackError;
          fallbackSnapshots.set(recordId, normalizeSnapshot(data));
        } catch (fallbackError) {
          fallbackErrors.set(recordId, fallbackError);
        }
      });
      outcome = {
        snapshots: fallbackSnapshots,
        errorsByRecordId: fallbackErrors,
        missingRpcError: null,
      };
    }
  }

  queue.forEach((item) => {
    const normalizedId = normalizeText(item.recordId);
    const itemError = outcome.errorsByRecordId.get(normalizedId);
    if (itemError) {
      item.reject(itemError);
      return;
    }
    const cacheKey = buildCacheKey(moduleId, normalizedId, mode, orgScope);
    const snapshot = outcome.snapshots.get(normalizedId) || { runs: [], stages: [], isSummary: mode === 'summary' };
    void getAppRuntimeCached({
      key: cacheKey,
      ttlMs: PROCESS_RUNTIME_TTL_MS,
      force: true,
      loader: async () => snapshot,
    });
    item.resolve(snapshot);
  });
};

export const fetchProcessRuntimeBatchForRecord = async (
  supabaseClient: any,
  moduleId: string,
  recordId: string,
  options?: { force?: boolean; mode?: ProcessRuntimeLoadMode }
): Promise<ProcessRuntimeSnapshot> => {
  const normalizedModuleId = normalizeText(moduleId);
  const normalizedRecordId = normalizeText(recordId);
  if (!normalizedModuleId || !normalizedRecordId) {
    return { runs: [], stages: [] };
  }

  const mode = options?.mode || 'full';
  const orgScope = resolveOrgScope();
  const cacheKey = buildCacheKey(normalizedModuleId, normalizedRecordId, mode, orgScope);
  const queueKey = buildQueueKey(normalizedModuleId, mode, orgScope);
  const enqueue = () => new Promise<ProcessRuntimeSnapshot>((resolve, reject) => {
    const queue = batchQueues.get(queueKey) || [];
    queue.push({ recordId: normalizedRecordId, resolve, reject });
    batchQueues.set(queueKey, queue);
    if (!batchTimers.has(queueKey)) {
      batchTimers.set(
        queueKey,
        setTimeout(() => { void flushBatchQueue(supabaseClient, normalizedModuleId, mode, orgScope); }, 0),
      );
    }
  });

  if (options?.force) return enqueue();

  return getAppRuntimeCached({
    key: cacheKey,
    ttlMs: PROCESS_RUNTIME_TTL_MS,
    loader: enqueue,
  });
};
