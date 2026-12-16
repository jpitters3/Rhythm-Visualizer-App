import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextVersionName } from '../../js/engine/open-phrase.js';

test('a copy gets the next version number', () => {
  assert.equal(nextVersionName('Warriors Garden', []), 'Warriors Garden v2');
  assert.equal(nextVersionName('Warriors Garden v2', []), 'Warriors Garden v3');
  assert.equal(nextVersionName('Groove v9', []), 'Groove v10');
});

test('names already taken are skipped', () => {
  assert.equal(nextVersionName('Groove', ['Groove v2', 'Groove v3']), 'Groove v4');
  assert.equal(nextVersionName('Groove v2', ['Groove v3']), 'Groove v4');
});

test('"v" only counts as a version after a space', () => {
  assert.equal(nextVersionName('Mov2', []), 'Mov2 v2');
  assert.equal(nextVersionName('v2', []), 'v2 v2');
});
