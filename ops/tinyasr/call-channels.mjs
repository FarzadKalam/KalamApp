import { wordsToText } from './engine.mjs';

const SAMPLES_PER_SECOND = 16000;
const LABELS = ['گویندهٔ ۱', 'گویندهٔ ۲'];

export function splitCallAudio(stereo) {
  const frames = Math.floor(stereo.length / 4);
  const left = Buffer.allocUnsafe(frames * 2);
  const right = Buffer.allocUnsafe(frames * 2);
  const mono = Buffer.allocUnsafe(frames * 2);
  const exclusive = [0, 0];
  let leftEnergy = 0;
  let rightEnergy = 0;
  let product = 0;
  let totalLeft = 0;
  let totalRight = 0;
  // Inspect windows of 250 ms. Require speech-level sound exclusive to each
  // track and reject duplicated or substantially correlated channels.
  const windowFrames = SAMPLES_PER_SECOND / 4;
  for (let i = 0; i < frames; i++) {
    const l = stereo.readInt16LE(i * 4);
    const r = stereo.readInt16LE(i * 4 + 2);
    left.writeInt16LE(l, i * 2);
    right.writeInt16LE(r, i * 2);
    mono.writeInt16LE((l + r) >> 1, i * 2);
    leftEnergy += l * l;
    rightEnergy += r * r;
    product += l * r;
    if ((i + 1) % windowFrames === 0) {
      if (leftEnergy > 320 ** 2 * windowFrames && leftEnergy > 12 * rightEnergy) exclusive[0]++;
      if (rightEnergy > 320 ** 2 * windowFrames && rightEnergy > 12 * leftEnergy) exclusive[1]++;
      totalLeft += leftEnergy;
      totalRight += rightEnergy;
      leftEnergy = 0;
      rightEnergy = 0;
    }
  }
  const correlation = Math.abs(product / (Math.sqrt((totalLeft + leftEnergy) * (totalRight + rightEnergy)) || 1));
  return { mono, tracks: correlation < 0.8 && exclusive.every(count => count >= 2) ? [left, right] : null };
}

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60).toLocaleString('fa-IR', { useGrouping: false });
  const remainder = Math.floor(seconds % 60).toLocaleString('fa-IR', { minimumIntegerDigits: 2 });
  return minutes + ':' + remainder;
}

export function labelCallTurns(tracks) {
  const turns = [];
  for (const [speaker, result] of tracks.entries()) {
    let segment;
    for (const word of result.words) {
      if (!word.text?.trim() || !Number.isFinite(word.start) || !Number.isFinite(word.end)) continue;
      if (!segment || word.start - segment.end > 0.85 || word.end - segment.start > 18) {
        segment = { speaker, start: word.start, end: word.end, words: [] };
        turns.push(segment);
      }
      segment.end = Math.max(segment.end, word.end);
      segment.words.push(word);
    }
  }
  if (new Set(turns.map(turn => turn.speaker)).size !== 2) return null;
  const segments = turns.sort((a, b) => a.start - b.start).map(({ speaker, start, end, words }) => ({
    speaker: speaker + 1,
    start,
    end,
    text: wordsToText(words),
  }));
  return {
    text: segments.map(turn => `[${formatTime(turn.start)}] ${LABELS[turn.speaker - 1]}: ${turn.text}`).join('\n'),
    speakerMode: 'separate_channels',
    segments,
  };
}
