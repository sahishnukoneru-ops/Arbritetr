import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { atLeast, listings } from '../lib/market.js';

test('atLeast checks length and width, turning the piece if needed', () => {
  const plank = { length: 48, width: 6 };
  assert.equal(atLeast(plank, undefined, undefined), true);
  assert.equal(atLeast(plank, '40', ''), true);
  assert.equal(atLeast(plank, '60', ''), false);
  assert.equal(atLeast(plank, '', '5'), true);
  assert.equal(atLeast(plank, '', '10'), true, 'longer side can serve a width ask');
  assert.equal(atLeast(plank, '40', '8'), false);
  assert.equal(atLeast(plank, '5', '40'), true, 'turned piece');
  assert.equal(atLeast({ length: 30, width: null }, '', '5'), false, 'no width, no width match');
  assert.equal(atLeast({ length: 30, width: null }, '20', ''), true);
});

test('listings filter by min_length and min_width across materials', () => {
  const db = openDb();
  seedDemo(db);
  const all = listings(db, null, {});
  const big = listings(db, null, { min_length: '24' });
  assert.ok(big.length <= all.length);
  assert.ok(big.every((l) => Math.max(l.length, l.width ?? 0) >= 24));
  assert.equal(listings(db, null, { min_length: '100000' }).length, 0);
  const wide = listings(db, null, { min_width: '12' });
  assert.ok(wide.every((l) => l.width != null && Math.max(l.length, l.width) >= 12));
});
