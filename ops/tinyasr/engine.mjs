import { gunzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readAsset } from './assets.mjs';

const MAX_SAMPLES = 180 * 16000;

export function wordsToText(words) {
  return words.map((word, index) => (index && !word.join && !word.text.startsWith('\n') ? ' ' : '') + word.text)
    .join('').replace(/\n +/g, '\n').trim();
}

export async function loadEngine(directory) {
  const imports = { env: { now: () => performance.now() / 1000 } };
  let instance;
  for (const artifact of ['tinyasr-relaxed.wasm', 'tinyasr.wasm', 'tinyasr-portable.wasm']) {
    try {
      // The portable binary is built into the private image from the pinned source.
      const executable = artifact === 'tinyasr-portable.wasm'
        ? await readFile(join(directory, artifact)) : await readAsset(directory, artifact);
      ({ instance } = await WebAssembly.instantiate(executable, imports));
      break;
    } catch (error) {
      if (artifact === 'tinyasr-portable.wasm') throw error;
    }
  }
  const lib = instance.exports;
  const decoder = new TextDecoder();
  const memory = () => new Uint8Array(lib.memory.buffer);
  const text = pointer => {
    const bytes = memory();
    return pointer ? decoder.decode(bytes.subarray(pointer, bytes.indexOf(0, pointer))) : '';
  };
  const allocate = (size, callback) => {
    const pointer = lib.tinyasr_alloc(size);
    if (!pointer) throw new Error('TinyASR allocation failed');
    try { return callback(pointer); } finally { lib.tinyasr_dealloc(pointer, size); }
  };
  const copy = (bytes, callback) => allocate(bytes.length, pointer => {
    memory().set(bytes, pointer);
    return callback(pointer, bytes.length);
  });
  const create = callback => allocate(512, err => {
    memory()[err] = 0;
    const result = callback(err, 512);
    if (!result) throw new Error(text(err) || 'TinyASR initialization failed');
    return result;
  });
  const modelBytes = gunzipSync(await readAsset(directory, 'fa.tzf.gz'));
  const vad = gunzipSync(await readAsset(directory, 'silero_vad.onnx.gz'));
  const paragraphs = gunzipSync(await readAsset(directory, 'tinypar.tpar.gz'));
  const model = copy(modelBytes, (a, an) => copy(vad, (v, vn) =>
    create((err, en) => lib.tinyasr_load(a, an, v, vn, err, en))));
  copy(paragraphs, (p, pn) => create((err, en) => lib.tinyasr_set_para(model, p, pn, err, en)));
  const language = Buffer.from('fa\0');
  const withPcm = (pcm, callback) => allocate(pcm.length * 2, pointer => {
    const samples = new Float32Array(lib.memory.buffer, pointer, pcm.length / 2);
    for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;
    return callback(pointer, samples.length);
  });
  return {
    start() {
      const handle = copy(language, lang => create((err, en) =>
        lib.tinyasr_session_new(model, lang, lib.tinyasr_clock(), 1, 1, err, en)));
      let committed = [];
      let partial = [];
      let count = 0;
      const apply = pointer => {
        let endOfTurn = false;
        for (const event of JSON.parse(text(pointer) || '[]')) {
          if (event.type === 'commit') { committed.push(...event.words); partial = []; }
          if (event.type === 'replace') { committed = event.words; partial = []; }
          if (event.type === 'partial') partial = [...event.open, ...event.tail];
          if (event.type === 'eou' && event.p > 0.5) endOfTurn = true;
        }
        return { text: wordsToText([...committed, ...partial]), endOfTurn };
      };
      return {
        push(pcm) {
          count += pcm.length / 2;
          if (count > MAX_SAMPLES) throw new Error('Audio duration limit');
          return withPcm(pcm, (p, n) => apply(lib.tinyasr_session_push(handle, p, n)));
        },
        finish: () => ({ ...apply(lib.tinyasr_session_finish(handle)), words: committed }),
        close: () => lib.tinyasr_session_free(handle),
      };
    },
    file(pcm, beam = 0) {
      const handle = copy(language, lang => create((err, en) => lib.tinyasr_file_new(model, lang, beam, err, en)));
      const words = [];
      const drain = () => {
        for (let next; (next = lib.tinyasr_file_next(handle));) words.push(...JSON.parse(text(next)));
      };
      try {
        for (let offset = 0; offset < pcm.length; offset += 160000) {
          withPcm(pcm.subarray(offset, offset + 160000), (p, n) => lib.tinyasr_file_push(handle, p, n));
          drain();
        }
        lib.tinyasr_file_finish(handle);
        drain();
        return { text: wordsToText(words), words };
      } finally { lib.tinyasr_file_free(handle); }
    },
  };
}
