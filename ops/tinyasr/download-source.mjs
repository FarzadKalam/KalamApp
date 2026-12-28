import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { runtimeRevision } from './assets.mjs';

const destination = process.argv[2];
if (!destination) throw new Error('TinyASR source destination is required');
const upstream = 'dkaraush/tinyasr';
const api = 'https://api.github.com/repos/' + upstream + '/git/trees/' + runtimeRevision + '?recursive=1';
async function download(url) {
  const result = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) });
  if (!result.ok) throw new Error('TinyASR upstream HTTP ' + result.status);
  return result;
}
const { tree, truncated } = await (await download(api)).json();
if (!Array.isArray(tree) || truncated) throw new Error('TinyASR source tree is incomplete');
const sources = tree.filter(entry => entry.type === 'blob'
  && /^(src\/[a-zA-Z0-9_./-]+|web\/wasm\/[a-zA-Z0-9_./-]+|Cargo.toml|LICENSE)$/.test(entry.path));
if (!sources.some(entry => entry.path === 'web/wasm/Cargo.toml')) throw new Error('TinyASR WebAssembly entry is missing');
await Promise.all(Array.from({ length: 4 }, async (_, index) => {
  for (const entry of sources.filter((_, position) => position % 4 === index)) {
    if (entry.path.split('/').includes('..')) throw new Error('Invalid TinyASR source path');
    const url = 'https://raw.githubusercontent.com/' + upstream + '/' + runtimeRevision + '/' + entry.path;
    const data = Buffer.from(await (await download(url)).arrayBuffer());
    const hash = createHash('sha1').update('blob ' + data.length + '\0').update(data).digest('hex');
    if (hash !== entry.sha) throw new Error('TinyASR source blob mismatch: ' + entry.path);
    const file = join(destination, entry.path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, data);
  }
}));
console.log('Pinned TinyASR sources verified');
