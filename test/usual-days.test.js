import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { usualDays, traderProfile } from '../lib/market.js';

test('usualDays is the median whole days, hidden under 5 completed trades, counts only', () => {
  const db = openDb();
  seedDemo(db);
  db.prepare('DELETE FROM trades').run();
  const add = db.prepare("INSERT INTO trades (proposer_id, recipient_id, want_listing, give_listing, credits, turn_id, status, spot, created, completed) VALUES (2, 3, 1, 2, 0, 3, ?, 'school', 0, ?)");
  const day = 86400000;
  for (const d of [1, 2, 3, 10]) add.run('completed', d * day);
  add.run('cancelled', 50 * day);
  assert.equal(usualDays(db, 2), null);
  add.run('completed', 20 * day);
  assert.equal(usualDays(db, 2), 3);
  assert.equal(usualDays(db, 3), 3);
  db.prepare('DELETE FROM trades').run();
  for (let i = 0; i < 5; i++) add.run('completed', 1000);
  assert.equal(usualDays(db, 2), 1);
  assert.equal(traderProfile(db, null, 2).usualDays, 1);
});
