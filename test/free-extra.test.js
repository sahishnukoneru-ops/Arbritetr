import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { createListing, listing, listings } from '../lib/market.js';

test('free extra is optional, length-limited, money-filtered and shown on cards and the item page', () => {
  const db = openDb();
  seedDemo(db);
  const owner = db.prepare('SELECT * FROM users WHERE banned = 0 LIMIT 1').get();
  const base = { material: 'wood', length: 20, width: 5, thickness: 1 };
  const a = createListing(db, owner, { ...base, title: 'Plain board' });
  assert.equal(listing(db, owner, a.id).item.free_extra, null);
  const b = createListing(db, owner, { ...base, title: 'Board plus', freeExtra: '  A scrap bag of offcuts ' });
  assert.equal(listing(db, owner, b.id).item.free_extra, 'A scrap bag of offcuts');
  assert.ok(listings(db, owner).find((l) => l.id === b.id).free_extra);
  assert.throws(() => createListing(db, owner, { ...base, title: 'x1', freeExtra: 'y'.repeat(61) }), /60 characters/);
  assert.throws(() => createListing(db, owner, { ...base, title: 'x2', freeExtra: 'plus $5 cash' }), /No money/);
  assert.throws(() => createListing(db, owner, { ...base, title: 'x3', freeExtra: 'a chainsaw' }), /not allowed/);
});
