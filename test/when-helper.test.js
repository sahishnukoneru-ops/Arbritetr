import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../public/ui.js', import.meta.url), 'utf8');

// ui.js needs a browser (document, i18n), so evaluate just the helper's own line.
const line = src.split('\n').find((l) => l.startsWith('export const when ='));
const when = new Function(`${line.replace('export const', 'const')}; return when;`)();

test('when: falsy conditions render nothing, including 0, "" and NaN', () => {
  for (const c of [0, '', NaN, null, undefined, false]) assert.equal(when(c, 'x'), null);
});

test('when: truthy conditions return the node, or call a builder function', () => {
  assert.equal(when(1, 'x'), 'x');
  assert.equal(when(true, () => 'y'), 'y');
  let calls = 0;
  when(0, () => { calls += 1; return 'z'; });
  assert.equal(calls, 0);
});

test('when: is exported from public/ui.js', () => {
  assert.match(src, /^export const when =/m);
});

// Informational only: lists `<number-like> && el(` spots in app.js that could draw a stray 0. Never fails.
test('info: app.js numeric-looking guards before el(', (t) => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const hits = app.split('\n').map((l, i) => [i + 1, l])
    .filter(([, l]) => /(\.(count|length|total|qty|quantity)|\bn)\s*&&\s*el\(/.test(l) || /\b\d+\s*&&\s*el\(/.test(l));
  if (hits.length) t.diagnostic(`possible stray-0 guards: ${hits.map(([n]) => `app.js:${n}`).join(', ')}`);
  assert.ok(true);
});
