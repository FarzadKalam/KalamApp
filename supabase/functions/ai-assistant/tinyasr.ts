const VOICE_CHUNK_LIMIT = 64000;
const VOICE_FILE_LIMIT = 8 * 1024 * 1024;
const MAX_TRANSCRIPT_LENGTH = 40000;
const VOICE_ENGINE = 'tinyasr-fa';

function getService() {
  const url = Deno.env.get('KALAM_TINYASR_URL')?.trim();
  const secret = Deno.env.get('KALAM_TINYASR_SECRET')?.trim();
  if (!url || !secret || secret.length < 32) return null;
  return { url: url.replace(/\/+$/, ''), secret };
}

export async function forwardTinyAsrLive(
  input: { operation?: string; sessionId?: string; pcm?: string },
  owner: { orgId: string; userId: string },
  decode: (base64: string) => Uint8Array<ArrayBuffer>,
) {
  const service = getService();
  if (!service) {
    console.info('[tinyasr] live request skipped: unconfigured');
    return null;
  }
  const operation = input.operation || '';
  if (!['start', 'chunk', 'finish', 'cancel'].includes(operation)) throw new Error('عملیات گفتارنویسی زنده نامعتبر است.');
  if (operation !== 'start' && !/^[0-9a-f-]{36}$/i.test(input.sessionId || '')) throw new Error('نشست گفتارنویسی نامعتبر است.');
  const base64 = typeof input.pcm === 'string' ? input.pcm : '';
  if (base64.length > Math.ceil(VOICE_CHUNK_LIMIT / 3) * 4) throw new Error('بخش صوتی بیش از حد بزرگ است.');
  const body = base64 ? decode(base64) : undefined;
  if (body && (body.length > VOICE_CHUNK_LIMIT || body.length % 2 !== 0)) throw new Error('اندازهٔ بخش صوتی نامعتبر است.');
  try {
    const response = await fetch(service.url + '/live/' + operation, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + service.secret,
        'x-asr-owner': owner.orgId + ':' + owner.userId,
        'x-asr-session': input.sessionId || '',
      },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(operation === 'finish' ? 10000 : 4000),
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 240);
      console.warn('[tinyasr] live request failed', { operation, status: response.status, detail });
      return null;
    }
    const result = await response.json();
    return {
      sessionId: typeof result.sessionId === 'string' ? result.sessionId : undefined,
      transcript: typeof result.text === 'string' ? result.text.slice(0, MAX_TRANSCRIPT_LENGTH) : '',
      endOfTurn: result.endOfTurn === true,
      transcriptionEngine: VOICE_ENGINE,
    };
  } catch (error) {
    console.warn('[tinyasr] live request error', {
      operation,
      error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    });
    return null;
  }
}

export async function transcribeWithTinyAsr(
  base64: string,
  decode: (base64: string) => Uint8Array<ArrayBuffer>,
  options: { callRecording?: boolean; fieldRecording?: boolean; onAttempt?: (outcome: string) => void } = {},
) {
  const service = getService();
  const path = options.callRecording ? '/transcribe/call' : options.fieldRecording ? '/transcribe/field' : '/transcribe';
  const fail = (outcome: string, detail?: string) => {
    if (outcome === 'unconfigured') {
      console.info('[tinyasr] file transcription skipped', { path, outcome });
    } else {
      console.warn('[tinyasr] file transcription failed', { path, outcome, ...(detail ? { detail } : {}) });
    }
    options.onAttempt?.(outcome);
    return null;
  };
  if (!service) return fail('unconfigured');
  if (!base64 || base64.length > Math.ceil(VOICE_FILE_LIMIT / 3) * 4) return fail('invalid_size');
  try {
    const bytes = decode(base64);
    if (bytes.length > VOICE_FILE_LIMIT) return fail('invalid_size');
    const response = await fetch(service.url + path, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + service.secret, 'Content-Type': 'application/octet-stream' },
      body: bytes,
      redirect: 'error',
      signal: AbortSignal.timeout(options.callRecording ? 71000 : options.fieldRecording ? 41000 : 18000),
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 240);
      return fail('http_' + response.status, detail);
    }
    const data = await response.json();
    const transcript = typeof data.text === 'string' ? data.text.slice(0, MAX_TRANSCRIPT_LENGTH).trim() : '';
    if (!transcript) return fail('no_speech');
    options.onAttempt?.('ok');
    return {
      transcript,
      source: VOICE_ENGINE,
      provider: 'tazesystem',
      model: 'tazesystem::' + VOICE_ENGINE,
      requestId: null,
      usageMetadata: { providerCostIrt: 0 },
      speakerMode: data.speakerMode === 'separate_channels' ? 'separate_channels' : 'unavailable',
    };
  } catch (error) {
    const outcome = error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'request_failed';
    const detail = error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 240) : String(error).slice(0, 240);
    return fail(outcome, detail);
  }
}
