// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAiModelRoute, getAiModelDisplayLabel, isModelInAiRouting, isSelectableAiCatalogModel } from './ai-provider-catalog';
import { applyOrgAiProviderPreferences, getAiRoutingCatalogFilter, loadOrgAiProviderPreferences } from './ai-provider-routing';
import { prepareAlternateChatTransport, readAiProviderConfig, requestRoutedBackgroundChat } from './ai-provider-runtime';
import { estimateAiChargeCore } from './ai-billing';
import { parseTarsPrices, withTarsLivePricing, tarsPricingSnapshot } from './ai-tars';

afterEach(() => vi.unstubAllGlobals());

describe('Tars and combined catalog', () => {
  it('keeps equal model names as independent provider routes and excludes coming-soon rows', () => {
    expect(getAiModelRoute('tars::claude-opus-5-5')).toEqual({ provider: 'tars', model: 'claude-opus-5-5' });
    for (const id of ['claude-opus-5-5', 'tars::claude-opus-5-5', 'xingchi::gpt-6.1-sol']) {
      expect(isModelInAiRouting(id, 'combined')).toBe(true);
    }
    expect(isModelInAiRouting('tars::claude-opus-5-5', 'legacy')).toBe(false);
    expect(getAiRoutingCatalogFilter('combined')).toEqual({});
    expect(getAiModelDisplayLabel('tars::claude-opus-5-5')).toBe('claude-opus-5-5');
    expect(getAiModelDisplayLabel('tars::claude-opus-5-5', 'اپوس تخفیف‌دار · Tars')).toBe('اپوس تخفیف‌دار');
    expect(getAiModelDisplayLabel('tars::claude-opus-5-5', 'اپوس تخفیف‌دار', true)).toBe('اپوس تخفیف‌دار · Tars');
    expect(isSelectableAiCatalogModel({ is_active: true, is_coming_soon: true })).toBe(false);
    expect(isSelectableAiCatalogModel({ is_active: false })).toBe(false);
  });

  it('inherits an organization AvalAI preference only within the same organization', async () => {
    const fetcher = vi.fn(async (input: string) => {
      const url = new URL(input);
      expect(url.searchParams.get('org_id')).toBe('eq.org-a');
      return Response.json(url.searchParams.get('provider') === 'eq.avalai'
        ? [{ preferences: { selected_models: { dashboard_chat: 'claude-haiku-5-5' } } }] : []);
    });
    vi.stubGlobal('fetch', fetcher);
    const preference = await loadOrgAiProviderPreferences('https://db.example', 'test-server-key', 'org-a', 'combined', 'settings');
    expect(applyOrgAiProviderPreferences({}, preference, 'combined').selected_models.dashboard_chat).toBe('claude-haiku-5-5');
  });

  it('applies live prices and the configurable top-up fee before the product margin', () => {
    const prices = parseTarsPrices({ updated_at: '2026-12-04', data: [
      { id: 'claude-opus-5-5', input: { ours: '0.4' }, output: { ours: '2' } },
      { id: 'invalid', input: { ours: null }, output: { ours: '2' } },
    ] });
    expect(prices.has('invalid')).toBe(false);
    const row = withTarsLivePricing({ id: 'tars::claude-opus-5-5', provider: 'tars', exchange_rate_irt: 25_000, margin_percent: 30,
      metadata: { override_exchange_rate: true, avalai_exchange_rate_irt: 100_000 } }, prices);
    const estimate = estimateAiChargeCore({ usage: { prompt_tokens: 1_000_000, completion_tokens: 1_000_000 } }, row,
      { liveExchangeRateIrt: 100_000, useSharedExchangeRate: true });
    expect(estimate.rawCostIrt).toBe(264_000);
    expect(estimate.billedAmountIrt).toBe(343_200);
    const snapshot = tarsPricingSnapshot({ provider: 'tars', model: row.id, modelCatalog: { ...row, secret: 'not-for-ledger' } });
    expect(snapshot?.metadata.provider_topup_fee_percent).toBe(10);
    expect(snapshot?.metadata.avalai_exchange_rate_irt).toBe(100_000);
    expect(snapshot).not.toHaveProperty('exchange_rate_irt');
    expect(snapshot).not.toHaveProperty('secret');
    expect(tarsPricingSnapshot({ provider: 'tars', model: 'tars::another', modelCatalog: row })).toBeUndefined();
    expect(() => withTarsLivePricing({ id: 'tars::missing' }, prices)).toThrow('قیمت روز');
  });

  it('sends GPT requests with full history to Responses without stored state or AvalAI headers', async () => {
    const config = readAiProviderConfig('tars', name => name === 'TARS_API_KEY' ? 'test-tars-key' : undefined);
    expect(config.baseUrl).toBe('https://api.tars.chat/v1');
    expect(config.apiKey).toBe('test-tars-key');
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe('https://api.tars.chat/v1/responses');
      expect(new Headers(init.headers).has('x-openai-actor-authorization')).toBe(false);
      const body = JSON.parse(String(init.body));
      expect(body).toMatchObject({ model: 'gpt-6.1-sol', store: false });
      expect(body.previous_response_id).toBeUndefined();
      return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'سلام' }] }], usage: { input_tokens: 2, output_tokens: 1 } });
    }));
    const response = await requestRoutedBackgroundChat('tars', config.baseUrl, { method: 'POST' }, {
      model: 'tars::gpt-6.1-sol', messages: [{ role: 'user', content: 'سلام' }], previous_response_id: 'old', background: true,
    });
    expect(await response.json()).toMatchObject({ choices: [{ message: { content: 'سلام' } }] });
    expect(prepareAlternateChatTransport('tars', { model: 'tars::claude-opus-5-5', messages: [] }).path).toBe('/chat/completions');
  });
});
