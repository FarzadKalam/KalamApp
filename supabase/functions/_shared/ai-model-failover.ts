// In-memory TTL circuit breaker and chat model failover selector for AaaS reliability.

export const DEFAULT_DEGRADED_TTL_MS = 5 * 60 * 1000;

type DegradedEntry = {
  degradedUntil: number;
  reason: string;
  failures: number;
};

const degradedModels = new Map<string, DegradedEntry>();

const normalizeModelId = (modelId: unknown): string => String(modelId || '').trim();

export const isModelDegraded = (modelId: string, now = Date.now()): boolean => {
  const key = normalizeModelId(modelId);
  if (!key) return false;
  const entry = degradedModels.get(key);
  if (!entry) return false;
  if (now >= entry.degradedUntil) {
    degradedModels.delete(key);
    return false;
  }
  return true;
};

export const markModelDegraded = (
  modelId: string,
  reason: string,
  ttlMs = DEFAULT_DEGRADED_TTL_MS,
  now = Date.now(),
): void => {
  const key = normalizeModelId(modelId);
  if (!key) return;
  const prev = degradedModels.get(key);
  const failures = (prev && now < prev.degradedUntil ? prev.failures : 0) + 1;
  const duration = Math.max(1_000, ttlMs);
  degradedModels.set(key, {
    degradedUntil: now + duration,
    reason: String(reason || 'transient_outage').slice(0, 240),
    failures,
  });
};

export const clearModelDegraded = (modelId: string): void => {
  const key = normalizeModelId(modelId);
  if (!key) return;
  degradedModels.delete(key);
};

export const resetModelCircuitBreaker = (): void => {
  degradedModels.clear();
};

export const isProviderCreditExhaustedError = (
  status: number | null | undefined,
  message?: string | null,
): boolean => {
  if (status === 402) return true;
  const msg = String(message || '').trim();
  return /credit (?:is )?(?:insufficient|exhausted)|insufficient[_ ]credit|not enough credit|don'?t have enough credit|top up your (?:wallet|account)|insufficient[_ ]quota|billing.*hard.*limit|payment required/i.test(msg);
};

export const isFailoverEligibleProviderError = (
  status: number | null | undefined,
  message?: string | null,
): boolean => {
  const msg = String(message || '').trim();
  if (/context[_ ]length|maximum context|context window|too many tokens|prompt.*too long/i.test(msg)) {
    return false;
  }
  if (/abort(?:ed)?|cancelled|canceled/i.test(msg) && status !== 408 && status !== 504) {
    return false;
  }
  if (isProviderCreditExhaustedError(status, msg)) {
    return true;
  }
  if (status === 400 || status === 401 || status === 403) {
    return false;
  }
  if (status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  return /could not (?:access|complete)|model.*(?:not available|unavailable|not found|does not exist|overloaded)|در دسترس نیست|temporarily unavailable|service unavailable/i.test(msg);
};

const NON_CHAT_MODEL_RE = /(?:^|[-_:/])(image|imagen|video|sora|veo|audio|tts|stt|whisper|transcribe|embed|embedding|moderation|realtime)(?:$|[-_:/])/i;

const isChatEligibleCatalogRow = (row: any): boolean => {
  if (!row || row.is_active === false) return false;
  const id = normalizeModelId(row.id);
  if (!id || id.startsWith('tazesystem::')) return false;
  if (NON_CHAT_MODEL_RE.test(id)) return false;
  const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const apiRoute = String(meta.api_route || '').trim().toLowerCase();
  if (apiRoute && !['chat', 'chat_completions', 'responses', 'messages'].includes(apiRoute)) {
    return false;
  }
  return true;
};

const modelPreferenceRank = (modelId: string): number => {
  const lower = modelId.toLowerCase();
  if (/opus/.test(lower)) return 90; // Avoid jumping to ultra-expensive Opus unless nothing else exists.
  if (/claude-sonnet|sonnet/.test(lower)) return 10;
  if (/claude-haiku|haiku/.test(lower)) return 15;
  if (/gpt-6-luna/.test(lower)) return 20;
  if (/deepseek-v4/.test(lower)) return 25;
  if (/gemini-/.test(lower)) return 30;
  return 50;
};

export const pickFallbackChatModels = (params: {
  primaryModel: string;
  capability: string;
  catalogRows: any[];
  orgAiSettings?: any;
  saasDefaults?: Record<string, string>;
  maxCandidates?: number;
  now?: number;
}): string[] => {
  const {
    primaryModel,
    capability,
    catalogRows,
    orgAiSettings,
    saasDefaults,
    maxCandidates = 2,
    now = Date.now(),
  } = params;
  const primary = normalizeModelId(primaryModel);
  const eligibleRows = (Array.isArray(catalogRows) ? catalogRows : []).filter(isChatEligibleCatalogRow);
  const eligibleById = new Map<string, any>();
  for (const row of eligibleRows) {
    const id = normalizeModelId(row.id);
    if (id && !eligibleById.has(id)) eligibleById.set(id, row);
  }

  const ordered: string[] = [];
  const seen = new Set<string>([primary]);
  const pushIfValid = (rawId: unknown, allowOpus = false) => {
    const id = normalizeModelId(rawId);
    if (!id || seen.has(id) || !eligibleById.has(id)) return;
    if (isModelDegraded(id, now)) return;
    if (!allowOpus && /opus/i.test(id)) return;
    seen.add(id);
    ordered.push(id);
  };

  // 1) Configured defaults (skip Opus in first pass)
  pushIfValid(saasDefaults?.[capability]);
  pushIfValid(saasDefaults?.__primary_model);
  pushIfValid(orgAiSettings?.selected_models?.__primary_model);

  const providerKeyOf = (id: string): string => {
    const idx = id.indexOf('::');
    return idx > 0 ? id.slice(0, idx).toLowerCase() : 'avalai';
  };
  const primaryProvider = providerKeyOf(primary);

  // 2) Healthy non-Opus chat models sorted by cost/quality preference
  const sortedRows = [...eligibleRows].sort((a, b) => (
    modelPreferenceRank(normalizeModelId(a.id)) - modelPreferenceRank(normalizeModelId(b.id))
  ));
  for (const row of sortedRows) {
    pushIfValid(row.id, false);
  }

  // Ensure at least one healthy cross-provider non-Opus candidate is within the returned window
  // so provider-wide credit exhaustion (e.g. Tars 402) can immediately fail over to another provider.
  const limit = Math.max(0, maxCandidates);
  if (limit > 0 && ordered.length > limit && !ordered.slice(0, limit).some((id) => providerKeyOf(id) !== primaryProvider)) {
    const crossProvider = ordered.find((id) => providerKeyOf(id) !== primaryProvider);
    if (crossProvider) {
      const top = ordered.slice(0, limit);
      top[limit - 1] = crossProvider;
      return top;
    }
  }

  // 3) Last resort: allow Opus if no other healthy chat candidate exists
  if (ordered.length === 0) {
    pushIfValid(saasDefaults?.[capability], true);
    pushIfValid(saasDefaults?.__primary_model, true);
    pushIfValid(orgAiSettings?.selected_models?.__primary_model, true);
    for (const row of sortedRows) {
      pushIfValid(row.id, true);
    }
  }

  return ordered.slice(0, limit);
};
