import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const runtimeRevision = '39021c5372df3d311c9968583c60331e03ab097b';
const modelRevision = '444b8ff30da9237f4b0e9532bf483d158dde40cb';
const modelBase = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/' + modelRevision + '/models/';
export const assets = {
  'tinyasr.wasm': ['https://raw.githubusercontent.com/dkaraush/tinyasr/' + runtimeRevision + '/web/tinyasr.wasm', 'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7'],
  'tinyasr-relaxed.wasm': ['https://raw.githubusercontent.com/dkaraush/tinyasr/' + runtimeRevision + '/web/tinyasr-relaxed.wasm', '02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d'],
  'fa.tzf.gz': [modelBase + 'fa.tzf.gz', '88dce8f9af55e337f325834222808017fe5764a35e5a8ac52375b4779808e71f'],
  'silero_vad.onnx.gz': [modelBase + 'silero_vad.onnx.gz', '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13'],
  'tinypar.tpar.gz': [modelBase + 'tinypar.tpar.gz', 'cc84c450dd4e4fd84932e09f1e4154cced22ce2026a2e949d26ceeca072a4d50'],
};

export async function readAsset(directory, name) {
  const contents = await readFile(join(directory, name));
  if (createHash('sha256').update(contents).digest('hex') !== assets[name][1]) {
    throw new Error('TinyASR asset checksum mismatch: ' + name);
  }
  return contents;
}
