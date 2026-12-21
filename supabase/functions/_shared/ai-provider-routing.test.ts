// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tryResolveModelSlot } from './ai-gateway.ts';
import { isModelInAiRouting, isAiRoutingProvider, getAiModelRoute, getAiModelDisplayLabel, SELF_HOSTED_STT_MODEL_ID } from './ai-provider-catalog.ts';
import { applyAiAgentProviderPreferences, applyOrgAiProviderPreferences, centralAiSlotKey, getAiRoutingCatalogFilter, loadAiRoutingDefaults, loadAiRoutingProvider } from './ai-provider-routing.ts';
import { parseAlternateProviderModels, readAiProviderConfig, requestRoutedBackgroundChat, resolveAiModelConnection, resolveAiProviderConnection } from './ai-provider-runtime.ts';
import { bridgeReasoningResponse } from './ai-reasoning-transport.ts';

const database = 'https://provider-routing.example';
const xingchiModel = 'xingchi::gpt-6.1-sol';
const models = ['old-primary', 'old-agent', xingchiModel].map(id => ({
  id, capability_tags: ['dashboard_chat', 'workflow_ai_prompt'],
}));

afterEach(() => vi.unstubAllGlobals());

describe('system-wide AI provider routing', () => {
  it('separates central, organization and agent choices and restores them after switching twice', async () => {
    const centralRows = [
      { slot_key: '__primary_model', model_id: 'old-primary', reasoning_effort: 'low' },
      { slot_key: 'agent:sales_leads', model_id: 'old-agent' },
      { slot_key: centralAiSlotKey('xingchi', '__primary_model'), model_id: xingchiModel, reasoning_effort: 'high' },
    ];
    let activeProvider = 'legacy';
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const url = new URL(input);
      if (url.pathname.endsWith('/saas_ai_provider_routing')) return Response.json([{ provider: activeProvider }]);
      const filter = url.searchParams.get('slot_key');
      expect(url.pathname).toBe('/rest/v1/saas_ai_default_models');
      return Response.json(centralRows.filter(row =>
        filter === 'not.like.*::*' ? !row.slot_key.includes('::') : row.slot_key.startsWith('xingchi::'),
      ));
    }));
    const settings = {
      selected_models: { __primary_model: 'old-primary' },
      metadata: { reasoning_efforts: { __primary_model: 'low' } },
      feature_flags: { image_generation: true },
    };
    const orgScoped = { selected_models: { __primary_model: xingchiModel }, reasoning_efforts: { __primary_model: 'high' } };
    const agent = { agent_key: 'sales_leads', model_override: 'old-agent', policy_json: { reasoning_effort: 'low' } };
    const agentScoped = { model_override: xingchiModel, reasoning_effort: 'high' };
    const resolve = async () => {
      const routing = await loadAiRoutingProvider(database, 'server-key');
      const defaults = await loadAiRoutingDefaults(database, 'server-key', routing);
      const org = applyOrgAiProviderPreferences(settings, orgScoped, routing);
      const routedAgent = applyAiAgentProviderPreferences(agent, agentScoped, routing);
      expect(org.feature_flags).toEqual(settings.feature_flags);
      const result = tryResolveModelSlot({
        slot: 'workflow_ai_prompt',
        catalogRows: models.filter(row => isModelInAiRouting(row.id, routing)),
        orgAiSettings: org,
        saasDefaultModels: defaults.models,
        agentConfig: routedAgent,
        requestedOverride: 'old-primary',
      });
      return [defaults.models.__primary_model, defaults.reasoning.__primary_model, org.selected_models.__primary_model,
        routedAgent.model_override, routedAgent.policy_json.reasoning_effort, result?.model];
    };
    const original = await resolve();
    expect(original).toEqual(['old-primary', 'low', 'old-primary', 'old-agent', 'low', 'old-primary']);
    activeProvider = 'xingchi';
    expect(await resolve()).toEqual([xingchiModel, 'high', xingchiModel, xingchiModel, 'high', xingchiModel]);
    activeProvider = 'legacy';
    expect(await resolve()).toEqual(original);
  });

  it('rejects an old model at the connection boundary and fails closed when routing cannot be read', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json([{ provider: 'xingchi' }]))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', fetcher);
    await expect(resolveAiModelConnection('old-primary', database, 'server-key')).rejects.toThrow('ارائه‌دهندهٔ فعال');
    await expect(resolveAiModelConnection(xingchiModel, database, 'server-key')).rejects.toThrow('خواندن تنظیمات');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

describe('Xingchi Responses API', () => {
  it('discovers text models from the key catalog without importing unrelated media models', () => {
    const models = parseAlternateProviderModels('xingchi', [
      { id: 'gpt-6.1-sol' }, { id: 'gpt-6-astra' }, { id: 'gpt-image-2' }, { id: 'gpt-4o-realtime-preview' },
      { id: 'gpt-4o', endpoints: ['/v1/chat/completions'] },
    ]);
    expect(models.map(row => row.id)).toEqual([xingchiModel, 'xingchi::gpt-6-astra']);
    expect(models[0].provider_capability_hints).toEqual(['tools', 'reasoning']);
  });

  it('sends the bare upstream model to Responses and returns text, tools and usage to background callers', async () => {
    const fetcher = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe('https://api.xingchiapi.com/v1/responses');
      expect(init.redirect).toBe('error');
      expect(new Headers(init.headers).get('x-openai-actor-authorization')).toBe('local-image-extension');
      expect(JSON.parse(String(init.body))).toMatchObject({
        model: 'gpt-6.1-sol', store: false, max_output_tokens: 128,
        input: [{ role: 'user', content: [{ type: 'input_text', text: 'سلام' }] }],
      });
      return Response.json({
        status: 'completed',
        output: [
          { type: 'message', content: [{ type: 'output_text', text: 'سلام' }] },
          { type: 'function_call', call_id: 'call_1', name: 'lookup', arguments: '{}' },
        ],
        usage: { input_tokens: 4, output_tokens: 5, total_tokens: 9 },
      });
    });
    vi.stubGlobal('fetch', fetcher);
    const config = readAiProviderConfig('xingchi', () => undefined);
    const response = await requestRoutedBackgroundChat('xingchi', config.baseUrl, { method: 'POST' }, {
      model: xingchiModel, messages: [{ role: 'user', content: 'سلام' }], max_completion_tokens: 128,
    });
    expect(await response.json()).toMatchObject({
      choices: [{ message: { content: 'سلام', tool_calls: [{ id: 'call_1' }] }, finish_reason: 'tool_calls' }],
      usage: { prompt_tokens: 4, completion_tokens: 5, total_tokens: 9 },
    });
  });

  it('translates a Responses stream into the existing assistant stream contract', async () => {
    const frames = [
      { type: 'response.output_text.delta', delta: 'سلام' },
      { type: 'response.completed', response: {
        status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'سلام' }] }],
        usage: { input_tokens: 2, output_tokens: 1 },
      } },
    ].map(frame => `data: ${JSON.stringify(frame)}\n\n`).join('');
    const response = await bridgeReasoningResponse(new Response(frames, {
      headers: { 'Content-Type': 'text/event-stream' },
    }), 'responses', true);
    const stream = await response.text();
    expect(stream).toContain('"content":"سلام"');
    expect(stream).toContain('"finish_reason":"stop"');
    expect(stream).toContain('data: [DONE]');
  });
});

describe('TazeSystem self-hosted Persian STT', () => {
  it('stays available across all LLM routing modes without becoming an LLM routing provider', async () => {
    expect(isAiRoutingProvider('tazesystem')).toBe(false);
    expect(getAiModelRoute(SELF_HOSTED_STT_MODEL_ID)).toEqual({ provider: 'tazesystem', model: 'faster-whisper-small' });
    expect(getAiModelDisplayLabel(SELF_HOSTED_STT_MODEL_ID, 'تبدیل صوت به متن تازه‌سیستم (فارسی)')).toBe('تبدیل صوت به متن تازه‌سیستم (فارسی)');
    for (const routing of ['tars', 'avalai', 'combined', 'legacy', 'xingchi'] as const) {
      expect(isModelInAiRouting(SELF_HOSTED_STT_MODEL_ID, routing)).toBe(true);
    }
    expect(getAiRoutingCatalogFilter('tars')).toEqual({ or: '(id.like.tars::*,id.like.tazesystem::*)' });
    expect(getAiRoutingCatalogFilter('avalai')).toEqual({ or: '(id.not.like.*::*,id.like.tazesystem::*)' });
    expect(getAiRoutingCatalogFilter('combined')).toEqual({});
    const conn = await resolveAiProviderConnection('tazesystem');
    expect(conn.baseUrl).toBe('http://kalam-persian-stt:8000/v1');
    expect(conn.apiKey).toBe('');
    expect(conn.apiKeySource).toBe('self_hosted');
  });
});
