import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { loadEngine } from './engine.mjs';

const models = process.argv[2];
if (!models) throw new Error('Usage: node ops/tinyasr/preview.mjs <model directory> [port]');
const port = Number(process.argv[3] || 8093);
const origin = 'http://127.0.0.1:' + port;
const engine = await loadEngine(models);
const files = new Map(await Promise.all([
  ['/', './preview.html', 'text/html; charset=utf-8'],
  ['/preview.js', './preview.js', 'text/javascript; charset=utf-8'],
  ['/tinyasr-pcm.js', '../../public/tinyasr-pcm.js', 'text/javascript; charset=utf-8'],
].map(async ([path, file, mime]) => [path, { mime, contents: await readFile(new URL(file, import.meta.url)) }])));
let recording;

function clear() {
  recording?.decoder.close();
  recording = undefined;
}

setInterval(() => { if (recording?.expires < Date.now()) clear(); }, 5000).unref();
createServer(async (req, res) => {
  const reply = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(data));
  if (req.headers.host !== '127.0.0.1:' + port) return reply(403, {});
  const file = files.get(req.url);
  if (req.method === 'GET' && file) {
    return res.writeHead(200, {
      'Content-Type': file.mime,
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      'Permissions-Policy': 'microphone=(self)',
    }).end(file.contents);
  }
  if (req.method !== 'POST' || req.headers.origin !== origin) return reply(403, {});
  if (req.url === '/start') {
    clear();
    const id = randomUUID();
    recording = { id, decoder: engine.start(), expires: Date.now() + 15000 };
    return reply(200, { id });
  }
  const current = recording;
  if (!current || current.id !== req.headers['x-recording']) return reply(404, {});
  if (req.url === '/cancel') { clear(); return reply(200, {}); }
  if (req.url !== '/chunk' && req.url !== '/finish') return reply(404, {});
  const chunks = [];
  let length = 0;
  try {
    for await (const chunk of req) {
      length += chunk.length;
      if (length > 64000) return reply(413, {});
      chunks.push(chunk);
    }
    if (current !== recording || length % 2) return reply(400, {});
    current.expires = Date.now() + 15000;
    const update = length ? current.decoder.push(Buffer.concat(chunks, length)) : {};
    if (req.url === '/chunk') return reply(200, update);
    const result = current.decoder.finish();
    clear();
    return reply(200, result);
  } catch {
    if (current === recording) clear();
    return reply(422, {});
  }
}).listen(port, '127.0.0.1', () => console.log('TinyASR preview: ' + origin));
