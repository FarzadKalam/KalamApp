import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { Worker } from 'node:worker_threads';
import { loadEngine } from './engine.mjs';

const secret = process.env.KALAM_TINYASR_SECRET;
if (!secret || secret.length < 32) throw new Error('Set KALAM_TINYASR_SECRET (at least 32 characters).');
const hash = value => createHash('sha256').update(value).digest();
const expected = hash('Bearer ' + secret);
const models = process.env.KALAM_TINYASR_MODELS || '/models';
const engine = await loadEngine(models);
const sessions = new Map();
const MAX_FILE = 8 * 1024 * 1024;
const MAX_CHUNK = 64000;
let decodingFile = false;
let fileWorker;

async function loadFileWorker() {
  const worker = new Worker(new URL('./file-worker.mjs', import.meta.url), { workerData: { models } });
  await new Promise((resolve, reject) => {
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', code => { if (code) reject(new Error('file_worker_unavailable')); });
  });
  worker.on('error', () => {});
  worker.once('exit', () => { if (fileWorker === worker) fileWorker = undefined; });
  return worker;
}

fileWorker = await loadFileWorker();

const reply = (res, code, body) => res.writeHead(code, {
  'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
}).end(JSON.stringify(body));

async function readBody(req, max) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > max) throw new Error('size_limit');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, total);
}

async function transcribeFile(audio, callRecording, fieldRecording) {
  const worker = fileWorker ??= await loadFileWorker();
  return new Promise((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer);
      worker.off('message', onMessage);
      worker.off('exit', onExit);
    };
    const onMessage = ({ result, error }) => {
      finish();
      if (error) reject(new Error(error));
      else resolve(result);
    };
    const onExit = () => {
      finish();
      reject(new Error('file_worker_unavailable'));
    };
    const timer = setTimeout(() => {
      finish();
      fileWorker = undefined;
      void worker.terminate().finally(() => reject(new Error('file_worker_timeout')));
    }, callRecording ? 65000 : fieldRecording ? 38500 : 15500);
    worker.once('message', onMessage);
    worker.once('exit', onExit);
    worker.postMessage({ audio, callRecording, fieldRecording });
  });
}

function removeSession(id) {
  const session = sessions.get(id);
  sessions.delete(id);
  session?.decoder.close();
}

setInterval(() => {
  for (const [id, session] of sessions) if (session.expiresAt < Date.now()) removeSession(id);
}, 5000).unref();

const server = createServer(async (req, res) => {
  const path = req.url;
  if (req.method === 'GET' && path === '/health') return reply(res, 200, { ready: true, model: 'tinyasr-fa' });
  if (!timingSafeEqual(hash(req.headers.authorization || ''), expected)) return reply(res, 401, { error: 'unauthorized' });
  if (req.method !== 'POST') return reply(res, 405, { error: 'method' });
  try {
    if (path === '/transcribe' || path === '/transcribe/call' || path === '/transcribe/field') {
      if (decodingFile) {
        console.warn('[tinyasr] busy rejecting file request', { path });
        return reply(res, 503, { error: 'busy' });
      }
      decodingFile = true;
      try {
        const audio = await readBody(req, MAX_FILE);
        return reply(res, 200, await transcribeFile(audio, path === '/transcribe/call', path === '/transcribe/field'));
      } finally { decodingFile = false; }
    }

    const owner = req.headers['x-asr-owner'];
    if (typeof owner !== 'string' || !/^[0-9a-f-]{36}:[0-9a-f-]{36}$/i.test(owner)) return reply(res, 400, { error: 'owner' });
    if (path === '/live/start') {
      if (sessions.size >= 6 || [...sessions.values()].filter(session => session.owner === owner).length >= 2) {
        console.warn('[tinyasr] busy rejecting live start', { sessions: sessions.size });
        return reply(res, 503, { error: 'busy' });
      }
      const sessionId = randomUUID();
      sessions.set(sessionId, { decoder: engine.start(), owner, expiresAt: Date.now() + 20000 });
      return reply(res, 200, { sessionId });
    }
    const id = req.headers['x-asr-session'];
    const session = sessions.get(id);
    if (!session || session.owner !== owner || session.expiresAt < Date.now()) return reply(res, 404, { error: 'session' });
    if (path === '/live/cancel') {
      removeSession(id);
      return reply(res, 200, {});
    }
    if (path === '/live/chunk' || path === '/live/finish') {
      if (session.busy) return reply(res, 409, { error: 'out_of_order' });
      session.busy = true;
      session.expiresAt = Date.now() + 20000;
      try {
        const pcm = await readBody(req, MAX_CHUNK);
        if (sessions.get(id) !== session) return reply(res, 404, { error: 'session' });
        if (pcm.length % 2 !== 0) return reply(res, 400, { error: 'pcm' });
        const update = pcm.length ? session.decoder.push(pcm) : {};
        return reply(res, 200, path === '/live/finish' ? session.decoder.finish() : update);
      } finally {
        if (path === '/live/finish') removeSession(id);
        session.busy = false;
      }
    }
    return reply(res, 404, { error: 'route' });
  } catch (error) {
    console.error('[tinyasr] request error', { path, error: error?.message || String(error) });
    if (res.headersSent) return;
    if (error?.message === 'file_worker_timeout') return reply(res, 504, { error: 'processing_timeout' });
    return reply(res, 422, { error: 'audio_processing_failed' });
  }
});
server.requestTimeout = 75000;
server.headersTimeout = 8000;
server.listen(Number(process.env.PORT || 8092), process.env.KALAM_TINYASR_HOST || '127.0.0.1', () => {
  console.log('TinyASR Persian ready on port ' + server.address().port);
});
