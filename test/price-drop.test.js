import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDb, seedDemo } from '../lib/db.js';
import { setPrice, listing, listings } from '../lib/market.js';

test('prev_price is set only on a drop, cleared on a rise, and owner-only', () => {
  const db = openDb();
  seedDemo(db);
  const l = db.prepare("SELECT * FROM listings WHERE status = 'open' AND credit_price BETWEEN 3 AND 15").get();
  const owner = db.prepare('SELECT * FROM users WHERE id = ?').get(l.owner_id);
  const other = db.prepare('SELECT * FROM users WHERE id != ? AND banned = 0').get(l.owner_id);
  assert.equal(listing(db, other, l.id).item.prev_price, null);
  assert.throws(() => setPrice(db, other, l.id, { creditPrice: 1 }), /not found/);
  assert.throws(() => setPrice(db, owner, l.id, { creditPrice: 0 }));
  assert.throws(() => setPrice(db, owner, l.id, { creditPrice: 2.5 }));
  setPrice(db, owner, l.id, { creditPrice: l.credit_price - 1 });
  const item = listing(db, other, l.id).item;
  assert.equal(item.prev_price, l.credit_price);
  assert.equal(item.credit_price, l.credit_price - 1);
  assert.equal(listings(db, other).find((x) => x.id === l.id).prev_price, l.credit_price);
  setPrice(db, owner, l.id, { creditPrice: l.credit_price + 1 });
  assert.equal(listing(db, other, l.id).item.prev_price, null);
});
test('app.js shows the Price dropped tag', () => {
  const s = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(s, /translate\('Price dropped'\)/);
});
