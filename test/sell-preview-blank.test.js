import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// No browser here: check the source keeps the blank-form guards in drawPreview.
const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const block = src.slice(src.indexOf('const drawPreview'), src.indexOf('const sheetForm = form('));

test('sell preview says "Size not set" instead of 0 in when no length', () => {
  assert.match(block, /num\(dims\.length\) == null\) previewBox\.querySelector\('\.size-line'\)\?\.replaceChildren\(translate\('Size not set'\)/);
});

test('sell preview hides the area line until an area is typed', () => {
  assert.match(block, /!v\('area'\)\.trim\(\)\) previewBox\.querySelector\('\.sign-hint'\)/);
});

test('"Size not set" is a translation key', () => {
  assert.ok(JSON.parse(readFileSync(new URL('../i18n/keys.json', import.meta.url), 'utf8')).includes('Size not set'));
});
