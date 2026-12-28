import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { assets, readAsset } from './assets.mjs';

const directory = process.argv[2];
if (!directory) throw new Error('Usage: node ops/tinyasr/install.mjs <model directory>');
await mkdir(directory, { recursive: true });
for (const [name, [url]] of Object.entries(assets)) {
  if (await readAsset(directory, name).catch(() => null)) {
    console.log(name + ' verified');
    continue;
  }
  const staging = await mkdtemp(join(directory, '.download-'));
  try {
    await promisify(execFile)('curl', ['-fsSL', '--retry', '2', '--connect-timeout', '15', '--max-time', '180', '-o', join(staging, name), url]);
    await readAsset(staging, name);
    await rename(join(staging, name), join(directory, name));
    console.log(name + ' installed and verified');
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
