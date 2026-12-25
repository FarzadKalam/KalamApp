// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createAiTrace, redactTraceValue } from './ai-observability';

describe('ai-observability', () => {
  it('redacts sensitive keys recursively', () => {
    const cleaned = redactTraceValue({
      authorization: 'Bearer secret-token',
      nested: { api_key: 'sk-123', safe: 'ok' },
    }) as Record<string, any>;
    expect(cleaned.authorization).toBe('[REDACTED]');
    expect(cleaned.nested.api_key).toBe('[REDACTED]');
    expect(cleaned.nested.safe).toBe('ok');
  });

  it('tracks tool batches and generations and flushes to Langfuse without throwing on error', async () => {
    const mockFetch = vi.fn(async () => new Response('{}', { status: 200 }));
    const trace = createAiTrace({
      name: 'ai-assistant:chat',
      orgId: 'org-123',
      userId: 'user-456',
      agentKey: 'lead_orchestrator',
      langfuse: {
        publicKey: 'pk-test',
        secretKey: 'sk-test',
        baseUrl: 'https://langfuse.local',
        fetchImpl: mockFetch as any,
      },
    });

    await trace.observeToolBatch([{ name: 'run_report_preview' }], async () => [{ ok: true }]);
    trace.recordGeneration({
      name: 'dashboard_chat',
      model: 'gpt-4o-mini',
      provider: 'avalai',
      durationMs: 420,
      promptTokens: 300,
      completionTokens: 120,
      costIrt: 85,
    });

    const summary = trace.getSummary();
    expect(summary.toolCallCount).toBe(1);
    expect(summary.generationCount).toBe(1);
    expect(summary.totalTokens).toBe(420);
    expect(summary.totalCostIrt).toBe(85);

    const flushRes = await trace.flush();
    expect(flushRes.sent).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(String(mockFetch.mock.calls[0][0])).toBe('https://langfuse.local/api/public/ingestion');
  });

  it('silently skips flush when Langfuse is not configured', async () => {
    const trace = createAiTrace({ name: 'test', orgId: 'org-1', langfuse: null });
    const res = await trace.flush();
    expect(res).toEqual({ sent: false, reason: 'langfuse_not_configured' });
  });
});
