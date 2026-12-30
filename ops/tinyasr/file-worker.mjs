import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { loadEngine } from './engine.mjs';
import { labelCallTurns, splitCallAudio } from './call-channels.mjs';

const engine = await loadEngine(workerData.models);
const ffmpeg = process.env.KALAM_TINYASR_FFMPEG || 'ffmpeg';

async function decode(input, callRecording) {
  const seconds = callRecording ? 900 : 180;
  const channels = callRecording ? 2 : 1;
  const maxBytes = seconds * 16000 * channels * 2;
  const tmpPath = join(tmpdir(), `tinyasr-${randomUUID()}.audio`);
  await writeFile(tmpPath, input);
  try {
    return await new Promise((resolve, reject) => {
      const child = spawn(ffmpeg, [
        '-hide_banner', '-loglevel', 'error', '-nostdin', '-threads', '1',
        '-i', tmpPath, '-map', '0:a:0', '-vn', '-sn',
        '-t', String(seconds + 1), '-ac', String(channels), '-ar', '16000', '-f', 's16le', 'pipe:1',
      ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000, killSignal: 'SIGKILL' });
      const chunks = [];
      let size = 0;
      let stderrBuf = '';
      child.stdout.on('data', chunk => {
        size += chunk.length;
        if (size > maxBytes) child.kill('SIGKILL');
        else chunks.push(chunk);
      });
      child.stderr.on('data', chunk => {
        if (stderrBuf.length < 1024) {
          stderrBuf += chunk.toString('utf8').slice(0, 1024 - stderrBuf.length);
        }
      });
      child.on('error', err => {
        console.error('[tinyasr:file-worker] ffmpeg spawn error', err?.message || err);
        reject(err);
      });
      child.on('close', code => {
        if (code !== 0 || !size || size > maxBytes) {
          console.error('[tinyasr:file-worker] ffmpeg decode failed', { code, size, maxBytes, stderr: stderrBuf.trim() });
          reject(new Error('audio_decode_failed'));
        } else {
          resolve(Buffer.concat(chunks, size));
        }
      });
    });
  } finally {
    await unlink(tmpPath).catch(() => {});
  }
}

parentPort.on('message', async ({ audio, callRecording, fieldRecording }) => {
  try {
    const pcm = await decode(audio, callRecording);
    if (callRecording) {
      const { mono, tracks } = splitCallAudio(pcm);
      const labeled = tracks && labelCallTurns(tracks.map(track => engine.file(track)));
      const result = labeled || { text: engine.file(mono).text, speakerMode: 'unavailable' };
      parentPort.postMessage({ result });
      return;
    }
    const { text } = engine.file(pcm, fieldRecording ? 1 : 0);
    parentPort.postMessage({ result: { text } });
  } catch (error) {
    console.error('[tinyasr:file-worker] processing error', error?.message || error);
    parentPort.postMessage({ error: 'audio_processing_failed' });
  }
});
parentPort.postMessage({ ready: true });
