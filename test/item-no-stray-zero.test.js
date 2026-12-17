import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The listing API returns clean_ready and damage_noted as 0/1 numbers. `0 && el(...)` renders a literal "0"
// on the item page, so the guard must be a real boolean.
test('item page: the owner-says list is guarded by a boolean, so no stray "0" is drawn', () => {
  const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(src, /Boolean\(item\.clean_ready \|\| item\.damage_noted\) &&/);
  assert.doesNotMatch(src, /(?<!Boolean)\(item\.clean_ready \|\| item\.damage_noted\) &&/);
});
