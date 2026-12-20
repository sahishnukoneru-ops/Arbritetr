import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rateDaysLeft, RATE_NUDGE_MS } from '../lib/trades.js';

test('rating prompt counts down 7 days, then reads 0 (rating stays possible)', () => {
  const now = 1e12;
  assert.equal(rateDaysLeft(null, now), null);
  assert.equal(rateDaysLeft(now, now), 7);
  assert.equal(rateDaysLeft(now - 2 * 864e5, now), 5);
  assert.equal(rateDaysLeft(now - RATE_NUDGE_MS, now), 0);
  assert.equal(rateDaysLeft(now - 30 * 864e5, now), 0);
});
