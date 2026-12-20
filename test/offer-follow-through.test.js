import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { trades } from '../lib/trades.js';

test('received offers carry the proposer follow-through, counts only, from 3 closed trades', () => {
  const db = openDb();
  seedDemo(db);
  db.prepare('DELETE FROM trades').run();
  const add = db.prepare("INSERT INTO trades (proposer_id, recipient_id, want_listing, give_listing, credits, turn_id, status, spot, created, completed) VALUES (2, 3, 1, 2, 0, 3, ?, 'school', 0, 1)");
  add.run('pending');
  add.run('completed'); add.run('cancelled');
  const recipient = { id: 3 };
  const pending = () => trades(db, recipient).find((t) => t.status === 'pending');
  assert.equal(pending().proposerFollowThrough, null);
  add.run('completed');
  assert.deepEqual(pending().proposerFollowThrough, { done: 2, total: 3 });
  // The proposer does not see their own record on their sent offer; closed trades carry none.
  assert.equal(trades(db, { id: 2 }).find((t) => t.status === 'pending').proposerFollowThrough, null);
  assert.equal(trades(db, recipient).find((t) => t.status === 'completed').proposerFollowThrough, null);
});
