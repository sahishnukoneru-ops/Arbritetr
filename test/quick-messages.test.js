import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const list = src.match(/const QUICK_MESSAGES = \[(.*)\];/)[1];

test('trade chat quick messages include the late and arrived notes', () => {
  assert.ok(list.includes("'Running 10 minutes late'"));
  assert.ok(list.includes('"I\'m here"'));
});

test('quick messages never mention money or share a location', () => {
  assert.doesNotMatch(list, /\$|€|£|pay|cash|price|geolocation|latitude|longitude|address/i);
});
