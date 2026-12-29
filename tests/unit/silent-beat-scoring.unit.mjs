// Silent Beat scoring (js/features/games/silent-beat-scoring.js). Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { median, scoreHits, representativeDeviation } from '../../js/features/games/silent-beat-scoring.js';

// Match hits the way finishRound does: nearest beat in the window, stray past
// 45% of a beat. Reproduced here so the test exercises the same pairing the
// game uses (the pairing itself lives in SilentBeatGame.svelte).
function nearestHits(strikes, beats, beatMs) {
  return strikes.map((t) => {
    let nearest = beats[0];
    for (const b of beats) {
      if (Math.abs(b - t) < Math.abs(nearest - t)) nearest = b;
    }
    const dev = t - nearest;
    return { dev, stray: Math.abs(dev) > beatMs * 0.45 };
  });
}

const BEAT = 1000;
const BEATS = Array.from({ length: 8 }, (_, i) => i * BEAT);
const score = (strikes) => scoreHits(nearestHits(strikes, BEATS, BEAT));

test('a steady player scores near zero', () => {
  const s = score([12, 1005, 1990, 3010, 3995, 5008, 6000, 7015]);
  assert.ok(s);
  assert.ok(s.avgAbs < 30, `avgAbs ${s.avgAbs}`);
});

test('a uniformly late player scores their offset, late', () => {
  const s = score([200, 1200, 2200, 3200, 4200, 5200, 6200, 7200]);
  assert.ok(s);
  assert.ok(Math.abs(s.avgAbs - 200) < 1, `avgAbs ${s.avgAbs}`);
  assert.ok(s.medianDev > 0, 'direction should be late');
  assert.equal(representativeDeviation(s), 200);
});

test('a uniformly early player scores their offset, early', () => {
  const s = score([-200, 800, 1800, 2800, 3800, 4800, 5800, 6800]);
  assert.ok(s);
  assert.ok(Math.abs(s.avgAbs - 200) < 1, `avgAbs ${s.avgAbs}`);
  assert.ok(s.medianDev < 0, 'direction should be early');
  assert.equal(representativeDeviation(s), -200);
});

// The reported bug: the player drifts progressively late; past half a beat
// each strike snaps to the NEXT beat and scores "early", so a signed average
// cancelled to ±1ms "Perfect!". Magnitude must survive; direction must stay late.
test('progressive late drift must not cancel to a false Perfect', () => {
  const strikes = [50, 1100, 2200, 3400, 4600, 5900, 7300, 8800];
  const s = score(strikes);
  assert.ok(s);
  const naiveSignedAvg = nearestHits(strikes, BEATS, BEAT)
    .filter(h => !h.stray)
    .reduce((a, h, _, arr) => a + h.dev / arr.length, 0);
  assert.ok(naiveSignedAvg < 100, `sanity: the old bug would say ±${Math.round(naiveSignedAvg)}ms`);
  assert.ok(s.avgAbs > 150, `avgAbs should reflect the errors, got ${s.avgAbs}`);
  assert.ok(s.medianDev > 0, 'direction should still be late');
  assert.ok(representativeDeviation(s) > 150);
});

test('strays count in the verdict — a couple of lucky taps cannot read as perfect', () => {
  // Two clean strikes mixed with five way-off ones: excluding strays would
  // average the two lucky taps to ~0 ("Perfect!"). Including them must not.
  const lucky = [10, -15];
  const wild = [900, -850, 880, -900, 860].map(dev => ({ dev, stray: true }));
  const s = scoreHits([...lucky.map(dev => ({ dev, stray: false })), ...wild]);
  assert.ok(s);
  assert.ok(s.avgAbs > 400, `avgAbs ${s.avgAbs} should reflect the strays`);
});

test('a round of nothing but strays scores badly instead of "no strikes heard"', () => {
  const s = scoreHits([{ dev: 900, stray: true }, { dev: -880, stray: true }]);
  assert.ok(s);
  assert.ok(s.avgAbs > 800);
});

test('no hits at all gives null', () => {
  assert.equal(scoreHits([]), null);
});

test('median handles even and odd counts', () => {
  assert.equal(median([1, 2, 3]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([-400, -200, -100, 50, 100, 200, 300, 400]), 75);
});
