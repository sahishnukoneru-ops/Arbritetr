import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { replyTime, traderProfile } from '../lib/market.js';

test('replyTime is a coarse bucket, hidden under 5 answered offers, and exposes nothing else', () => {
  const db = openDb();
  seedDemo(db);
  db.prepare('DELETE FROM trades').run();
  const add = db.prepare("INSERT INTO trades (proposer_id, recipient_id, want_listing, give_listing, credits, turn_id, status, spot, created, responded_at) VALUES (2, 3, 1, 2, 0, 3, ?, 'school', 0, ?)");
  const hour = 3600000;
  for (const h of [1, 2, 3, 4]) add.run('accepted', h * hour);
  assert.equal(replyTime(db, 3), null);
  add.run('declined', 5 * hour);
  assert.equal(replyTime(db, 3), 'hours');
  assert.equal(traderProfile(db, null, 3).replyTime, 'hours');
  // The proposer did not answer anything, and unanswered offers do not count.
  assert.equal(replyTime(db, 2), null);
  db.prepare('DELETE FROM trades').run();
  for (let i = 0; i < 5; i++) add.run('countered', 20 * hour);
  assert.equal(replyTime(db, 3), 'day');
  db.prepare('DELETE FROM trades').run();
  for (let i = 0; i < 5; i++) add.run('accepted', 72 * hour);
  assert.equal(replyTime(db, 3), 'days');
  db.prepare('DELETE FROM trades').run();
  for (let i = 0; i < 6; i++) db.prepare("INSERT INTO trades (proposer_id, recipient_id, turn_id, status, spot, created) VALUES (2, 3, 3, 'pending', 'school', 0)").run();
  assert.equal(replyTime(db, 3), null);
});
