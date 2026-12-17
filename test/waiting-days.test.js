import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { waitingDays } from '../lib/trades.js';

const D = 864e5;
test('waitingDays counts whole days and never goes negative', () => {
  const now = 1e12;
  assert.equal(waitingDays(now - 3.9 * D, now), 3);
  assert.equal(waitingDays(now - 0.5 * D, now), 0);
  assert.equal(waitingDays(now + D, now), 0);
  assert.equal(waitingDays(undefined, now), 0);
});
test('trades page shows the waiting line only for pending offers from 2 days', () => {
  const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(src, /t\.status === 'pending' && t\.waitingDays >= 2/);
  assert.match(readFileSync(new URL('../lib/trades.js', import.meta.url), 'utf8'), /waitingDays: t\.status === 'pending'/);
});
