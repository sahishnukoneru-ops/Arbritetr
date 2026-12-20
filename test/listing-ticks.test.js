import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { createListing, listing } from '../lib/market.js';

test('clean and damage ticks are saved with the listing and default to off', () => {
  const db = openDb();
  seedDemo(db);
  const owner = db.prepare('SELECT * FROM users WHERE banned = 0 LIMIT 1').get();
  const base = { material: 'wood', length: 20, width: 5, thickness: 1 };
  const a = createListing(db, owner, { ...base, title: 'Plain board' });
  const b = createListing(db, owner, { ...base, title: 'Tidy board', cleanReady: '1', damageNoted: '1' });
  assert.equal(listing(db, owner, a.id).item.clean_ready, 0);
  assert.equal(listing(db, owner, a.id).item.damage_noted, 0);
  assert.equal(listing(db, owner, b.id).item.clean_ready, 1);
  assert.equal(listing(db, owner, b.id).item.damage_noted, 1);
});
