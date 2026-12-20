import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { myRecord } from '../lib/market.js';

test('myRecord counts only the user\'s own trades, counts only', () => {
  const db = openDb();
  seedDemo(db);
  db.prepare('DELETE FROM trades').run();
  const add = db.prepare("INSERT INTO trades (proposer_id, recipient_id, want_listing, give_listing, credits, turn_id, status, spot, created, completed) VALUES (?, ?, 1, 2, 0, 3, ?, 'library', 1, 1000)");
  add.run(2, 3, 'completed'); add.run(2, 3, 'pending'); add.run(3, 2, 'declined'); add.run(4, 5, 'completed');
  assert.deepEqual(myRecord(db, { id: 2 }), { completed: 1, received: 1, made: 2 });
  assert.deepEqual(myRecord(db, { id: 3 }), { completed: 1, received: 2, made: 1 });
  assert.deepEqual(myRecord(db, { id: 99 }), { completed: 0, received: 0, made: 0 });
});
