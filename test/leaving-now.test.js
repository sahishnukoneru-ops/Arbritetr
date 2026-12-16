import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const msg = src.match(/const LEAVING_MSG = '(.*)';/)[1];
const fn = src.match(/const leavingFresh = .*;/)[0];
const leavingFresh = new Function('LEAVING_MSG', 'LEAVING_HOURS', `${fn}; return leavingFresh;`)(msg, 2);

test('leaving-now notice has no money or address and is offered as a one-tap notice', () => {
  assert.doesNotMatch(msg, /\$|pay|cash|price|credit|address/i);
  assert.match(src, /\['Leaving now, about 15 min', LEAVING_MSG\]/);
});

test('leaving-now notice counts as fresh for 2 hours only, and only for the exact text', () => {
  const now = 1e12;
  assert.equal(leavingFresh({ body: msg, created: now - 60e3 }, now), true);
  assert.equal(leavingFresh({ body: msg, created: now - 119 * 60e3 }, now), true);
  assert.equal(leavingFresh({ body: msg, created: now - 121 * 60e3 }, now), false);
  assert.equal(leavingFresh({ body: 'hi', created: now }, now), false);
});
