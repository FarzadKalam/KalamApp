export type AiErrorStage =
  | 'prepare'
  | 'request_open'
  | 'http_error'
  | 'invalid_content_type'
  | 'sse_read'
  | 'sse_incomplete'
  | 'tool_exec'
  | 'recovery'
  | 'deadline'
  | 'unknown';

export type AiErrorDiagnostics = {
  traceId?: string | null;
  stage?: AiErrorStage;
  provider?: string | null;
  model?: string | null;
  httpStatus?: number | null;
  finishReason?: string | null;
  upstreamMessage?: string | null;
  transportError?: string | null;
  recoveryError?: string | null;
  abortReason?: string | null;
  streamContentType?: string | null;
  chunksReceived?: number;
  bytesReceived?: number;
  requestIds?: string[];
  processingMs?: number;
  preparationMs?: number;
};

const SECRET_PATTERNS = [
  /Bearer\s+[A-Za-z0-9._\-+=]+/gi,
  /sk-[A-Za-z0-9_\-]{12,}/gi,
  /(api[_-]?key|authorization|token|secret)\s*[:=]\s*["']?[^\s"',}]+/gi,
];

export const redactAiDiagnosticText = (value: unknown, maxLength = 420): string | null => {
  let text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(pattern, '[REDACTED]');
  }
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
};

export const extractAiErrorDiagnostics = (error: any, fallback: AiErrorDiagnostics = {}): AiErrorDiagnostics => {
  const existing = (error?.diagnostics && typeof error.diagnostics === 'object') ? error.diagnostics : {};
  const mergedRequestIds = Array.from(new Set([
    ...(Array.isArray(existing.requestIds) ? existing.requestIds : []),
    ...(Array.isArray(fallback.requestIds) ? fallback.requestIds : []),
  ].map((item) => String(item || '').trim()).filter(Boolean)));
  const rawHttpStatus = existing.httpStatus ?? fallback.httpStatus ?? error?.httpStatus ?? error?.status ?? null;
  const httpStatus = typeof rawHttpStatus === 'number' && Number.isFinite(rawHttpStatus) && rawHttpStatus >= 100
    ? rawHttpStatus
    : null;

  return {
    traceId: existing.traceId ?? fallback.traceId ?? null,
    stage: existing.stage ?? fallback.stage ?? 'unknown',
    provider: existing.provider ?? fallback.provider ?? null,
    model: existing.model ?? fallback.model ?? null,
    httpStatus,
    finishReason: existing.finishReason ?? fallback.finishReason ?? error?.finishReason ?? null,
    upstreamMessage: redactAiDiagnosticText(existing.upstreamMessage ?? fallback.upstreamMessage ?? null),
    transportError: redactAiDiagnosticText(existing.transportError ?? fallback.transportError ?? null),
    recoveryError: redactAiDiagnosticText(existing.recoveryError ?? fallback.recoveryError ?? null),
    abortReason: redactAiDiagnosticText(existing.abortReason ?? fallback.abortReason ?? null),
    streamContentType: redactAiDiagnosticText(existing.streamContentType ?? fallback.streamContentType ?? null, 120),
    chunksReceived: typeof (existing.chunksReceived ?? fallback.chunksReceived) === 'number'
      ? (existing.chunksReceived ?? fallback.chunksReceived)
      : undefined,
    bytesReceived: typeof (existing.bytesReceived ?? fallback.bytesReceived) === 'number'
      ? (existing.bytesReceived ?? fallback.bytesReceived)
      : undefined,
    requestIds: mergedRequestIds,
    processingMs: existing.processingMs ?? fallback.processingMs,
    preparationMs: existing.preparationMs ?? fallback.preparationMs,
  };
};

export const attachAiErrorDiagnostics = (error: any, diagnostics: AiErrorDiagnostics) => {
  if (error && typeof error === 'object') {
    error.diagnostics = extractAiErrorDiagnostics(error, diagnostics);
    if (error.diagnostics.httpStatus && !error.httpStatus) {
      error.httpStatus = error.diagnostics.httpStatus;
    }
  }
  return error;
};

export const isProviderModelUnavailableText = (value: unknown): boolean => {
  const text = String(value ?? '');
  return /cannot serve this model|could not access the selected model|model.*unavailable|temporarily unavailable|overloaded|try another model/i.test(text);
};

export const formatAiDiagnosticUserMessage = (
  fallbackMessage: string,
  diagnostics: AiErrorDiagnostics,
  traceId?: string | null,
): string => {
  const detail = String(diagnostics.upstreamMessage || diagnostics.recoveryError || '').trim();
  const suffix = traceId ? ` (کد پیگیری: ${traceId})` : '';
  const modelLabel = diagnostics.model ? ` «${diagnostics.model}»` : '';

  if (/cannot serve this model|temporarily unavailable|overloaded/i.test(detail) || diagnostics.httpStatus === 503) {
    return `مدل انتخاب‌شده${modelLabel} در حال حاضر از سمت سرویس‌دهنده در دسترس نیست. لطفاً مدل دیگری انتخاب کنید یا چند لحظه بعد دوباره تلاش کنید.${suffix}`;
  }
  if (/could not access the selected model/i.test(detail) || diagnostics.httpStatus === 403 || diagnostics.httpStatus === 404) {
    return `دسترسی سرویس‌دهنده به مدل${modelLabel} برقرار نیست. لطفاً مدل دیگری انتخاب کنید یا تنظیمات مدل را بررسی کنید.${suffix}`;
  }
  if (diagnostics.httpStatus === 429 || /rate limit|too many requests|quota/i.test(detail)) {
    return `محدودیت نرخ یا سهمیهٔ سرویس‌دهنده برای مدل${modelLabel} فعال شده است. لطفاً کمی بعد یا با مدل دیگری دوباره تلاش کنید.${suffix}`;
  }
  if (diagnostics.httpStatus === 502 || diagnostics.httpStatus === 504 || diagnostics.httpStatus === 408) {
    return `ارتباط با سرویس‌دهندهٔ هوش مصنوعی برای مدل${modelLabel} قطع یا با تأخیر مواجه شد. لطفاً دوباره تلاش کنید یا مدل دیگری انتخاب کنید.${suffix}`;
  }
  if (traceId && !fallbackMessage.includes(traceId)) {
    return `${fallbackMessage}${suffix}`;
  }
  return fallbackMessage;
};
