// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_DEGRADED_TTL_MS,
  clearModelDegraded,
  isFailoverEligibleProviderError,
  isProviderCreditExhaustedError,
  isModelDegraded,
  markModelDegraded,
  pickFallbackChatModels,
  resetModelCircuitBreaker,
} from './ai-model-failover';

describe('ai-model-failover circuit breaker', () => {
  beforeEach(() => resetModelCircuitBreaker());

  it('marks a model degraded for the TTL window and expires automatically', () => {
    const start = 1_000_000;
    expect(isModelDegraded('tars::claude-haiku-5-5', start)).toBe(false);
    markModelDegraded('tars::claude-haiku-5-5', 'HTTP 503', DEFAULT_DEGRADED_TTL_MS, start);
    expect(isModelDegraded('tars::claude-haiku-5-5', start + 1_000)).toBe(true);
    expect(isModelDegraded('tars::claude-haiku-5-5', start + DEFAULT_DEGRADED_TTL_MS)).toBe(false);
  });

  it('clears degraded state explicitly', () => {
    markModelDegraded('tars::gpt-6-luna', 'unavailable', DEFAULT_DEGRADED_TTL_MS, 10);
    expect(isModelDegraded('tars::gpt-6-luna', 20)).toBe(true);
    clearModelDegraded('tars::gpt-6-luna');
    expect(isModelDegraded('tars::gpt-6-luna', 20)).toBe(false);
  });

  it('classifies only transient outage errors as failover-eligible', () => {
    expect(isFailoverEligibleProviderError(503, 'service unavailable')).toBe(true);
    expect(isFailoverEligibleProviderError(502, 'bad gateway')).toBe(true);
    expect(isFailoverEligibleProviderError(429, 'rate limit')).toBe(true);
    expect(isFailoverEligibleProviderError(null, 'Tars could not access the selected model.')).toBe(true);
    expect(isFailoverEligibleProviderError(null, 'مدل در دسترس نیست')).toBe(true);

    expect(isFailoverEligibleProviderError(400, 'bad request')).toBe(false);
    expect(isFailoverEligibleProviderError(401, 'unauthorized')).toBe(false);
    expect(isFailoverEligibleProviderError(403, 'forbidden')).toBe(false);
    expect(isFailoverEligibleProviderError(500, 'maximum context length exceeded')).toBe(false);
    expect(isFailoverEligibleProviderError(null, 'aborted by user')).toBe(false);

    // Provider-wide credit exhaustion must trigger cross-provider failover
    expect(isProviderCreditExhaustedError(402, 'Payment Required')).toBe(true);
    expect(isProviderCreditExhaustedError(null, 'Your Tars USD credit is insufficient for this request. Top up your wallet.')).toBe(true);
    expect(isFailoverEligibleProviderError(402, 'Your Tars USD credit is insufficient for this request. Top up your wallet.')).toBe(true);
    expect(isFailoverEligibleProviderError(400, 'Your Tars USD credit is insufficient for this request. Top up your wallet.')).toBe(true);
  });

  it('includes a healthy cross-provider fallback candidate when available', () => {
    const picks = pickFallbackChatModels({
      primaryModel: 'tars::deepseek-v4-flash',
      capability: 'customer_reply_suggestion',
      catalogRows: [
        { id: 'tars::deepseek-v4-flash', is_active: true },
        { id: 'tars::claude-sonnet-5-5', is_active: true },
        { id: 'tars::claude-haiku-5-5', is_active: true },
        { id: 'claude-haiku-5-5', is_active: true },
      ],
      maxCandidates: 2,
    });
    expect(picks.some((id) => !id.startsWith('tars::'))).toBe(true);
    expect(picks).toEqual(['tars::claude-sonnet-5-5', 'claude-haiku-5-5']);
  });

  it('selects healthy non-opus chat fallbacks and filters non-chat models', () => {
    const catalogRows = [
      { id: 'tars::claude-haiku-5-5', is_active: true },
      { id: 'tars::claude-opus-5-5', is_active: true },
      { id: 'tars::claude-sonnet-5-5', is_active: true },
      { id: 'tars::gpt-6-luna', is_active: true },
      { id: 'tars::deepseek-v4-flash', is_active: true },
      { id: 'gpt-4o-mini-transcribe', is_active: true, metadata: { api_route: 'audio_transcriptions' } },
      { id: 'gpt-image-2.6-flare', is_active: true },
      { id: 'text-embedding-3-small', is_active: true },
      { id: 'tazesystem::faster-whisper-small', is_active: true },
      { id: 'gemini-3.8-flash-lite-tts', is_active: true },
      { id: 'inactive-model', is_active: false },
    ];

    markModelDegraded('tars::claude-sonnet-5-5', '503', DEFAULT_DEGRADED_TTL_MS, 1_000);

    const picks = pickFallbackChatModels({
      primaryModel: 'tars::claude-haiku-5-5',
      capability: 'dashboard_chat',
      catalogRows,
      saasDefaults: {
        dashboard_chat: 'tars::claude-sonnet-5-5', // degraded, should be skipped
        __primary_model: 'tars::claude-opus-5-5', // opus, deferred behind non-opus
      },
      orgAiSettings: { selected_models: { __primary_model: 'tars::deepseek-v4-flash' } },
      now: 1_500,
    });

    expect(picks).toEqual(['tars::deepseek-v4-flash', 'tars::gpt-6-luna']);
  });

  it('falls back to opus only if no other healthy chat model exists', () => {
    const picks = pickFallbackChatModels({
      primaryModel: 'tars::claude-haiku-5-5',
      capability: 'dashboard_chat',
      catalogRows: [
        { id: 'tars::claude-haiku-5-5', is_active: true },
        { id: 'tars::claude-opus-5-5', is_active: true },
      ],
    });
    expect(picks).toEqual(['tars::claude-opus-5-5']);
  });
});
