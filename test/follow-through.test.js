import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { followThrough, traderProfile } from '../lib/market.js';

test('followThrough counts completed of completed+cancelled, hidden under 3, counts only', () => {
  const db = openDb();
  seedDemo(db);
  db.prepare('DELETE FROM trades').run();
  assert.equal(followThrough(db, 2), null);
  const add = db.prepare("INSERT INTO trades (proposer_id, recipient_id, want_listing, give_listing, credits, turn_id, status, spot, created, completed) VALUES (2, 3, 1, 2, 0, 3, ?, 'library', 1, 1000)");
  add.run('completed'); add.run('cancelled');
  add.run('declined'); add.run('pending');
  assert.equal(followThrough(db, 2), null);
  add.run('completed');
  assert.deepEqual(followThrough(db, 2), { done: 2, total: 3 });
  assert.deepEqual(followThrough(db, 3), { done: 2, total: 3 });
  const p = traderProfile(db, null, 2);
  assert.deepEqual(p.followThrough, { done: 2, total: 3 });
  assert.doesNotMatch(JSON.stringify(p.followThrough), /@|dob|lat|lng|email/i);
});
