import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasContactInfo } from '../public/offsite.js';

test('finds phone numbers, emails and links in listing text', () => {
  for (const t of ['Call 555 123 4567', 'mail me: sam@example.com', 'see https://x.example', 'www.shop.test', 'my page foo.com']) assert.equal(hasContactInfo(t), true, t);
});
test('plain listing text is fine', () => {
  for (const t of ['Oak boards, 3 pieces', '2 ft x 4 ft, 18 mm thick', 'North side, library', '', null, undefined]) assert.equal(hasContactInfo(t), false, String(t));
});
test('the sell page uses it and the note is translated', () => {
  const k = 'Please keep phone numbers, emails and links out of listings. Use SwapYard chat instead.';
  assert.match(readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), /hasContactInfo/);
  assert.ok(JSON.parse(readFileSync(new URL('../i18n/keys.json', import.meta.url), 'utf8')).includes(k));
});
