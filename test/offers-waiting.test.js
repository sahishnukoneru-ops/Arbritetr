import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { listing } from '../lib/market.js';

test('listing returns a plain count of pending offers, no names', () => {
  const db = openDb();
  seedDemo(db);
  const item = db.prepare("SELECT * FROM listings WHERE status = 'open'").get();
  const viewer = db.prepare('SELECT * FROM users WHERE id != ? AND banned = 0').get(item.owner_id);
  const before = listing(db, viewer, item.id).offersWaiting;
  const add = db.prepare("INSERT INTO trades (proposer_id, recipient_id, want_listing, turn_id, status, spot, created) VALUES (?, ?, ?, ?, ?, 'Library', ?)");
  add.run(viewer.id, item.owner_id, item.id, item.owner_id, 'pending', Date.now());
  add.run(viewer.id, item.owner_id, item.id, item.owner_id, 'pending', Date.now());
  add.run(viewer.id, item.owner_id, item.id, item.owner_id, 'declined', Date.now());
  const out = listing(db, viewer, item.id);
  assert.equal(out.offersWaiting, before + 2);
  assert.equal(listing(db, null, item.id).offersWaiting, before + 2);
  assert.ok(!('offerers' in out));
});
