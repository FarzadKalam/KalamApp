// Zero-dependency OpenTelemetry-friendly / Langfuse observability tracer for AI agents.
// Fire-and-forget flush with strict redaction and timeout so tracing NEVER breaks or slows user turns.

export type TraceObservationLevel = 'DEBUG' | 'DEFAULT' | 'WARNING' | 'ERROR';

export type LangfuseConfig = {
  publicKey: string;
  secretKey: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

export type AiTraceInit = {
  traceId?: string;
  name: string;
  orgId: string;
  userId?: string | null;
  threadId?: string | null;
  agentKey?: string | null;
  sessionId?: string | null;
  tags?: string[];
  metadata?: Record<string, unknown>;
  langfuse?: LangfuseConfig | null;
};

export type TraceSpanRecord = {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  durationMs: number;
  level: TraceObservationLevel;
  statusMessage?: string;
  input?: unknown;
  output?: unknown;
  metadata?: Record<string, unknown>;
};

export type TraceGenerationRecord = {
  id: string;
  name: string;
  model: string;
  provider?: string;
  startTime: string;
  endTime: string;
  durationMs: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  costIrt?: number;
  level: TraceObservationLevel;
  statusMessage?: string;
  metadata?: Record<string, unknown>;
};

export type AiTraceSummary = {
  traceId: string;
  name: string;
  orgId: string;
  agentKey: string | null;
  durationMs: number;
  spanCount: number;
  generationCount: number;
  toolCallCount: number;
  totalTokens: number;
  totalCostIrt: number;
  errorCount: number;
  spans: Array<{ name: string; durationMs: number; level: TraceObservationLevel }>;
};

const SENSITIVE_KEY_RE = /(authorization|apikey|api_key|secret|password|token|cookie|credential|private_key)/i;

export const redactTraceValue = (value: unknown, depth = 0): unknown => {
  if (depth > 4) return '[truncated]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.length > 600 ? `${value.slice(0, 600)}…` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactTraceValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    let count = 0;
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (count >= 30) {
        out._truncated = true;
        break;
      }
      out[key] = SENSITIVE_KEY_RE.test(key) ? '[REDACTED]' : redactTraceValue(val, depth + 1);
      count += 1;
    }
    return out;
  }
  return String(value).slice(0, 200);
};

export const readLangfuseConfigFromEnv = (): LangfuseConfig | null => {
  const envGet = (key: string): string => {
    try {
      const denoEnv = (globalThis as { Deno?: { env?: { get?: (k: string) => string | undefined } } }).Deno?.env;
      if (denoEnv?.get) return String(denoEnv.get(key) || '').trim();
    } catch { /* ignore */ }
    try {
      const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
      if (procEnv) return String(procEnv[key] || '').trim();
    } catch { /* ignore */ }
    return '';
  };

  const publicKey = envGet('LANGFUSE_PUBLIC_KEY');
  const secretKey = envGet('LANGFUSE_SECRET_KEY');
  if (!publicKey || !secretKey) return null;
  const baseUrl = envGet('LANGFUSE_BASE_URL') || 'https://cloud.langfuse.com';
  return { publicKey, secretKey, baseUrl: baseUrl.replace(/\/+$/, ''), timeoutMs: 2500 };
};

const encodeBasicAuth = (user: string, pass: string): string => {
  const raw = `${user}:${pass}`;
  if (typeof btoa === 'function') return btoa(raw);
  return raw;
};

export const createAiTrace = (init: AiTraceInit) => {
  const traceId = init.traceId || crypto.randomUUID();
  const startedAtMs = Date.now();
  const startedAtIso = new Date(startedAtMs).toISOString();
  const spans: TraceSpanRecord[] = [];
  const generations: TraceGenerationRecord[] = [];
  let toolCallCount = 0;

  const langfuseConfig = init.langfuse !== undefined ? init.langfuse : readLangfuseConfigFromEnv();

  const startSpan = (name: string, input?: unknown, metadata?: Record<string, unknown>) => {
    const id = crypto.randomUUID();
    const startMs = Date.now();
    const startTime = new Date(startMs).toISOString();
    let ended = false;
    return {
      id,
      end: (output?: unknown, level: TraceObservationLevel = 'DEFAULT', statusMessage?: string) => {
        if (ended) return;
        ended = true;
        const endMs = Date.now();
        spans.push({
          id,
          name,
          startTime,
          endTime: new Date(endMs).toISOString(),
          durationMs: Math.max(0, endMs - startMs),
          level,
          ...(statusMessage ? { statusMessage: statusMessage.slice(0, 300) } : {}),
          ...(input !== undefined ? { input: redactTraceValue(input) } : {}),
          ...(output !== undefined ? { output: redactTraceValue(output) } : {}),
          ...(metadata ? { metadata: redactTraceValue(metadata) as Record<string, unknown> } : {}),
        });
      },
    };
  };

  const recordGeneration = (entry: {
    name: string;
    model: string;
    provider?: string;
    startTime?: string;
    durationMs: number;
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
    costIrt?: number;
    level?: TraceObservationLevel;
    statusMessage?: string;
    metadata?: Record<string, unknown>;
  }) => {
    const endMs = Date.now();
    const durationMs = Math.max(0, Math.round(entry.durationMs));
    const startTime = entry.startTime || new Date(endMs - durationMs).toISOString();
    generations.push({
      id: crypto.randomUUID(),
      name: entry.name,
      model: entry.model,
      provider: entry.provider,
      startTime,
      endTime: new Date(endMs).toISOString(),
      durationMs,
      promptTokens: entry.promptTokens,
      completionTokens: entry.completionTokens,
      totalTokens: entry.totalTokens ?? ((entry.promptTokens || 0) + (entry.completionTokens || 0)),
      costIrt: entry.costIrt,
      level: entry.level || 'DEFAULT',
      statusMessage: entry.statusMessage,
      metadata: entry.metadata ? (redactTraceValue(entry.metadata) as Record<string, unknown>) : undefined,
    });
  };

  const observeToolBatch = async <TCall extends { name: string }, TRes>(
    calls: TCall[],
    run: () => Promise<TRes[]>,
  ): Promise<TRes[]> => {
    toolCallCount += calls.length;
    const names = calls.map((c) => c.name);
    const span = startSpan(`tools:${names.join(',')}`, { tools: names, count: calls.length });
    try {
      const results = await run();
      span.end({ count: results.length }, 'DEFAULT');
      return results;
    } catch (error) {
      span.end(undefined, 'ERROR', String((error as { message?: unknown })?.message || 'tool_batch_failed'));
      throw error;
    }
  };

  const getSummary = (): AiTraceSummary => {
    const totalTokens = generations.reduce((acc, g) => acc + (g.totalTokens || 0), 0);
    const totalCostIrt = generations.reduce((acc, g) => acc + (g.costIrt || 0), 0);
    const errorCount =
      spans.filter((s) => s.level === 'ERROR').length
      + generations.filter((g) => g.level === 'ERROR').length;
    return {
      traceId,
      name: init.name,
      orgId: init.orgId,
      agentKey: init.agentKey || null,
      durationMs: Math.max(0, Date.now() - startedAtMs),
      spanCount: spans.length,
      generationCount: generations.length,
      toolCallCount,
      totalTokens,
      totalCostIrt,
      errorCount,
      spans: spans.slice(0, 30).map((s) => ({ name: s.name, durationMs: s.durationMs, level: s.level })),
    };
  };

  const buildLangfuseBatch = () => {
    const nowIso = new Date().toISOString();
    const batch: Array<Record<string, unknown>> = [
      {
        id: crypto.randomUUID(),
        type: 'trace-create',
        timestamp: startedAtIso,
        body: {
          id: traceId,
          name: init.name,
          userId: init.userId || undefined,
          sessionId: init.sessionId || init.threadId || undefined,
          tags: [
            `org:${init.orgId}`,
            ...(init.agentKey ? [`agent:${init.agentKey}`] : []),
            ...(init.tags || []),
          ],
          metadata: redactTraceValue({
            org_id: init.orgId,
            thread_id: init.threadId || null,
            agent_key: init.agentKey || null,
            ...(init.metadata || {}),
          }),
        },
      },
    ];

    for (const s of spans) {
      batch.push({
        id: crypto.randomUUID(),
        type: 'span-create',
        timestamp: nowIso,
        body: {
          id: s.id,
          traceId,
          name: s.name,
          startTime: s.startTime,
          endTime: s.endTime,
          level: s.level,
          statusMessage: s.statusMessage,
          input: s.input,
          output: s.output,
          metadata: s.metadata,
        },
      });
    }

    for (const g of generations) {
      batch.push({
        id: crypto.randomUUID(),
        type: 'generation-create',
        timestamp: nowIso,
        body: {
          id: g.id,
          traceId,
          name: g.name,
          model: g.model,
          startTime: g.startTime,
          endTime: g.endTime,
          level: g.level,
          statusMessage: g.statusMessage,
          usage: {
            input: g.promptTokens || 0,
            output: g.completionTokens || 0,
            total: g.totalTokens || 0,
          },
          metadata: {
            provider: g.provider || null,
            cost_irt: g.costIrt ?? null,
            ...(g.metadata || {}),
          },
        },
      });
    }

    return { batch };
  };

  const flush = async (): Promise<{ sent: boolean; reason?: string }> => {
    if (!langfuseConfig) return { sent: false, reason: 'langfuse_not_configured' };
    const fetchFn = langfuseConfig.fetchImpl || fetch;
    const baseUrl = (langfuseConfig.baseUrl || 'https://cloud.langfuse.com').replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), langfuseConfig.timeoutMs ?? 2500);
    try {
      const res = await fetchFn(`${baseUrl}/api/public/ingestion`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Basic ${encodeBasicAuth(langfuseConfig.publicKey, langfuseConfig.secretKey)}`,
        },
        body: JSON.stringify(buildLangfuseBatch()),
        signal: controller.signal,
      });
      return res.ok ? { sent: true } : { sent: false, reason: `http_${res.status}` };
    } catch {
      return { sent: false, reason: 'network_or_timeout' };
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    traceId,
    startSpan,
    recordGeneration,
    observeToolBatch,
    getSummary,
    buildLangfuseBatch,
    flush,
  };
};
