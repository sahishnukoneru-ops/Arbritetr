import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hidePending } from '../public/pickup.js';

test('hides only open listings on hold, and only when on', () => {
  const list = [{ id: 1, hold: 1, status: 'open' }, { id: 2, status: 'open' }, { id: 3, hold: 1, status: 'locked' }];
  assert.deepEqual(hidePending(list, true).map((l) => l.id), [2, 3]);
  assert.equal(hidePending(list, false).length, 3);
  assert.deepEqual(hidePending(null, true), []);
});
test('app.js wires the chip', () => {
  const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(src, /from '\.\/pickup\.js'/);
  assert.match(src, /'Hide pending pickup'/);
});
