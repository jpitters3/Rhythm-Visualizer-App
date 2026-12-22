// Strikes and notes from a recording (js/audio/strike-detector.js), the beat grid they fit
// (js/audio/tempo-detect.js) and where they land (transcribe-quantize.js). Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { detectStrikes, SAMPLE_RATE } from '../../js/audio/strike-detector.js';
import { fitBeatGrid } from '../../js/audio/tempo-detect.js';
import { quantize } from '../../js/features/listen/transcribe-quantize.js';
import { parseNoteName } from '../../js/audio/voice-commands.js';

// As in js/core/config.js (which needs Vite to load)
/** @type {Record<string, { ding: string, map: Record<string, string> }>} */
const SCALES = {
  'D Kurd': { ding: 'D3', map: { 1: 'A3', 2: 'Bb3', 3: 'C4', 4: 'D4', 5: 'E4', 6: 'F4', 7: 'G4', 8: 'A4' } },
  'D Amara': { ding: 'D3', map: { 1: 'A3', 2: 'C4', 3: 'D4', 4: 'E4', 5: 'F4', 6: 'G4', 7: 'A4', 8: 'C5' } },
};

const FIXTURE = fileURLToPath(new URL('../fixtures/audio/dkurd-groove', import.meta.url));
const key = JSON.parse(fs.readFileSync(`${FIXTURE}.json`, 'utf8'));
const asLabel = tab => (tab === 'D' ? 'Ding' : tab);

/** @param {string} scale */
const panNotes = scale => [['Ding', SCALES[scale].ding], ...Object.entries(SCALES[scale].map)]
  .map(([label, name]) => ({ label, midi: /** @type {{ midi: number }} */ (parseNoteName(name)).midi }));

/** 16-bit mono PCM WAV → samples in -1..1 */
function readWav(path) {
  const buf = fs.readFileSync(path);
  let p = 12;
  while (p < buf.length) {
    const id = buf.toString('ascii', p, p + 4), size = buf.readUInt32LE(p + 4);
    if (id === 'data') {
      const pcm = new Float32Array(size / 2);
      for (let i = 0; i < pcm.length; i++) pcm[i] = buf.readInt16LE(p + 8 + i * 2) / 32768;
      return pcm;
    }
    p += 8 + size + (size & 1);
  }
  throw new Error('no data chunk');
}

const strikes = detectStrikes(readWav(`${FIXTURE}.wav`), { notes: panNotes('D Kurd') });

test('finds every strike in the recording, each at its time', () => {
  assert.equal(strikes.length, key.strikes.length);
  strikes.forEach((s, i) => assert.ok(Math.abs(s.time * 1000 - key.strikes[i].time) <= 10, `strike ${i} at ${s.time}s`));
});

test('names every note, and the slaps', () => {
  assert.deepEqual(strikes.map(s => s.label), key.strikes.map(s => asLabel(s.label)));
});

test('the beat grid: ~120 BPM, beat 1 on the first strike', () => {
  const grid = fitBeatGrid(strikes.map(s => s.time * 1000), { stepsPerBeat: 2 });
  assert.ok(Math.abs(grid.bpm - key.bpm) <= 2, `bpm ${grid.bpm}`);
  assert.ok(Math.abs(grid.downbeat - key.strikes[0].time) <= 30, `downbeat ${grid.downbeat}`);
});

test('a pickup: the first strike set to the last 8th of the bar moves beat 1 one step later', () => {
  const times = strikes.map(s => s.time * 1000);
  const plain = fitBeatGrid(times, { stepsPerBeat: 2 });
  const pickup = fitBeatGrid(times, { stepsPerBeat: 2, firstStep: 7 });
  assert.ok(Math.abs(pickup.downbeat - (plain.downbeat - 7 * 60000 / plain.bpm / 2)) < 1);
});

test('a typed tempo is kept', () => {
  assert.equal(fitBeatGrid(strikes.map(s => s.time * 1000), { stepsPerBeat: 2, bpm: 100 }).bpm, 100);
});

test('the notes land in the right bars and steps', () => {
  const notes = strikes.map(s => ({ label: s.label, at: s.time * 1000 }));
  const { bpm, downbeat } = fitBeatGrid(notes.map(n => n.at), { stepsPerBeat: 2 });
  const r = quantize(notes, { bpm, beatsPerBar: 4, downbeat, grid: 2 });
  const bars = Array.from({ length: r.measures }, (_, m) =>
    r.steps.slice(m * 8, m * 8 + 8).map(l => (l === 'Ding' ? 'D' : l || '-')).join(' '));
  assert.deepEqual(bars, key.bars);
});

// A synthetic pan: each strike a short noise burst (the hand) and three partials
// (1×, 2×, 3×) that ring on for seconds, so later strikes sound over earlier ones.
function synth(events, seconds) {
  const out = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (const { at, midi } of events) {
    const start = Math.round(at * SAMPLE_RATE);
    const f = midi == null ? 0 : 440 * 2 ** ((midi - 69) / 12);
    for (let i = 0; start + i < out.length; i++) {
      const t = i / SAMPLE_RATE;
      let v = 0.15 * noise() * Math.exp(-t / 0.008);
      if (f) v += 0.3 * Math.exp(-t / 1.2) * (Math.sin(2 * Math.PI * f * t) + 0.45 * Math.sin(4 * Math.PI * f * t) + 0.2 * Math.sin(6 * Math.PI * f * t));
      else v = 0.5 * noise() * Math.exp(-t / 0.02);
      out[start + i] += v;
    }
  }
  return out;
}

test('another scale: the notes come from the pan, not a fixed list', () => {
  const notes = panNotes('D Amara'); // Ding D3, 1 A3, 2 C4 … 8 C5
  const order = ['Ding', '8', '2', '5', '1', '7', null, '3', '6', '4'];
  const events = order.map((label, i) => ({ at: 0.3 + i * 0.35, midi: label && notes.find(n => n.label === label)?.midi }));
  const heard = detectStrikes(synth(events, 4.5), { notes });
  assert.deepEqual(heard.map(s => s.label), order.map(l => l ?? 'S'));
});

test('a ringing note struck again counts twice; its ring alone does not', () => {
  const notes = panNotes('D Kurd');
  const d4 = /** @type {{ midi: number }} */ (notes.find(n => n.label === '4')).midi;
  const heard = detectStrikes(synth([{ at: 0.3, midi: d4 }, { at: 0.8, midi: d4 }], 3), { notes });
  assert.deepEqual(heard.map(s => s.label), ['4', '4']);
});

test('silence has no strikes', () => {
  assert.deepEqual(detectStrikes(new Float32Array(SAMPLE_RATE), { notes: panNotes('D Kurd') }), []);
});
