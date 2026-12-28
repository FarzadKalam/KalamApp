import { spawn } from 'node:child_process';
import { parentPort, workerData } from 'node:worker_threads';
import { loadEngine } from './engine.mjs';
import { labelCallTurns, splitCallAudio } from './call-channels.mjs';

const engine = await loadEngine(workerData.models);
const ffmpeg = process.env.KALAM_TINYASR_FFMPEG || 'ffmpeg';

function decode(input, callRecording) {
  const seconds = callRecording ? 900 : 180;
  const channels = callRecording ? 2 : 1;
  const maxBytes = seconds * 16000 * channels * 2;
  return new Promise((resolve, reject) => {
    const process = spawn(ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-threads', '1',
      '-protocol_whitelist', 'pipe', '-i', 'pipe:0', '-map', '0:a:0', '-vn', '-sn',
      '-t', String(seconds + 1), '-ac', String(channels), '-ar', '16000', '-f', 's16le', 'pipe:1',
    ], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], timeout: 10000, killSignal: 'SIGKILL' });
    const chunks = [];
    let size = 0;
    process.stdout.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) process.kill('SIGKILL');
      else chunks.push(chunk);
    });
    process.stdin.on('error', () => {});
    process.on('error', reject);
    process.on('close', code => {
      if (code !== 0 || !size || size > maxBytes) reject(new Error('audio_decode_failed'));
      else resolve(Buffer.concat(chunks, size));
    });
    process.stdin.end(input);
  });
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
  } catch {
    parentPort.postMessage({ error: 'audio_processing_failed' });
  }
});
parentPort.postMessage({ ready: true });
