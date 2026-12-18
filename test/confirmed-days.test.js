import { test } from 'node:test';
import assert from 'node:assert/strict';
import { confirmedDays } from '../public/confirmed.js';

const DAY = 86_400_000, now = 1_800_000_000_000;
test('confirmedDays counts whole days since the owner confirmed', () => {
  assert.equal(confirmedDays({ refreshed: now - 3 * DAY - 5000 }, now), 3);
  assert.equal(confirmedDays({ refreshed: now - 1000 }, now), 0);
});
test('confirmedDays is null when never confirmed or invalid', () => {
  assert.equal(confirmedDays({ refreshed: null }, now), null);
  assert.equal(confirmedDays({}, now), null);
  assert.equal(confirmedDays({ refreshed: now + 10 * DAY }, now), null);
  assert.equal(confirmedDays(null, now), null);
});
