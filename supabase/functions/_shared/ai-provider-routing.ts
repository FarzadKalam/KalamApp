import { SELF_HOSTED_VOICE_PROVIDER, isAiRoutingProvider, isModelInAiRouting, type AiRoutingProvider } from './ai-provider-catalog.ts';

export const getAiRoutingCatalogFilter = (provider: AiRoutingProvider): Record<string, string> => provider === 'combined' ? {} : (
  provider === 'legacy'
    ? { id: 'not.like.xingchi::*' }
    : provider === 'avalai'
      ? { or: `(id.not.like.*::*,id.like.${SELF_HOSTED_VOICE_PROVIDER}::*)` }
      : { or: `(id.like.${provider}::*,id.like.${SELF_HOSTED_VOICE_PROVIDER}::*)` }
);

const readRoutingRows = async (url: string, key: string, table: string, filters: Record<string, string>, fetcher = fetch) => {
  const response = await fetcher(`${url.replace(/\/+$/, '')}/rest/v1/${table}?${new URLSearchParams(filters)}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!response.ok) throw new Error('خواندن تنظیمات ارائه‌دهندهٔ هوش مصنوعی ناموفق بود.');
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('پاسخ تنظیمات ارائه‌دهندهٔ هوش مصنوعی معتبر نیست.');
  return rows;
};

export const loadAiRoutingProvider = async (url: string, key: string, fetcher = fetch): Promise<AiRoutingProvider> => {
  const [row] = await readRoutingRows(url, key, 'saas_ai_provider_routing', {
    singleton: 'eq.true', select: 'provider', limit: '1',
  }, fetcher);
  if (!isAiRoutingProvider(row?.provider)) throw new Error('ارائه‌دهندهٔ فعال هوش مصنوعی مشخص نیست.');
  return row.provider;
};

export const centralAiSlotKey = (provider: AiRoutingProvider, slot: string) =>
  provider === 'legacy' ? slot : `${provider}::${slot}`;

export const loadAiRoutingDefaults = async (url: string, key: string, provider: AiRoutingProvider) => {
  const [legacyRows, scopedRows, previousRows] = await Promise.all([
    readRoutingRows(url, key, 'saas_ai_default_models', {
      select: 'slot_key,model_id,reasoning_effort', slot_key: 'not.like.*::*',
    }),
    provider === 'legacy' ? [] : readRoutingRows(url, key, 'saas_ai_default_models', {
      select: 'slot_key,model_id,reasoning_effort', slot_key: `like.${provider}::*`,
    }),
    provider === 'combined' ? readRoutingRows(url, key, 'saas_ai_default_models', {
      select: 'slot_key,model_id,reasoning_effort', slot_key: 'like.avalai::*',
    }) : [],
  ]);
  const models: Record<string, string | null> = {};
  const reasoning: Record<string, string | null> = {};
  const legacyPrimary = legacyRows.find(row => row.slot_key === '__primary_model')?.model_id;
  for (const row of legacyRows) {
    if (row.model_id ? !isModelInAiRouting(row.model_id, provider)
      : provider !== 'legacy' && (!legacyPrimary || !isModelInAiRouting(legacyPrimary, provider))) continue;
    models[row.slot_key] = row.model_id || null;
    reasoning[row.slot_key] = row.reasoning_effort || null;
  }
  for (const row of [...previousRows, ...scopedRows]) {
    const slot = row.slot_key.slice(row.slot_key.indexOf('::') + 2);
    if (row.model_id && !isModelInAiRouting(row.model_id, provider)) continue;
    models[slot] = row.model_id || null;
    reasoning[slot] = row.reasoning_effort || null;
  }
  return { models, reasoning };
};

export const loadOrgAiProviderPreferences = async (url: string, key: string, orgId: string, provider: AiRoutingProvider, scope: string): Promise<any> => {
  if (provider === 'legacy' || !orgId) return null;
  const [row] = await readRoutingRows(url, key, 'org_ai_provider_preferences', {
    org_id: `eq.${orgId}`, provider: `eq.${provider}`, scope: `eq.${scope}`, select: 'preferences', limit: '1',
  });
  if (!row && provider === 'combined') return loadOrgAiProviderPreferences(url, key, orgId, 'avalai', scope);
  return row?.preferences || null;
};

export const loadOrgAiAgentProviderPreferences = async (url: string, key: string, orgId: string, provider: AiRoutingProvider): Promise<Map<string, any>> => {
  if (provider === 'legacy' || !orgId) return new Map<string, any>();
  const rows = await readRoutingRows(url, key, 'org_ai_provider_preferences', {
    org_id: `eq.${orgId}`, provider: `eq.${provider}`, scope: 'like.agent:*', select: 'scope,preferences',
  });
  const previous = provider === 'combined' ? await loadOrgAiAgentProviderPreferences(url, key, orgId, 'avalai') : new Map<string, any>();
  return new Map<string, any>([...previous, ...rows.map(row => [row.scope.slice('agent:'.length), row.preferences] as [string, any])]);
};

export const applyOrgAiProviderPreferences = (settings: any, preferences: any, provider: AiRoutingProvider) => {
  if (!settings || provider === 'legacy') return settings;
  const legacyModels = Object.entries(settings.selected_models || {})
    .filter(([, model]) => typeof model === 'string' && isModelInAiRouting(model, provider));
  const legacyReasoning = settings.metadata?.reasoning_efforts || {};
  return {
    ...settings,
    selected_models: preferences?.selected_models || Object.fromEntries(legacyModels),
    metadata: {
      ...settings.metadata,
      reasoning_efforts: preferences?.reasoning_efforts || Object.fromEntries(
        legacyModels.map(([slot]) => [slot, legacyReasoning[slot]]),
      ),
    },
  };
};

export const applyAiAgentProviderPreferences = (config: any, preferences: any, provider: AiRoutingProvider) => {
  if (!config || provider === 'legacy') return config;
  const modelFor = (field: 'model_override' | 'fast_model_override') => {
    const model = preferences ? preferences[field] : config[field];
    return typeof model === 'string' && isModelInAiRouting(model, provider) ? model : null;
  };
  const model = modelFor('model_override');
  return {
    ...config, model_override: model, fast_model_override: modelFor('fast_model_override'),
    policy_json: {
      ...config.policy_json,
      reasoning_effort: preferences ? preferences.reasoning_effort : model ? config.policy_json?.reasoning_effort : null,
    },
  };
};
