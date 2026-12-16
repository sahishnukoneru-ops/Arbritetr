import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { freshIds } from '../public/fresh.js';

const H = 3_600_000;
test('only the 3 newest listings under 48 hours carry the badge', () => {
  const now = 1_000_000_000_000;
  const list = [1, 2, 3, 4, 5].map((i) => ({ id: i, created: now - i * H }));
  list.push({ id: 6, created: now - 49 * H }, { id: 7, created: now - 0.5 * H, status: 'locked' }, { id: 8 });
  assert.deepEqual([...freshIds(list, now)].sort(), [1, 2, 3]);
  assert.equal(freshIds([{ id: 9, created: now - 50 * H }], now).size, 0);
  assert.equal(freshIds(null, now).size, 0);
});
test('app.js uses the shared helper', () => {
  assert.match(readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), /from '\.\/fresh\.js'/);
});
