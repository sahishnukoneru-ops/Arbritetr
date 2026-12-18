import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { listing } from '../lib/market.js';

test('item page gives owner sign-up month for members, null when unrecorded or signed out', () => {
  const db = openDb();
  seedDemo(db);
  const item = db.prepare("SELECT id, owner_id FROM listings WHERE status = 'open' LIMIT 1").get();
  const viewer = db.prepare('SELECT * FROM users WHERE id != ? AND verified = 1 LIMIT 1').get(item.owner_id);
  db.prepare('UPDATE users SET created = ? WHERE id = ?').run(Date.UTC(2026, 2, 15), item.owner_id);
  assert.deepEqual(listing(db, viewer, item.id).ownerSince, { year: 2026, month: 3 });
  db.prepare('UPDATE users SET created = 0 WHERE id = ?').run(item.owner_id);
  assert.equal(listing(db, viewer, item.id).ownerSince, null);
  assert.equal(listing(db, null, item.id).ownerSince, null);
});
