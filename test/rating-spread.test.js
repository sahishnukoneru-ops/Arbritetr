import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { traderProfile } from '../lib/market.js';

test('rating spread is hidden under 5 ratings, then counts only', () => {
  const db = openDb();
  seedDemo(db);
  db.prepare('DELETE FROM ratings').run();
  const add = db.prepare('INSERT INTO ratings (trade_id, rater_id, ratee_id, stars, created) VALUES (?, ?, 2, ?, 0)');
  const back = db.prepare('INSERT INTO ratings (trade_id, rater_id, ratee_id, stars, created) VALUES (?, 2, ?, 3, 0)');
  [5, 5, 4, 1].forEach((s, i) => { add.run(i + 1, 10 + i, s); back.run(i + 1, 10 + i); });
  assert.equal(traderProfile(db, null, 2).ratingSpread, null);
  add.run(5, 20, 3); back.run(5, 20);
  const spread = traderProfile(db, null, 2).ratingSpread;
  assert.deepEqual(spread, { 1: 1, 2: 0, 3: 1, 4: 1, 5: 2 });
});
