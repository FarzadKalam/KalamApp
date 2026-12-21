import { describe, expect, it } from 'vitest';
import {
  attachAiErrorDiagnostics,
  extractAiErrorDiagnostics,
  formatAiDiagnosticUserMessage,
  isProviderModelUnavailableText,
  redactAiDiagnosticText,
} from './ai-error-diagnostics';

describe('ai-error-diagnostics', () => {
  it('redacts secrets and API keys from diagnostic text', () => {
    const cleaned = redactAiDiagnosticText('Authorization: Bearer super-secret-token api_key=sk-1234567890abcdef');
    expect(cleaned).not.toContain('super-secret-token');
    expect(cleaned).not.toContain('sk-1234567890abcdef');
    expect(cleaned).toContain('[REDACTED]');
  });

  it('extracts and merges diagnostics non-destructively', () => {
    const err = new Error('upstream failure');
    attachAiErrorDiagnostics(err, {
      stage: 'http_error',
      provider: 'tars',
      model: 'tars::claude-haiku-5-5',
      httpStatus: 503,
      upstreamMessage: 'Tars cannot serve this model right now. Try again later.',
      requestIds: ['req-1'],
    });

    const merged = extractAiErrorDiagnostics(err, {
      stage: 'recovery',
      requestIds: ['req-2', 'req-1'],
      chunksReceived: 0,
    });

    expect(merged.stage).toBe('http_error');
    expect(merged.httpStatus).toBe(503);
    expect(merged.requestIds).toEqual(['req-1', 'req-2']);
    expect(merged.chunksReceived).toBe(0);
    expect(isProviderModelUnavailableText(merged.upstreamMessage)).toBe(true);
  });

  it('formats actionable Persian errors with trace id for real Tars/gateway outages', () => {
    const unavailable = formatAiDiagnosticUserMessage(
      'پاسخ هوش مصنوعی کامل دریافت نشد.',
      {
        model: 'tars::claude-haiku-5-5',
        upstreamMessage: 'Tars cannot serve this model right now. Try again later.',
      },
      'ab12cd34',
    );
    expect(unavailable).toContain('tars::claude-haiku-5-5');
    expect(unavailable).toContain('مدل دیگری');
    expect(unavailable).toContain('ab12cd34');

    const inaccessible = formatAiDiagnosticUserMessage(
      'خطا',
      {
        model: 'tars::claude-haiku-5-5',
        upstreamMessage: 'Tars could not access the selected model. Try another model.',
      },
      'ff99aa11',
    );
    expect(inaccessible).toContain('دسترسی سرویس‌دهنده');
    expect(inaccessible).toContain('ff99aa11');

    const rateLimited = formatAiDiagnosticUserMessage(
      'خطا',
      { httpStatus: 429, model: 'claude-sonnet-5-5' },
      'rl001122',
    );
    expect(rateLimited).toContain('سهمیه');
    expect(rateLimited).toContain('rl001122');
  });
});
