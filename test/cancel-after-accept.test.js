import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { cancelledAfterAccept, traderProfile } from '../lib/market.js';

test('cancelledAfterAccept counts accepted-then-cancelled trades, hidden under 5, counts only', () => {
  const db = openDb();
  seedDemo(db);
  db.prepare('DELETE FROM trades').run();
  const add = db.prepare("INSERT INTO trades (proposer_id, recipient_id, want_listing, give_listing, credits, turn_id, status, spot, created, accepted_at, completed) VALUES (2, 3, 1, 2, 0, 3, ?, 'library', 1, ?, 1000)");
  for (let i = 0; i < 4; i++) add.run('completed', 5);
  add.run('cancelled', null); // cancelled before accepting: not counted
  add.run('declined', null);
  assert.equal(cancelledAfterAccept(db, 2), null);
  add.run('cancelled', 5);
  assert.deepEqual(cancelledAfterAccept(db, 2), { cancelled: 1, total: 5 });
  assert.deepEqual(cancelledAfterAccept(db, 3), { cancelled: 1, total: 5 });
  const p = traderProfile(db, null, 2);
  assert.deepEqual(p.cancelledAfterAccept, { cancelled: 1, total: 5 });
  assert.doesNotMatch(JSON.stringify(p.cancelledAfterAccept), /@|dob|lat|lng|email/i);
});
