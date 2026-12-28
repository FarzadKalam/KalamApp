import assert from 'node:assert/strict';
import test from 'node:test';
import { labelCallTurns, splitCallAudio } from './call-channels.mjs';

test('retains two independently active tracks and rejects dual mono and one-sided audio', () => {
  function sample(tracks) {
    const pcm = Buffer.alloc(16000 * 4);
    for (let i = 0; i < 16000; i++) {
      const [left, right] = tracks(i);
      pcm.writeInt16LE(left, i * 4);
      pcm.writeInt16LE(right, i * 4 + 2);
    }
    return pcm;
  }
  const split = splitCallAudio(sample(i => i < 8000 ? [3000, 0] : [0, -3000]));
  assert.equal(split.tracks.length, 2);
  assert.equal(split.tracks[0].readInt16LE(0), 3000);
  assert.equal(split.tracks[1].readInt16LE(16000), -3000);
  assert.equal(splitCallAudio(sample(() => [3000, 3000])).tracks, null);
  assert.equal(splitCallAudio(sample(() => [3000, 0])).tracks, null);
});

test('returns chronological timestamped turns and requires words on both tracks', () => {
  const greetings = { words: [{ text: 'سلام.', start: 2, end: 2.5 }] };
  const thanks = { words: [{ text: 'ممنون.', start: 1, end: 1.5 }] };
  const labeled = labelCallTurns([greetings, thanks]);
  assert.deepEqual(labeled.segments.map(turn => [turn.speaker, turn.start]), [[2, 1], [1, 2]]);
  assert.match(labeled.text, /گویندهٔ ۲: ممنون\./);
  assert.equal(labelCallTurns([greetings, { words: [] }]), null);
});
