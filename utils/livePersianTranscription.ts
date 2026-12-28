import { supabase } from '../supabaseClient';
import { getSelectedOrganizationId } from './organizationContext';
import { blobToBase64 } from './blobBase64';

type Update = { transcript: string; endOfTurn: boolean };
type Options = { onUpdate: (update: Update) => void; onUnavailable?: () => void; surface?: 'long_text' };
const CHUNK_SAMPLES = 32000;
const MAX_PENDING_SAMPLES = 16000 * 8;
const modules = new WeakMap<AudioContext, Promise<void>>();

export function startLivePersianTranscription(context: AudioContext, source: MediaStreamAudioSourceNode, options: Options) {
  const orgId = getSelectedOrganizationId();
  const controller = new AbortController();
  let node: AudioWorkletNode | undefined;
  let sessionId: string | undefined;
  let chunks: Int16Array<ArrayBuffer>[] = [];
  let samples = 0;
  let sending: Promise<void> | undefined;
  let flush: (() => void) | undefined;
  let finishing = false;
  let stopped = false;
  let active = false;

  const invoke = async (operation: string, pcm?: string) => {
    const request = new AbortController();
    const abort = () => request.abort();
    if (controller.signal.aborted) abort();
    else controller.signal.addEventListener('abort', abort, { once: true });
    const timer = window.setTimeout(abort, operation === 'finish' ? 10000 : 6500);
    try {
      const { data, error } = await supabase.functions.invoke('ai-assistant', {
        body: { action: 'transcribe_voice', surface: options.surface, live: { operation, sessionId, pcm } },
        headers: orgId ? { 'x-organization-id': orgId } : undefined,
        signal: request.signal,
      });
      if (error || !data?.success) throw new Error('live_asr_unavailable');
      return data;
    } finally {
      window.clearTimeout(timer);
      controller.signal.removeEventListener('abort', abort);
    }
  };
  const dispose = () => {
    if (!node) return;
    try { source.disconnect(node); } catch { /* The recording may already have disconnected the source. */ }
    node.disconnect();
    node.port.close();
    node = undefined;
  };
  const close = () => {
    if (stopped) return;
    stopped = true;
    active = false;
    controller.abort();
    dispose();
    chunks = [];
    if (sessionId) {
      void supabase.functions.invoke('ai-assistant', {
        body: { action: 'transcribe_voice', live: { operation: 'cancel', sessionId } },
        headers: orgId ? { 'x-organization-id': orgId } : undefined,
        signal: AbortSignal.timeout(4500),
      }).catch(() => undefined);
    }
  };
  const drain = async () => {
    if (!samples) return undefined;
    const count = Math.min(samples, CHUNK_SAMPLES);
    const pcm = new Int16Array(count);
    let offset = 0;
    while (offset < count) {
      const chunk = chunks[0];
      const take = Math.min(chunk.length, count - offset);
      pcm.set(chunk.subarray(0, take), offset);
      offset += take;
      if (take === chunk.length) chunks.shift();
      else chunks[0] = chunk.subarray(take);
    }
    samples -= count;
    return blobToBase64(new Blob([pcm.buffer]));
  };
  const send = () => {
    if (!active || sending || stopped || finishing || !samples) return;
    sending = (async () => {
      const update = await invoke('chunk', await drain());
      if (!stopped && !finishing) options.onUpdate(update);
    })().catch(() => {
      if (stopped) return;
      close();
      if (!finishing) options.onUnavailable?.();
    }).finally(() => { sending = undefined; send(); });
  };

  const ready = (async () => {
    try {
      if (!context.audioWorklet || typeof AudioWorkletNode === 'undefined' || context.sampleRate < 16000) throw new Error();
      let modulePromise = modules.get(context);
      if (!modulePromise) {
        modulePromise = context.audioWorklet.addModule(import.meta.env.BASE_URL + 'tinyasr-pcm.js');
        modules.set(context, modulePromise);
      }
      await modulePromise;
      if (stopped) return;
      node = new AudioWorkletNode(context, 'tinyasr-pcm', { channelCount: 1 });
      node.port.onmessage = ({ data }) => {
        if (stopped) return;
        if (data === 'finished') { flush?.(); return; }
        if (!(data instanceof Int16Array)) return;
        samples += data.length;
        if (samples > MAX_PENDING_SAMPLES) { close(); if (!finishing) options.onUnavailable?.(); return; }
        chunks.push(data);
        send();
      };
      source.connect(node);
      // The worklet leaves its output silent. Connecting keeps the audio graph processing.
      node.connect(context.destination);
      const result = await invoke('start');
      if (stopped) return;
      sessionId = result.sessionId;
      if (!sessionId) throw new Error();
      active = true;
      send();
    } catch {
      if (stopped) return;
      close();
      if (!finishing) options.onUnavailable?.();
    }
  })();

  return {
    get active() { return active; },
    cancel: close,
    async finish(budgetMs?: number, onCaptureStopped?: () => void): Promise<string> {
      if (stopped) return '';
      finishing = true;
      const deadline = budgetMs ? window.setTimeout(close, budgetMs) : undefined;
      let released = false;
      const releaseCapture = () => {
        if (released) return;
        released = true;
        onCaptureStopped?.();
      };
      try {
        await ready;
        if (!active || !node) return '';
        await new Promise<void>(resolve => {
          const timer = window.setTimeout(resolve, 180);
          flush = () => { window.clearTimeout(timer); resolve(); };
          node?.port.postMessage('finish');
        });
        dispose();
        releaseCapture();
        await sending;
        if (stopped) return '';
        while (samples > CHUNK_SAMPLES) await invoke('chunk', await drain());
        const result = await invoke('finish', await drain());
        sessionId = undefined;
        return String(result.transcript || '').trim();
      } catch {
        return '';
      } finally {
        if (deadline !== undefined) window.clearTimeout(deadline);
        close();
        releaseCapture();
      }
    },
  };
}
