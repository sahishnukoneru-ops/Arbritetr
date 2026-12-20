import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { waitingOnMe } from '../lib/trades.js';

test('waitingOnMe counts only pending offers where it is my turn', () => {
  const db = openDb();
  seedDemo(db);
  const item = db.prepare("SELECT * FROM listings WHERE status = 'open'").get();
  const other = db.prepare('SELECT * FROM users WHERE id != ? AND banned = 0').get(item.owner_id);
  const owner = db.prepare('SELECT * FROM users WHERE id = ?').get(item.owner_id);
  const before = waitingOnMe(db, owner);
  const add = db.prepare("INSERT INTO trades (proposer_id, recipient_id, want_listing, turn_id, status, spot, created) VALUES (?, ?, ?, ?, ?, 'Library', ?)");
  add.run(other.id, owner.id, item.id, owner.id, 'pending', Date.now());
  add.run(other.id, owner.id, item.id, owner.id, 'declined', Date.now());
  add.run(owner.id, other.id, item.id, other.id, 'pending', Date.now());
  assert.equal(waitingOnMe(db, owner), before + 1);
  assert.equal(waitingOnMe(db, null), 0);
});
